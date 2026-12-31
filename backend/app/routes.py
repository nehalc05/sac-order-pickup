import json
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app import admin, orders, otp, printing, services
from app.auth import (
    create_session,
    csrf_matches,
    current_session,
    delete_session,
    get_active_session,
    hash_password,
    require_csrf,
    verify_password,
)
from app.cart import build_cart, check_stock
from app.config import get_settings
from app.db import get_db
from app.models import CartItem, Category, Order, OrderItem, PrintJob, Product, User, UserSession
from app.schemas import (
    AuthResponse,
    CartAddRequest,
    CartQuantityRequest,
    CartResponse,
    CategoryRef,
    ChangePasswordRequest,
    LoginRequest,
    OrderStatusRequest,
    OtpRequest,
    OtpVerifyRequest,
    ProductDetail,
    ProductItem,
    ProductList,
    UserOut,
    VerifyRequest,
)
from app.services import money, to_paise

router = APIRouter(prefix="/api/auth", tags=["auth"])

SESSION_COOKIE = "sac_session"


def error_response(status_code: int, code: str, message: str, details: list | None = None) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": {"code": code, "message": message, "details": details or []}},
    )


def set_session_cookie(response: Response, raw_token: str) -> None:
    secure = get_settings().app_env != "development"
    response.set_cookie(
        key=SESSION_COOKIE,
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )


def user_payload(user: User, csrf_token: str) -> dict:
    return AuthResponse(
        user=UserOut(id=user.id, full_name=user.full_name, email=user.email, role=user.role),
        csrf_token=csrf_token,
    ).model_dump()


@router.post("/login")
def login(body: LoginRequest, db: Session = Depends(get_db)):
    email = body.email.lower()
    user = db.query(User).filter(User.email == email).first()

    if (
        user is None
        or user.role != "operator"
        or user.is_disabled
        or not user.password_hash
        or not verify_password(user.password_hash, body.password)
    ):
        return error_response(401, "NOT_AUTHENTICATED", "Incorrect email or password.")

    raw_token, csrf_token = create_session(db, user.id, datetime.now(timezone.utc))

    response = JSONResponse(status_code=200, content=user_payload(user, csrf_token))
    set_session_cookie(response, raw_token)
    return response


@router.post("/logout", status_code=204)
def logout(
    request: Request,
    db: Session = Depends(get_db),
    x_csrf_token: str | None = Header(default=None),
):
    raw_token = request.cookies.get(SESSION_COOKIE)
    response = Response(status_code=204)
    response.delete_cookie(key=SESSION_COOKIE, path="/")

    if not raw_token:
        return response

    session = get_active_session(db, raw_token, datetime.now(timezone.utc))
    if session is None:
        return response

    if not csrf_matches(session, x_csrf_token):
        return error_response(403, "FORBIDDEN", "Missing or invalid CSRF token.")

    delete_session(db, raw_token)
    return response


