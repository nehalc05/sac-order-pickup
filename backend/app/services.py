import hashlib
import hmac
from datetime import datetime, timedelta
from decimal import Decimal

import razorpay
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import (
    CartItem,
    InventoryTransaction,
    Order,
    OrderItem,
    PaymentRecord,
    PrintJob,
    Product,
    Reservation,
)

HOLD = timedelta(minutes=10)
CENT = Decimal("0.01")


class CheckoutError(Exception):
    def __init__(self, message: str, details: list | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or []


class PaymentProviderError(Exception):
    pass


def razorpay_credentials() -> tuple[str, str, str]:
    s = get_settings()
    return (
        s.razorpay_key_id.strip(),
        s.razorpay_key_secret.strip(),
        s.razorpay_webhook_secret.strip(),
    )


def money(value: Decimal) -> str:
    return f"{Decimal(value).quantize(CENT):.2f}"


def to_paise(value: Decimal) -> int:
    return int((Decimal(value).quantize(CENT) * 100).to_integral_value())


def create_razorpay_order(amount_paise: int, receipt: str) -> str:
    key_id, key_secret, _ = razorpay_credentials()
    if not key_id or not key_secret:
        raise PaymentProviderError("Razorpay credentials are not configured.")
    try:
        client = razorpay.Client(auth=(key_id, key_secret))
        created = client.order.create({
            "amount": amount_paise,
            "currency": "INR",
            "receipt": receipt,
            "payment_capture": 1,
        })
    except Exception as exc:
        raise PaymentProviderError("Razorpay order could not be created.") from exc
    return created["id"]


def refund_payment(payment_id: str, amount_paise: int) -> bool:
    key_id, key_secret, _ = razorpay_credentials()
    if not key_id or not key_secret:
        return False
    try:
        client = razorpay.Client(auth=(key_id, key_secret))
        client.payment.refund(payment_id, {"amount": amount_paise})
    except Exception:
        return False
    return True


def verify_payment_signature(order_id: str, payment_id: str, signature: str) -> bool:
    _, secret, _ = razorpay_credentials()
    if not secret:
        return False
    expected = hmac.new(
        secret.encode("utf-8"), f"{order_id}|{payment_id}".encode("utf-8"), hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature or "")


def verify_webhook_signature(raw_body: bytes, signature: str | None) -> bool:
    _, _, secret = razorpay_credentials()
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def active_reserved_qty(db: Session, product_id: int, now: datetime, exclude_order_id: int | None = None) -> int:
    q = db.query(func.coalesce(func.sum(Reservation.quantity), 0)).filter(
        Reservation.product_id == product_id,
        Reservation.released_at.is_(None),
        Reservation.expires_at > now,
    )
    if exclude_order_id is not None:
        q = q.filter(Reservation.order_id != exclude_order_id)
    return int(q.scalar())


def lock_products(db: Session, product_ids: list[int]) -> dict[int, Product]:
    if not product_ids:
        return {}
    rows = (
        db.query(Product)
        .filter(Product.id.in_(product_ids))
        .order_by(Product.id)
        .with_for_update()
        .all()
    )
    return {p.id: p for p in rows}


def release_reservations(db: Session, order_id: int, now: datetime) -> None:
    db.query(Reservation).filter(
        Reservation.order_id == order_id, Reservation.released_at.is_(None)
    ).update({"released_at": now}, synchronize_session=False)


def unlink_print_jobs(db: Session, order_id: int) -> None:
    db.query(PrintJob).filter(PrintJob.order_id == order_id).update(
        {"order_id": None}, synchronize_session=False
    )


def purge_expired_reservations(db: Session, now: datetime) -> None:
    db.query(Reservation).filter(
        or_(Reservation.released_at.is_not(None), Reservation.expires_at <= now)
    ).delete(synchronize_session=False)


def build_checkout(db: Session, user_id: int, now: datetime) -> Order:
    key_id, key_secret, _ = razorpay_credentials()
    if not key_id or not key_secret:
        raise PaymentProviderError("Razorpay credentials are not configured.")

    purge_expired_reservations(db, now)

    previous = (
        db.query(Order)
        .filter(Order.user_id == user_id, Order.status == "pending_payment")
        .with_for_update()
        .all()
    )
    for old in previous:
        release_reservations(db, old.id, now)
        unlink_print_jobs(db, old.id)
        old.status = "cancelled"

    cart_rows = (
        db.query(CartItem)
        .filter(CartItem.user_id == user_id)
        .order_by(CartItem.product_id)
        .all()
    )
    print_jobs = (
        db.query(PrintJob)
        .filter(PrintJob.user_id == user_id, PrintJob.order_id.is_(None))
        .order_by(PrintJob.id)
        .all()
    )
    if not cart_rows and not print_jobs:
        raise CheckoutError("Your cart is empty.")

    products = lock_products(db, [r.product_id for r in cart_rows])
    conflicts = []
    for row in cart_rows:
        p = products.get(row.product_id)
        if p is None or not p.is_active:
            conflicts.append({
                "product_id": row.product_id,
                "name": p.name if p else "Unknown product",
                "requested": row.quantity,
                "available": 0,
            })
            continue
        available = max(0, p.stock_quantity - active_reserved_qty(db, p.id, now))
        if available < row.quantity:
            conflicts.append({
                "product_id": p.id,
                "name": p.name,
                "requested": row.quantity,
                "available": available,
            })
    if conflicts:
        raise CheckoutError("Your cart has changed. Please review it.", conflicts)

    lines = []
    total = Decimal("0.00")
    for row in cart_rows:
        p = products[row.product_id]
        line_total = (p.price * row.quantity).quantize(CENT)
        total += line_total
        lines.append((p, row.quantity, line_total))
    for job in print_jobs:
        total += job.charge
    total = total.quantize(CENT)

    reserved_until = now + HOLD
    order = Order(
        user_id=user_id,
        status="pending_payment",
        total=total,
        reserved_until=reserved_until,
        created_at=now,
    )
    db.add(order)
    db.flush()

    for p, qty, line_total in lines:
        db.add(OrderItem(
            order_id=order.id,
            product_id=p.id,
            name=p.name,
            unit_price=p.price,
            quantity=qty,
            line_total=line_total,
        ))
        db.add(Reservation(
            order_id=order.id,
            product_id=p.id,
            quantity=qty,
            expires_at=reserved_until,
        ))
    for job in print_jobs:
        job.order_id = order.id
    db.flush()

    order.razorpay_order_id = create_razorpay_order(to_paise(total), receipt=f"sac-{order.id}")
    return order


def confirm_payment(db: Session, order: Order, payment_id: str, amount_paise: int, now: datetime) -> None:
    # Serialize callbacks for this order before checking its current state or
    # the payment record. The caller may have loaded a stale order already.
    order = (
        db.query(Order).filter(Order.id == order.id)
        .populate_existing().with_for_update().one()
    )
    record = db.query(PaymentRecord).filter(PaymentRecord.razorpay_payment_id == payment_id).first()
    if record is not None:
        return

    if amount_paise != to_paise(order.total):
        mismatch = PaymentRecord(
            order_id=order.id, razorpay_payment_id=payment_id,
            amount_paise=amount_paise, note="amount_mismatch", created_at=now,
        )
        db.add(mismatch)
        db.commit()
        if not refund_payment(payment_id, amount_paise):
            mismatch.note = "auto_refund_failed"
            db.commit()
        return

    if order.status == "refund_required":
        db.add(PaymentRecord(
            order_id=order.id, razorpay_payment_id=payment_id,
            amount_paise=amount_paise, note="ignored_in_refund_required", created_at=now,
        ))
        db.commit()
        return

    if order.status != "pending_payment":
        already_refunded = db.query(PaymentRecord).filter(
            PaymentRecord.razorpay_payment_id == payment_id,
            PaymentRecord.note == "auto_refunded",
        ).first()
        if already_refunded is not None:
            return
        refunded = refund_payment(payment_id, amount_paise)
        db.add(PaymentRecord(
            order_id=order.id, razorpay_payment_id=payment_id,
            amount_paise=amount_paise,
            note="auto_refunded" if refunded else "auto_refund_failed",
            created_at=now,
        ))
        db.commit()
        return

    db.add(PaymentRecord(order_id=order.id, razorpay_payment_id=payment_id,
                         amount_paise=amount_paise, note="captured", created_at=now))

    items = db.query(OrderItem).filter(OrderItem.order_id == order.id).order_by(OrderItem.product_id).all()
    products = lock_products(db, [i.product_id for i in items])

    # Recheck even an active hold because stock can be adjusted by an operator.
    # Other orders' unexpired reservations must remain available to them.
    for item in items:
        p = products[item.product_id]
        free = max(0, p.stock_quantity - active_reserved_qty(db, p.id, now, exclude_order_id=order.id))
        if free < item.quantity:
            release_reservations(db, order.id, now)
            order.status = "refund_required"
            db.commit()
            return

    for item in items:
        p = products[item.product_id]
        p.stock_quantity -= item.quantity
        db.add(InventoryTransaction(product_id=p.id, order_id=order.id,
                                    change=-item.quantity, reason="order_paid", created_at=now))
    release_reservations(db, order.id, now)
    db.query(CartItem).filter(
        CartItem.user_id == order.user_id,
        CartItem.product_id.in_([i.product_id for i in items]),
    ).delete(synchronize_session=False)
    order.status = "paid"
    order.paid_at = now
    db.commit()


def fail_order(db: Session, order: Order, now: datetime) -> None:
    order = (
        db.query(Order).filter(Order.id == order.id)
        .populate_existing().with_for_update().one()
    )
    if order.status != "pending_payment":
        return
    release_reservations(db, order.id, now)
    unlink_print_jobs(db, order.id)
    order.status = "payment_failed"
    db.commit()
