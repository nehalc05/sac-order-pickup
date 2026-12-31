import os
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://sac_user:sac_local_password@localhost:5432/sac_test",
)

os.environ["DATABASE_URL"] = TEST_DATABASE_URL

from app import db as app_db  # noqa: E402
from app import models  # noqa: E402,F401
from app import otp, services  # noqa: E402
from app.auth import create_session, hash_password  # noqa: E402
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402
from app.models import (  # noqa: E402
    CartItem,
    Category,
    Order,
    OrderStatusEvent,
    PrintJob,
    Product,
    User,
)

test_engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
TestSessionLocal = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)


def override_get_db():
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[app_db.get_db] = override_get_db


@pytest.fixture(autouse=True)
def fresh_tables():
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield


@pytest.fixture(autouse=True)
def fake_razorpay(monkeypatch):
    calls = []

    def fake_create(amount_paise, receipt):
        calls.append(amount_paise)
        return f"order_test_{len(calls)}"

    monkeypatch.setattr(
        services,
        "razorpay_credentials",
        lambda: ("rzp_test_key", "test_secret", "test_webhook_secret"),
    )
    monkeypatch.setattr(services, "create_razorpay_order", fake_create)
    return calls


@pytest.fixture(autouse=True)
def fake_mail(monkeypatch):
    sent = []

    def fake_send(email, code):
        sent.append((email, code))

    monkeypatch.setattr(otp, "send_code_email", fake_send)
    monkeypatch.setattr(otp, "_secret", lambda: b"test-secret")
    return sent


@pytest.fixture
def client():
    return TestClient(app)


BASE_TIME = datetime(2026, 12, 31, 10, 0, tzinfo=timezone.utc)


def _create_order(
    user_email,
    price="55.00",
    qty=1,
    paid=False,
    paid_at=None,
    full_name=None,
):
    with TestSessionLocal() as db:
        user = User(
            full_name=full_name or user_email.split("@")[0],
            email=user_email.lower(),
            password_hash=None,
            role="student",
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        category = db.query(Category).first()
        if category is None:
            category = Category(name="Notebooks")
            db.add(category)
            db.flush()

        product = Product(
            name=f"Product {price}",
            description="Test product.",
            category_id=category.id,
            price=Decimal(price),
            stock_quantity=max(10, qty + 5),
            is_active=True,
        )
        db.add(product)
        db.flush()
        db.add(CartItem(user_id=user.id, product_id=product.id, quantity=qty))
        db.commit()

        now = paid_at if paid_at is not None else datetime.now(timezone.utc)
        order = services.build_checkout(db, user.id, now)
        db.commit()
        order_id = order.id
        if paid:
            services.confirm_payment(
                db,
                order,
                f"pay_test_{order_id}",
                services.to_paise(order.total),
                now,
            )
            db.refresh(order)
            assert order.status == "paid"
            assert order.paid_at is not None
        return order_id


def make_paid_order(user_email, price="55.00", qty=1, paid_at=None, full_name=None):
    return _create_order(
        user_email,
        price=price,
        qty=qty,
        paid=True,
        paid_at=paid_at,
        full_name=full_name,
    )


def make_pending_order(user_email, price="55.00", qty=1):
    return _create_order(user_email, price=price, qty=qty, paid=False)


def _create_operator(email, password, must_change_password):
    with TestSessionLocal() as db:
        db.add(User(
            full_name="Operator",
            email=email.lower(),
            password_hash=hash_password(password),
            role="operator",
            must_change_password=must_change_password,
            is_disabled=False,
        ))
        db.commit()
    client = TestClient(app)
    login = client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
    )
    assert login.status_code == 200
    return client, login.json()["csrf_token"]


def make_operator(email="operator@example.com", password="OperatorPass123"):
    return _create_operator(email, password, must_change_password=False)


def make_operator_needing_change(email="forced@example.com", password="OperatorPass123"):
    return _create_operator(email, password, must_change_password=True)


def operator_id_for(email):
    with TestSessionLocal() as db:
        return db.query(User).filter(User.email == email.lower()).one().id


def student_client_for(email):
    with TestSessionLocal() as db:
        user = db.query(User).filter(User.email == email.lower()).one()
        raw_token, csrf_token = create_session(db, user.id, datetime.now(timezone.utc))
    client = TestClient(app)
    client.cookies.set("sac_session", raw_token)
    return client, csrf_token


def change_status(client, csrf, order_id, status, include_csrf=True):
    headers = {"X-CSRF-Token": csrf} if include_csrf else {}
    return client.post(
        f"/api/operator/orders/{order_id}/status",
        json={"status": status},
        headers=headers,
    )