@router.get("/me")
def me(session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    user = db.get(User, session.user_id)
    if user is None:
        return error_response(401, "NOT_AUTHENTICATED", "Not logged in.")
    return {
        **user_payload(user, session.csrf_token),
        "must_change_password": user.must_change_password,
    }


@router.post("/otp/request", status_code=202)
def otp_request(body: OtpRequest, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    if not otp.is_allowed_email(email):
        return error_response(422, "VALIDATION_ERROR", "Use your college email.",
                              [{"field": "email", "message": "Use your college email."}])
    now = datetime.now(timezone.utc)
    code = otp.create_code(db, email, now)
    if code is not None:
        try:
            otp.send_code_email(email, code)
        except otp.OtpSendError:
            return error_response(500, "INTERNAL_ERROR", "Something went wrong. Please try again.")
    return {"status": "sent"}


@router.post("/otp/verify")
def otp_verify(body: OtpVerifyRequest, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    now = datetime.now(timezone.utc)
    if not otp.is_allowed_email(email) or not otp.check_code(db, email, body.code, now):
        return error_response(401, "NOT_AUTHENTICATED", "Invalid or expired code.")
    user = db.query(User).filter(User.email == email).one_or_none()
    if user is None:
        user = User(
            full_name=email.split("@", 1)[0],
            email=email,
            password_hash=None,
            role="student",
            must_change_password=False,
            is_disabled=False,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    if user.is_disabled or user.role != "student":
        return error_response(401, "NOT_AUTHENTICATED", "Invalid or expired code.")
    raw_token, csrf_token = create_session(db, user.id, now)
    response = JSONResponse(status_code=200, content=user_payload(user, csrf_token))
    set_session_cookie(response, raw_token)
    return response


@router.post("/change-password", status_code=204)
def change_password(
    body: ChangePasswordRequest,
    session: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    user = db.get(User, session.user_id)
    if user is None or user.role != "operator" or user.is_disabled:
        return error_response(403, "FORBIDDEN", "Operators only.")
    if not verify_password(user.password_hash or "", body.current_password):
        return error_response(401, "NOT_AUTHENTICATED", "Current password is incorrect.")
    if body.new_password == body.current_password:
        return error_response(422, "VALIDATION_ERROR", "New password must differ from the current one.",
                              [{"field": "new_password", "message": "Must differ from the current password."}])
    if body.new_password.lower() in admin.BLOCKLIST:
        return error_response(422, "VALIDATION_ERROR", "That password is too common.",
                              [{"field": "new_password", "message": "That password is too common."}])
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    db.commit()
    return Response(status_code=204)


products_router = APIRouter(prefix="/api/products", tags=["products"])


def _format_price(value: Decimal) -> str:
    return f"{Decimal(value):.2f}"


def _to_item(p: Product) -> ProductItem:
    return ProductItem(
        id=p.id,
        name=p.name,
        category=CategoryRef(id=p.category.id, name=p.category.name),
        price=_format_price(p.price),
        stock_quantity=p.stock_quantity,
        is_available=bool(p.is_active and p.stock_quantity > 0),
    )


@products_router.get("", response_model=ProductList)
def list_products(
    category_id: int | None = Query(default=None),
    search: str | None = Query(default=None, max_length=100),
    in_stock: bool | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    q = db.query(Product).filter(Product.is_active.is_(True))
    if category_id is not None:
        q = q.filter(Product.category_id == category_id)
    if search:
        q = q.filter(Product.name.ilike(f"%{search}%"))
    if in_stock:
        q = q.filter(Product.stock_quantity > 0)

    total = q.count()
    rows = (
        q.order_by(Product.name)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )
    return ProductList(
        items=[_to_item(p) for p in rows],
        page=page,
        page_size=page_size,
        total=total,
    )


@products_router.get("/{product_id}", response_model=ProductDetail)
def get_product(product_id: int, db: Session = Depends(get_db)):
    p = db.get(Product, product_id)
    if p is None or not p.is_active:
        return error_response(404, "NOT_FOUND", "Product not found.")
    item = _to_item(p)
    return ProductDetail(**item.model_dump(), description=p.description)


cart_router = APIRouter(prefix="/api/cart", tags=["cart"])


@cart_router.get("", response_model=CartResponse)
def get_cart(session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    return build_cart(db, session.user_id)


@cart_router.post("/items", response_model=CartResponse)
def add_item(
    body: CartAddRequest,
    session: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    product = db.get(Product, body.product_id)
    if product is None or not product.is_active:
        return error_response(404, "NOT_FOUND", "Product not found.")

    row = (
        db.query(CartItem)
        .filter(CartItem.user_id == session.user_id, CartItem.product_id == product.id)
        .one_or_none()
    )
    new_quantity = body.quantity + (row.quantity if row else 0)

    try:
        check_stock(product, new_quantity)
    except LookupError:
        return error_response(404, "NOT_FOUND", "Product not found.")
    except ValueError as exc:
        return error_response(409, "CONFLICT", str(exc))

    if row is None:
        db.add(CartItem(user_id=session.user_id, product_id=product.id, quantity=new_quantity))
    else:
        row.quantity = new_quantity
    db.commit()
    return build_cart(db, session.user_id)


@cart_router.patch("/items/{product_id}", response_model=CartResponse)
def set_quantity(
    product_id: int,
    body: CartQuantityRequest,
    session: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    row = (
        db.query(CartItem)
        .filter(CartItem.user_id == session.user_id, CartItem.product_id == product_id)
        .one_or_none()
    )
    if row is None:
        return error_response(404, "NOT_FOUND", "Item not in cart.")

    if body.quantity == 0:
        db.delete(row)
        db.commit()
        return build_cart(db, session.user_id)

    product = db.get(Product, product_id)
    try:
        check_stock(product, body.quantity)
    except (LookupError, AttributeError):
        return error_response(404, "NOT_FOUND", "Product not found.")
    except ValueError as exc:
        return error_response(409, "CONFLICT", str(exc))

    row.quantity = body.quantity
    db.commit()
    return build_cart(db, session.user_id)


@cart_router.delete("/items/{product_id}", response_model=CartResponse)
def remove_item(
    product_id: int,
    session: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    row = (
        db.query(CartItem)
        .filter(CartItem.user_id == session.user_id, CartItem.product_id == product_id)
        .one_or_none()
    )
    if row is None:
        return error_response(404, "NOT_FOUND", "Item not in cart.")
    db.delete(row)
    db.commit()
    return build_cart(db, session.user_id)


printing_router = APIRouter(prefix="/api/print-jobs", tags=["printing"])


def _job_out(j: PrintJob) -> dict:
    return {
        "id": j.id,
        "original_filename": j.original_filename,
        "page_count": j.page_count,
        "copies": j.copies,
        "colour": j.colour,
        "unit_rate": f"{j.unit_rate:.2f}",
        "charge": f"{j.charge:.2f}",
        "created_at": j.created_at.isoformat(),
    }


def _jobs_response(db: Session, user_id: int) -> dict:
    jobs = db.query(PrintJob).filter(PrintJob.user_id == user_id).order_by(PrintJob.id).all()
    total = sum((j.charge for j in jobs), Decimal("0.00"))
    return {"items": [_job_out(j) for j in jobs], "total": f"{total:.2f}"}


def require_operator_ready(
    session: UserSession = Depends(current_session),
    db: Session = Depends(get_db),
) -> User:
    user = db.get(User, session.user_id)
    if user is None or user.is_disabled:
        raise HTTPException(status_code=401, detail="not authenticated")
    if user.role == "operator" and user.must_change_password:
        raise HTTPException(status_code=403, detail="Password change required.")
    if user.role != "operator":
        raise HTTPException(status_code=403, detail="operator only")
    return user


def require_operator(
    session: UserSession = Depends(current_session),
    db: Session = Depends(get_db),
) -> User:
    return require_operator_ready(session=session, db=db)


@printing_router.post("", status_code=201)
def upload_print_job(
    file: UploadFile = File(...),
    copies: int = Form(default=1, ge=printing.MIN_COPIES, le=printing.MAX_COPIES),
    colour: bool = Form(default=False),
    session: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    data = file.file.read(printing.MAX_BYTES + 1)
    try:
        pages = printing.validate_pdf(data)
    except printing.PrintingValidationError as exc:
        return error_response(
            422, "VALIDATION_ERROR", str(exc), [{"field": "file", "message": str(exc)}]
        )

    rate, charge = printing.calculate_charge(pages, copies, colour)
    stored = printing.new_stored_name()
    printing.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    path = printing.UPLOAD_DIR / stored
    path.write_bytes(data)

    job = PrintJob(
        user_id=session.user_id,
        original_filename=printing.safe_original_name(file.filename),
        stored_name=stored,
        page_count=pages,
        copies=copies,
        colour=colour,
        unit_rate=rate,
        charge=charge,
    )
    try:
        db.add(job)
        db.commit()
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        raise
    db.refresh(job)
    return _job_out(job)


@printing_router.get("")
def list_print_jobs(session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    return _jobs_response(db, session.user_id)


@printing_router.delete("/{job_id}")
def delete_print_job(
    job_id: int,
    session: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    job = (
        db.query(PrintJob)
        .filter(PrintJob.id == job_id, PrintJob.user_id == session.user_id)
        .one_or_none()
    )
    if job is None:
        return error_response(404, "NOT_FOUND", "Print job not found.")
    if job.order_id is not None:
        active = db.get(Order, job.order_id)
        if active is not None and active.status in ("pending_payment", "paid"):
            return error_response(409, "CONFLICT", "This print job is part of an active order.")
    path = printing.UPLOAD_DIR / job.stored_name
    db.delete(job)
    db.commit()
    path.unlink(missing_ok=True)
    return _jobs_response(db, session.user_id)


@printing_router.get("/{job_id}/file")
def download_print_file(
    job_id: int,
    _operator: User = Depends(require_operator_ready),
    db: Session = Depends(get_db),
):
    job = db.get(PrintJob, job_id)
    if job is None:
        return error_response(404, "NOT_FOUND", "Print job not found.")
    path = printing.UPLOAD_DIR / job.stored_name
    if not path.is_file():
        return error_response(404, "NOT_FOUND", "File not found.")
    return FileResponse(path, media_type="application/pdf", filename=job.original_filename)


checkout_router = APIRouter(prefix="/api/checkout", tags=["checkout"])
payments_router = APIRouter(prefix="/api/payments", tags=["payments"])
orders_router = APIRouter(prefix="/api/orders", tags=["orders"])


def order_out(db: Session, order: Order) -> dict:
    items = db.query(OrderItem).filter(OrderItem.order_id == order.id).order_by(OrderItem.id).all()
    jobs = db.query(PrintJob).filter(PrintJob.order_id == order.id).order_by(PrintJob.id).all()
    show_hold = order.status == "pending_payment" and order.reserved_until is not None
    return {
        "id": order.id,
        "status": order.status,
        "items": [
            {
                "product_id": i.product_id,
                "name": i.name,
                "unit_price": money(i.unit_price),
                "quantity": i.quantity,
                "line_total": money(i.line_total),
            }
            for i in items
        ],
        "print_jobs": [
            {
                "id": j.id,
                "original_filename": j.original_filename,
                "copies": j.copies,
                "colour": j.colour,
                "charge": money(j.charge),
            }
            for j in jobs
        ],
        "total": money(order.total),
        "reserved_until": order.reserved_until.isoformat() if show_hold else None,
        "pickup_estimate": (
            orders.pickup_estimate_for(order.paid_at).isoformat()
            if order.paid_at is not None
            else None
        ),
        "created_at": order.created_at.isoformat(),
    }


@checkout_router.post("", status_code=201)
def checkout(session: UserSession = Depends(require_csrf), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    try:
        order = services.build_checkout(db, session.user_id, now)
        db.commit()
    except services.CheckoutError as exc:
        db.rollback()
        return error_response(409, "CONFLICT", exc.message, exc.details)
    except services.PaymentProviderError:
        db.rollback()
        return error_response(500, "INTERNAL_ERROR", "Something went wrong. Please try again.")
    key_id = services.razorpay_credentials()[0]
    return {
        "order": {
            "id": order.id,
            "status": order.status,
            "total": money(order.total),
            "reserved_until": order.reserved_until.isoformat(),
        },
        "payment": {
            "razorpay_order_id": order.razorpay_order_id,
            "currency": "INR",
            "key_id": key_id,
        },
    }


@payments_router.post("/verify")
def verify_payment(
    body: VerifyRequest,
    session: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    order = (
        db.query(Order)
        .filter(Order.razorpay_order_id == body.razorpay_order_id, Order.user_id == session.user_id)
        .one_or_none()
    )
    if order is None:
        return error_response(404, "NOT_FOUND", "Order not found.")
    if order.status != "paid":
        if not services.verify_payment_signature(
            body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature
        ):
            return error_response(400, "BAD_REQUEST", "Payment could not be verified.")
        services.confirm_payment(
            db, order, body.razorpay_payment_id, to_paise(order.total), datetime.now(timezone.utc)
        )
    db.refresh(order)
    return {"order": {"id": order.id, "status": order.status, "total": money(order.total)}}


@payments_router.post("/webhook")
async def razorpay_webhook(request: Request, db: Session = Depends(get_db)):
    raw = await request.body()
    if not services.verify_webhook_signature(raw, request.headers.get("X-Razorpay-Signature")):
        return error_response(400, "BAD_REQUEST", "Invalid signature.")
    try:
        event = json.loads(raw)
    except ValueError:
        return error_response(400, "BAD_REQUEST", "Malformed payload.")

    now = datetime.now(timezone.utc)
    kind = event.get("event")
    entity = (event.get("payload") or {}).get("payment", {}).get("entity") or {}
    rp_order_id = entity.get("order_id")
    order = (
        db.query(Order).filter(Order.razorpay_order_id == rp_order_id).one_or_none()
        if rp_order_id else None
    )

    if order is not None and kind == "payment.captured":
        services.confirm_payment(db, order, entity["id"], int(entity["amount"]), now)
    elif order is not None and kind == "payment.failed":
        services.fail_order(db, order, now)
    return {"status": "ok"}


@orders_router.get("/current")
def current_order(session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    order = (
        db.query(Order)
        .filter(Order.user_id == session.user_id, Order.status.notin_(["collected", "cancelled"]))
        .order_by(Order.id.desc())
        .first()
    )
    if order is None:
        return error_response(404, "NOT_FOUND", "No current order.")
    return order_out(db, order)


@orders_router.get("/{order_id}")
def get_order(order_id: int, session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    order = db.get(Order, order_id)
    if order is None or order.user_id != session.user_id:
        return error_response(404, "NOT_FOUND", "Order not found.")
    return order_out(db, order)


operator_orders_router = APIRouter(prefix="/api/operator/orders", tags=["operator-orders"])


def _student_name(db: Session, order: Order) -> str:
    user = db.get(User, order.user_id)
    return user.full_name if user else ""


def _has_print_jobs(db: Session, order: Order) -> bool:
    return db.query(PrintJob).filter(PrintJob.order_id == order.id).count() > 0


def _operator_order_out(db: Session, order: Order) -> dict:
    data = order_out(db, order)
    data["student"] = _student_name(db, order)
    data["pickup_estimate"] = (
        orders.pickup_estimate_for(order.paid_at).isoformat() if order.paid_at else None
    )
    for job in data["print_jobs"]:
        job["file_url"] = f"/api/print-jobs/{job['id']}/file"
    return data


@operator_orders_router.get("")
def operator_queue(
    status: str | None = Query(default=None),
    _operator: User = Depends(require_operator_ready),
    db: Session = Depends(get_db),
):
    if status is not None and status not in orders.QUEUE_STATES:
        return error_response(422, "VALIDATION_ERROR", "Unknown status.",
                              [{"field": "status", "message": "Unknown status."}])
    states = [status] if status else list(orders.QUEUE_STATES)
    rows = (
        db.query(Order)
        .filter(Order.status.in_(states))
        .order_by(Order.paid_at.asc().nulls_last(), Order.id.asc())
        .all()
    )
    items = []
    for o in rows:
        count = sum(i.quantity for i in db.query(OrderItem).filter(OrderItem.order_id == o.id).all())
        items.append({
            "id": o.id,
            "status": o.status,
            "student": _student_name(db, o),
            "total": money(o.total),
            "item_count": count,
            "has_print_jobs": _has_print_jobs(db, o),
            "paid_at": o.paid_at.isoformat() if o.paid_at else None,
            "pickup_estimate": orders.pickup_estimate_for(o.paid_at).isoformat() if o.paid_at else None,
        })
    return {"items": items}


@operator_orders_router.get("/{order_id}")
def operator_order_detail(
    order_id: int,
    _operator: User = Depends(require_operator_ready),
    db: Session = Depends(get_db),
):
    order = db.get(Order, order_id)
    if order is None:
        return error_response(404, "NOT_FOUND", "Order not found.")
    return _operator_order_out(db, order)


@operator_orders_router.post("/{order_id}/status")
def operator_change_status(
    order_id: int,
    body: OrderStatusRequest,
    operator: User = Depends(require_operator_ready),
    _csrf: UserSession = Depends(require_csrf),
    db: Session = Depends(get_db),
):
    if body.status not in orders.SETTABLE_STATES and body.status != "paid":
        return error_response(422, "VALIDATION_ERROR", "Unknown status.",
                              [{"field": "status", "message": "Allowed: preparing, ready, collected."}])
    order = db.get(Order, order_id)
    if order is None:
        return error_response(404, "NOT_FOUND", "Order not found.")
    try:
        orders.change_status(db, order, body.status, operator.id, datetime.now(timezone.utc))
    except orders.TransitionError as exc:
        return error_response(409, "CONFLICT", str(exc))
    db.refresh(order)
    return _operator_order_out(db, order)