def test_queue_lists_paid_order_with_pickup_estimate(fake_razorpay):
    order_id = make_paid_order("queue@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, _ = make_operator("queue-op@example.com")

    response = operator.get("/api/operator/orders")

    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["id"] == order_id
    assert items[0]["status"] == "paid"
    assert items[0]["pickup_estimate"] == (BASE_TIME + timedelta(minutes=15)).isoformat()


def test_queue_orders_oldest_first_by_paid_at(fake_razorpay):
    newer = make_paid_order(
        "newer@mail.jiit.ac.in",
        paid_at=BASE_TIME + timedelta(minutes=5),
    )
    older = make_paid_order("older@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, _ = make_operator("order-op@example.com")

    response = operator.get("/api/operator/orders")

    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [older, newer]


def test_queue_status_filter_returns_only_that_state(fake_razorpay):
    preparing_order = make_paid_order("preparing@mail.jiit.ac.in", paid_at=BASE_TIME)
    paid_order = make_paid_order(
        "paid@mail.jiit.ac.in",
        paid_at=BASE_TIME + timedelta(minutes=5),
    )
    operator, csrf = make_operator("filter-op@example.com")
    assert change_status(operator, csrf, preparing_order, "preparing").status_code == 200

    paid_response = operator.get("/api/operator/orders", params={"status": "paid"})
    preparing_response = operator.get(
        "/api/operator/orders",
        params={"status": "preparing"},
    )

    assert [item["id"] for item in paid_response.json()["items"]] == [paid_order]
    assert [item["id"] for item in preparing_response.json()["items"]] == [preparing_order]


def test_queue_unknown_status_filter_returns_422(fake_razorpay):
    make_paid_order("unknown@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, _ = make_operator("unknown-op@example.com")

    response = operator.get("/api/operator/orders", params={"status": "cancelled"})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_student_calling_queue_returns_403(fake_razorpay):
    email = "student-queue@mail.jiit.ac.in"
    make_paid_order(email, paid_at=BASE_TIME)
    student, _ = student_client_for(email)

    response = student.get("/api/operator/orders")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"


def test_anonymous_calling_queue_returns_401():
    response = TestClient(app).get("/api/operator/orders")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_AUTHENTICATED"


def test_operator_needing_password_change_gets_403():
    operator, _ = make_operator_needing_change("change-op@example.com")

    response = operator.get("/api/operator/orders")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    assert response.json()["error"]["message"] == "Password change required."


def test_operator_order_detail_includes_student_items_jobs_and_estimate(fake_razorpay):
    email = "detail@mail.jiit.ac.in"
    order_id = make_paid_order(
        email,
        price="55.00",
        qty=2,
        paid_at=BASE_TIME,
        full_name="2021ucs1234",
    )
    with TestSessionLocal() as db:
        order = db.get(Order, order_id)
        job = PrintJob(
            user_id=order.user_id,
            order_id=order_id,
            original_filename="notes.pdf",
            stored_name=f"stored-{order_id}.pdf",
            page_count=1,
            copies=1,
            colour=False,
            unit_rate=Decimal("2.00"),
            charge=Decimal("2.00"),
        )
        db.add(job)
        db.commit()
        job_id = job.id
    operator, _ = make_operator("detail-op@example.com")

    response = operator.get(f"/api/operator/orders/{order_id}")

    assert response.status_code == 200
    body = response.json()
    assert body["student"] == "2021ucs1234"
    assert body["status"] == "paid"
    assert body["items"][0]["quantity"] == 2
    assert body["print_jobs"][0]["id"] == job_id
    assert body["print_jobs"][0]["file_url"] == f"/api/print-jobs/{job_id}/file"
    assert body["pickup_estimate"] == (BASE_TIME + timedelta(minutes=15)).isoformat()


def test_operator_order_detail_missing_returns_404():
    operator, _ = make_operator("missing-op@example.com")

    response = operator.get("/api/operator/orders/999999")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_paid_to_preparing_records_event_with_operator(fake_razorpay):
    order_id = make_paid_order("paid-prep@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("event-op@example.com")
    operator_id = operator_id_for("event-op@example.com")

    response = change_status(operator, csrf, order_id, "preparing")

    assert response.status_code == 200
    assert response.json()["status"] == "preparing"
    with TestSessionLocal() as db:
        events = db.query(OrderStatusEvent).filter(OrderStatusEvent.order_id == order_id).all()
        assert len(events) == 1
        assert events[0].from_status == "paid"
        assert events[0].to_status == "preparing"
        assert events[0].operator_id == operator_id


def test_preparing_to_ready_returns_200(fake_razorpay):
    order_id = make_paid_order("prep-ready@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("prep-ready-op@example.com")
    assert change_status(operator, csrf, order_id, "preparing").status_code == 200

    response = change_status(operator, csrf, order_id, "ready")

    assert response.status_code == 200
    assert response.json()["status"] == "ready"


def test_ready_to_collected_returns_200(fake_razorpay):
    order_id = make_paid_order("ready-collected@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("ready-collected-op@example.com")
    assert change_status(operator, csrf, order_id, "preparing").status_code == 200
    assert change_status(operator, csrf, order_id, "ready").status_code == 200

    response = change_status(operator, csrf, order_id, "collected")

    assert response.status_code == 200
    assert response.json()["status"] == "collected"


def test_paid_to_ready_skips_step_returns_409_and_status_unchanged(fake_razorpay):
    order_id = make_paid_order("skip@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("skip-op@example.com")

    response = change_status(operator, csrf, order_id, "ready")

    assert response.status_code == 409
    assert response.json()["error"]["message"] == "Cannot move from paid to ready."
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.query(OrderStatusEvent).count() == 0


def test_collected_to_paid_returns_409(fake_razorpay):
    order_id = make_paid_order("collected-paid@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("collected-paid-op@example.com")
    assert change_status(operator, csrf, order_id, "preparing").status_code == 200
    assert change_status(operator, csrf, order_id, "ready").status_code == 200
    assert change_status(operator, csrf, order_id, "collected").status_code == 200

    response = change_status(operator, csrf, order_id, "paid")

    assert response.status_code == 409


def test_refund_required_to_preparing_returns_409_and_status_unchanged(fake_razorpay):
    order_id = make_paid_order("refund@mail.jiit.ac.in", paid_at=BASE_TIME)
    with TestSessionLocal() as db:
        order = db.get(Order, order_id)
        order.status = "refund_required"
        db.commit()
    operator, csrf = make_operator("refund-op@example.com")

    response = change_status(operator, csrf, order_id, "preparing")

    assert response.status_code == 409
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "refund_required"


def test_status_change_without_csrf_returns_403(fake_razorpay):
    order_id = make_paid_order("no-csrf@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("no-csrf-op@example.com")

    response = change_status(operator, csrf, order_id, "preparing", include_csrf=False)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"


def test_unknown_target_status_returns_422(fake_razorpay):
    order_id = make_paid_order("invalid-target@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("invalid-target-op@example.com")

    response = change_status(operator, csrf, order_id, "cancelled")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"


def test_student_calling_status_route_returns_403_and_nothing_changes(fake_razorpay):
    email = "student-status@mail.jiit.ac.in"
    order_id = make_paid_order(email, paid_at=BASE_TIME)
    student, csrf = student_client_for(email)

    response = change_status(student, csrf, order_id, "preparing")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.query(OrderStatusEvent).count() == 0


def test_status_change_missing_order_returns_404():
    operator, csrf = make_operator("missing-status-op@example.com")

    response = change_status(operator, csrf, 999999, "preparing")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_pickup_estimate_does_not_change_after_status_change(fake_razorpay):
    order_id = make_paid_order("estimate@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("estimate-op@example.com")
    before = operator.get(f"/api/operator/orders/{order_id}").json()["pickup_estimate"]

    response = change_status(operator, csrf, order_id, "preparing")

    assert response.status_code == 200
    assert response.json()["pickup_estimate"] == before
    after = operator.get(f"/api/operator/orders/{order_id}").json()["pickup_estimate"]
    assert after == before


def test_student_current_order_shows_status_and_estimate_without_operator(fake_razorpay):
    email = "current@mail.jiit.ac.in"
    make_paid_order(email, paid_at=BASE_TIME)
    student, _ = student_client_for(email)

    response = student.get("/api/orders/current")

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "paid"
    assert body["pickup_estimate"] == (BASE_TIME + timedelta(minutes=15)).isoformat()
    assert "operator" not in response.text.lower()


def test_unpaid_order_current_has_null_pickup_estimate(fake_razorpay):
    email = "unpaid@mail.jiit.ac.in"
    make_pending_order(email)
    student, _ = student_client_for(email)

    response = student.get("/api/orders/current")

    assert response.status_code == 200
    assert response.json()["status"] == "pending_payment"
    assert response.json()["pickup_estimate"] is None


def test_every_status_change_creates_one_event(fake_razorpay):
    order_id = make_paid_order("events@mail.jiit.ac.in", paid_at=BASE_TIME)
    operator, csrf = make_operator("events-op@example.com")
    operator_id = operator_id_for("events-op@example.com")
    for status in ("preparing", "ready", "collected"):
        assert change_status(operator, csrf, order_id, status).status_code == 200

    with TestSessionLocal() as db:
        events = (
            db.query(OrderStatusEvent)
            .filter(OrderStatusEvent.order_id == order_id)
            .order_by(OrderStatusEvent.id)
            .all()
        )
        assert len(events) == 3
        assert [(e.from_status, e.to_status) for e in events] == [
            ("paid", "preparing"),
            ("preparing", "ready"),
            ("ready", "collected"),
        ]
        assert all(e.operator_id == operator_id for e in events)
