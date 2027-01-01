import hashlib
import hmac
import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from threading import Barrier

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
from app.auth import create_session  # noqa: E402
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402
from app import models  # noqa: E402,F401
from app import services  # noqa: E402
from app.models import (  # noqa: E402
    CartItem,
    Category,
    InventoryTransaction,
    Order,
    PaymentRecord,
    PrintJob,
    Product,
    Reservation,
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
def fake_refund(monkeypatch):
    calls = []

    def fake_refund_payment(payment_id, amount_paise):
        calls.append((payment_id, amount_paise))
        return True

    monkeypatch.setattr(services, "refund_payment", fake_refund_payment)
    return calls


@pytest.fixture
def client():
    return TestClient(app)


def make_product(name="A4 Notebook", price="55.00", stock=10, active=True):
    with TestSessionLocal() as db:
        category = db.query(Category).first()
        if category is None:
            category = Category(name="Notebooks")
            db.add(category)
            db.flush()
        product = Product(
            name=name,
            description="Test product.",
            category_id=category.id,
            price=Decimal(price),
            stock_quantity=stock,
            is_active=active,
        )
        db.add(product)
        db.commit()
        return product.id


def register(email="asha@example.com"):
    client = TestClient(app)
    with TestSessionLocal() as db:
        user = User(
            full_name="Asha Verma",
            email=email.lower(),
            password_hash=None,
            role="student",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        raw_token, csrf_token = create_session(db, user.id, datetime.now(timezone.utc))
    client.cookies.set("sac_session", raw_token)
    return client, csrf_token


def user_id_for(email="asha@example.com"):
    with TestSessionLocal() as db:
        return db.query(User).filter(User.email == email.lower()).one().id


def add_to_cart(client, csrf, product_id, qty):
    return client.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": qty},
        headers={"X-CSRF-Token": csrf},
    )


def do_checkout(client, csrf):
    return client.post("/api/checkout", json={}, headers={"X-CSRF-Token": csrf})


def sign_payment(order_id, payment_id):
    return hmac.new(
        b"test_secret",
        f"{order_id}|{payment_id}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def sign_webhook(body: bytes):
    return hmac.new(b"test_webhook_secret", body, hashlib.sha256).hexdigest()


def webhook(client, event: dict):
    body = json.dumps(event).encode()
    return client.post(
        "/api/payments/webhook",
        content=body,
        headers={
            "Content-Type": "application/json",
            "X-Razorpay-Signature": sign_webhook(body),
        },
    )


def captured_event(order_id_rp, payment_id, amount_paise):
    return {
        "event": "payment.captured",
        "payload": {
            "payment": {
                "entity": {
                    "id": payment_id,
                    "order_id": order_id_rp,
                    "amount": amount_paise,
                }
            }
        },
    }


def verify(client, csrf, rp_order_id, payment_id, signature=None):
    if signature is None:
        signature = sign_payment(rp_order_id, payment_id)
    return client.post(
        "/api/payments/verify",
        json={
            "razorpay_order_id": rp_order_id,
            "razorpay_payment_id": payment_id,
            "razorpay_signature": signature,
        },
        headers={"X-CSRF-Token": csrf},
    )


def create_print_job(user_id, charge="16.00", order_id=None, stored_name="placeholder.pdf"):
    with TestSessionLocal() as db:
        job = PrintJob(
            user_id=user_id,
            original_filename="notes.pdf",
            stored_name=stored_name,
            page_count=1,
            copies=1,
            colour=False,
            order_id=order_id,
            unit_rate=Decimal("2.00"),
            charge=Decimal(charge),
        )
        db.add(job)
        db.commit()
        return job.id


def test_checkout_with_empty_cart_returns_409():
    student, csrf = register()
    response = do_checkout(student, csrf)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"
    assert response.json()["error"]["message"] == "Your cart is empty."


def test_checkout_returns_201_with_totals_and_payment(fake_razorpay):
    product_id = make_product(price="55.00", stock=10)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200

    response = do_checkout(student, csrf)
    assert response.status_code == 201
    body = response.json()
    assert body["order"]["status"] == "pending_payment"
    assert body["order"]["total"] == "110.00"
    assert body["order"]["reserved_until"]
    assert body["payment"]["razorpay_order_id"] == "order_test_1"
    assert body["payment"]["currency"] == "INR"
    assert body["payment"]["key_id"] == "rzp_test_key"
    assert set(body["payment"]) == {"razorpay_order_id", "currency", "key_id"}
    assert "test_secret" not in response.text
    assert "test_webhook_secret" not in response.text
    assert fake_razorpay == [11000]


def test_checkout_print_job_only_uses_job_charge(fake_razorpay):
    student, csrf = register()
    user_id = user_id_for()
    create_print_job(user_id, charge="16.00")

    response = do_checkout(student, csrf)
    assert response.status_code == 201
    body = response.json()
    assert body["order"]["total"] == "16.00"
    assert body["order"]["status"] == "pending_payment"
    assert fake_razorpay == [1600]


def test_checkout_short_stock_returns_details_and_saves_nothing():
    product_id = make_product(name="A4 Notebook", price="55.00", stock=2)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    with TestSessionLocal() as db:
        product = db.get(Product, product_id)
        product.stock_quantity = 1
        db.commit()

    response = do_checkout(student, csrf)
    assert response.status_code == 409
    body = response.json()
    assert body["error"]["code"] == "CONFLICT"
    assert body["error"]["message"] == "Your cart has changed. Please review it."
    assert body["error"]["details"] == [
        {
            "product_id": product_id,
            "name": "A4 Notebook",
            "requested": 2,
            "available": 1,
        }
    ]
    with TestSessionLocal() as db:
        assert db.query(Order).count() == 0
        assert db.query(Reservation).count() == 0


def test_second_student_cannot_reserve_last_unit_during_active_hold():
    product_id = make_product(name="A4 Notebook", price="55.00", stock=1)
    first, first_csrf = register("first@example.com")
    second, second_csrf = register("second@example.com")

    assert add_to_cart(first, first_csrf, product_id, 1).status_code == 200
    assert do_checkout(first, first_csrf).status_code == 201

    assert add_to_cart(second, second_csrf, product_id, 1).status_code == 200
    response = do_checkout(second, second_csrf)
    assert response.status_code == 409
    assert response.json()["error"]["message"] == "Your cart has changed. Please review it."
    assert response.json()["error"]["details"] == [
        {
            "product_id": product_id,
            "name": "A4 Notebook",
            "requested": 1,
            "available": 0,
        }
    ]


def test_razorpay_failure_returns_500_and_saves_nothing(monkeypatch):
    product_id = make_product(price="55.00", stock=10)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200

    def fail_create(amount_paise, receipt):
        raise services.PaymentProviderError("provider unavailable")

    monkeypatch.setattr(services, "create_razorpay_order", fail_create)

    response = do_checkout(student, csrf)
    assert response.status_code == 500
    body = response.json()
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert body["error"]["message"] == "Something went wrong. Please try again."
    with TestSessionLocal() as db:
        assert db.query(Order).count() == 0
        assert db.query(Reservation).count() == 0


def test_missing_razorpay_key_id_returns_500_and_saves_nothing(monkeypatch):
    product_id = make_product(price="55.00", stock=10)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    monkeypatch.setattr(services, "razorpay_credentials", lambda: ("", "", ""))
    monkeypatch.setattr(
        services,
        "create_razorpay_order",
        lambda amount_paise, receipt: pytest.fail("Razorpay should not be called without a key ID"),
    )

    response = do_checkout(student, csrf)
    assert response.status_code == 500
    body = response.json()
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert body["error"]["message"] == "Something went wrong. Please try again."
    with TestSessionLocal() as db:
        assert db.query(Order).count() == 0
        assert db.query(Reservation).count() == 0


def test_second_checkout_cancels_previous_and_releases_reservations():
    product_id = make_product(price="10.00", stock=1)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200

    first = do_checkout(student, csrf)
    assert first.status_code == 201
    first_id = first.json()["order"]["id"]

    second = do_checkout(student, csrf)
    assert second.status_code == 201
    second_id = second.json()["order"]["id"]
    assert second_id != first_id

    with TestSessionLocal() as db:
        old_order = db.get(Order, first_id)
        assert old_order.status == "cancelled"
        old_reservations = db.query(Reservation).filter(Reservation.order_id == first_id).all()
        assert old_reservations
        assert all(r.released_at is not None for r in old_reservations)

        new_order = db.get(Order, second_id)
        assert new_order.status == "pending_payment"
        new_reservations = db.query(Reservation).filter(Reservation.order_id == second_id).all()
        assert new_reservations
        assert all(r.released_at is None for r in new_reservations)

        product = db.get(Product, product_id)
        assert product.stock_quantity == 1


def test_verify_valid_signature_marks_paid_deducts_stock_and_clears_cart():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register("payer@example.com")
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    response = verify(student, csrf, rp_order_id, "pay_test_1")
    assert response.status_code == 200
    body = response.json()
    assert body["order"] == {"id": order_id, "status": "paid", "total": "20.00"}

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.get(Product, product_id).stock_quantity == 3
        assert db.query(CartItem).filter(CartItem.product_id == product_id).count() == 0
        reservations = db.query(Reservation).filter(Reservation.order_id == order_id).all()
        assert reservations
        assert all(r.released_at is not None for r in reservations)


def test_verify_wrong_signature_returns_400_and_leaves_order_pending():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    response = verify(student, csrf, rp_order_id, "pay_bad_sig", signature="0" * 64)
    assert response.status_code == 400
    body = response.json()
    assert body["error"]["code"] == "BAD_REQUEST"
    assert body["error"]["message"] == "Payment could not be verified."

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "pending_payment"
        assert db.get(Product, product_id).stock_quantity == 5


def test_verify_same_payment_twice_deducts_stock_once():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    first = verify(student, csrf, rp_order_id, "pay_repeat_1")
    assert first.status_code == 200
    assert first.json()["order"]["status"] == "paid"

    second = verify(student, csrf, rp_order_id, "pay_repeat_1")
    assert second.status_code == 200
    assert second.json()["order"]["status"] == "paid"

    with TestSessionLocal() as db:
        assert db.get(Product, product_id).stock_quantity == 3
        assert db.query(PaymentRecord).filter(
            PaymentRecord.razorpay_payment_id == "pay_repeat_1"
        ).count() == 1
        assert db.query(InventoryTransaction).filter(
            InventoryTransaction.order_id == order_id
        ).count() == 1


def test_webhook_wrong_signature_returns_400():
    anonymous = TestClient(app)
    event = captured_event("order_test_1", "pay_bad_hook", 10000)
    body = json.dumps(event).encode()
    response = anonymous.post(
        "/api/payments/webhook",
        content=body,
        headers={
            "Content-Type": "application/json",
            "X-Razorpay-Signature": "wrong",
        },
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "BAD_REQUEST"


def test_webhook_captured_matching_amount_marks_order_paid():
    product_id = make_product(price="55.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    anonymous = TestClient(app)
    response = webhook(anonymous, captured_event(rp_order_id, "pay_hook_ok", 11000))
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.get(Product, product_id).stock_quantity == 3
        assert db.query(CartItem).filter(CartItem.product_id == product_id).count() == 0
        reservations = db.query(Reservation).filter(Reservation.order_id == order_id).all()
        assert reservations
        assert all(r.released_at is not None for r in reservations)
        record = db.query(PaymentRecord).filter(
            PaymentRecord.razorpay_payment_id == "pay_hook_ok"
        ).one()
        assert record.note == "captured"


def test_webhook_captured_amount_mismatch_records_payment_and_leaves_pending():
    product_id = make_product(price="55.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    anonymous = TestClient(app)
    response = webhook(anonymous, captured_event(rp_order_id, "pay_short", 10000))
    assert response.status_code == 200

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "pending_payment"
        assert db.get(Product, product_id).stock_quantity == 5
        record = db.query(PaymentRecord).filter(
            PaymentRecord.razorpay_payment_id == "pay_short"
        ).one()
        assert record.note == "amount_mismatch"
        assert record.amount_paise == 10000
        reservations = db.query(Reservation).filter(Reservation.order_id == order_id).all()
        assert reservations
        assert all(r.released_at is None for r in reservations)


def test_webhook_payment_failed_releases_reservations_and_unlinks_print_jobs():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    user_id = user_id_for()
    job_id = create_print_job(user_id, charge="16.00")
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    with TestSessionLocal() as db:
        assert db.get(PrintJob, job_id).order_id == order_id

    anonymous = TestClient(app)
    event = {
        "event": "payment.failed",
        "payload": {
            "payment": {
                "entity": {
                    "id": "pay_failed_1",
                    "order_id": rp_order_id,
                    "amount": 2600,
                }
            }
        },
    }
    response = webhook(anonymous, event)
    assert response.status_code == 200

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "payment_failed"
        reservations = db.query(Reservation).filter(Reservation.order_id == order_id).all()
        assert reservations
        assert all(r.released_at is not None for r in reservations)
        assert db.get(PrintJob, job_id).order_id is None
        assert db.get(Product, product_id).stock_quantity == 5


def test_webhook_same_captured_event_twice_is_idempotent():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    anonymous = TestClient(app)
    event = captured_event(rp_order_id, "pay_dup_hook", 2000)
    assert webhook(anonymous, event).status_code == 200
    assert webhook(anonymous, event).status_code == 200

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.get(Product, product_id).stock_quantity == 3
        assert db.query(PaymentRecord).filter(
            PaymentRecord.razorpay_payment_id == "pay_dup_hook"
        ).count() == 1
        assert db.query(InventoryTransaction).filter(
            InventoryTransaction.order_id == order_id
        ).count() == 1


def test_reservation_uses_same_ten_minute_expiry():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    with TestSessionLocal() as db:
        order = db.get(Order, checkout.json()["order"]["id"])
        reservation = db.query(Reservation).filter(Reservation.order_id == order.id).one()
        assert order.reserved_until - order.created_at == timedelta(minutes=10)
        assert reservation.expires_at == order.reserved_until
        assert services.active_reserved_qty(db, product_id, order.reserved_until - timedelta(microseconds=1)) == 2
        assert services.active_reserved_qty(db, product_id, order.reserved_until) == 0


def test_concurrent_captured_webhooks_deduct_once():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    event = captured_event(rp_id, "pay_concurrent", 2000)
    barrier = Barrier(2)

    def deliver():
        with TestClient(app) as client:
            barrier.wait(timeout=10)
            return webhook(client, event).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(deliver) for _ in range(2)]
        assert [future.result(timeout=20) for future in futures] == [200, 200]
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.get(Product, product_id).stock_quantity == 3
        assert db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_concurrent").count() == 1
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 1


def test_late_capture_with_unlinked_print_work_is_refunded(fake_refund):
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    create_print_job(user_id_for(), charge="16.00")
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    client = TestClient(app)
    failed = {"event": "payment.failed", "payload": {"payment": {"entity": {"order_id": rp_id}}}}
    assert webhook(client, failed).status_code == 200
    assert webhook(client, captured_event(rp_id, "pay_print_late", 2600)).status_code == 200
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "payment_failed"
        assert db.get(Product, product_id).stock_quantity == 5
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 0
        assert db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_print_late").one().note == "auto_refunded"
    assert fake_refund == [("pay_print_late", 2600)]


def test_capture_after_stock_adjustment_does_not_make_stock_negative():
    product_id = make_product(price="10.00", stock=2)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    with TestSessionLocal() as db:
        db.get(Product, product_id).stock_quantity = 1
        db.commit()
    assert webhook(TestClient(app), captured_event(rp_id, "pay_adjusted", 2000)).status_code == 200
    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "refund_required"
        assert db.get(Product, product_id).stock_quantity == 1
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 0


def test_expired_hold_with_stock_free_marks_paid():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]
    rp_order_id = checkout.json()["payment"]["razorpay_order_id"]

    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    with TestSessionLocal() as db:
        order = db.get(Order, order_id)
        order.reserved_until = past
        for reservation in db.query(Reservation).filter(Reservation.order_id == order_id).all():
            reservation.expires_at = past
        db.commit()

    response = verify(student, csrf, rp_order_id, "pay_expired_free")
    assert response.status_code == 200
    assert response.json()["order"]["status"] == "paid"

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.get(Product, product_id).stock_quantity == 3
        reservations = db.query(Reservation).filter(Reservation.order_id == order_id).all()
        assert all(r.released_at is not None for r in reservations)
        assert db.query(CartItem).filter(CartItem.product_id == product_id).count() == 0


def test_expired_hold_with_stock_taken_goes_refund_required_and_keeps_stock():
    product_id = make_product(price="10.00", stock=1)
    first, first_csrf = register("first@example.com")
    second, second_csrf = register("second@example.com")

    assert add_to_cart(first, first_csrf, product_id, 1).status_code == 200
    first_checkout = do_checkout(first, first_csrf)
    assert first_checkout.status_code == 201
    first_order_id = first_checkout.json()["order"]["id"]
    first_rp_order_id = first_checkout.json()["payment"]["razorpay_order_id"]

    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    with TestSessionLocal() as db:
        order = db.get(Order, first_order_id)
        order.reserved_until = past
        for reservation in db.query(Reservation).filter(Reservation.order_id == first_order_id).all():
            reservation.expires_at = past
        db.commit()

    assert add_to_cart(second, second_csrf, product_id, 1).status_code == 200
    second_checkout = do_checkout(second, second_csrf)
    assert second_checkout.status_code == 201
    second_order_id = second_checkout.json()["order"]["id"]

    response = verify(first, first_csrf, first_rp_order_id, "pay_expired_taken")
    assert response.status_code == 200
    assert response.json()["order"]["status"] == "refund_required"

    with TestSessionLocal() as db:
        assert db.get(Order, first_order_id).status == "refund_required"
        assert db.get(Order, second_order_id).status == "pending_payment"
        assert db.get(Product, product_id).stock_quantity == 1
        second_reservations = db.query(Reservation).filter(
            Reservation.order_id == second_order_id
        ).all()
        assert second_reservations
        assert all(r.released_at is None for r in second_reservations)


def test_late_capture_for_payment_failed_is_refunded_and_order_unchanged(fake_refund):
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    client = TestClient(app)
    failed = {"event": "payment.failed", "payload": {"payment": {"entity": {"order_id": rp_id}}}}
    assert webhook(client, failed).status_code == 200

    assert webhook(client, captured_event(rp_id, "pay_late_failed", 1000)).status_code == 200

    with TestSessionLocal() as db:
        order = db.get(Order, order_id)
        assert order.status == "payment_failed"
        assert order.paid_at is None
        assert db.get(Product, product_id).stock_quantity == 5
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 0
        assert db.query(CartItem).filter_by(user_id=order.user_id, product_id=product_id).count() == 1
        record = db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_late_failed").one()
        assert record.note == "auto_refunded"
        assert record.amount_paise == 1000
    assert fake_refund == [("pay_late_failed", 1000)]


def test_capture_for_paid_order_is_refunded_without_second_stock_deduction(fake_refund):
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    client = TestClient(app)
    assert webhook(client, captured_event(rp_id, "pay_paid_first", 2000)).status_code == 200
    assert webhook(client, captured_event(rp_id, "pay_paid_second", 2000)).status_code == 200

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.get(Product, product_id).stock_quantity == 3
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 1
        assert db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_paid_first").one().note == "captured"
        record = db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_paid_second").one()
        assert record.note == "auto_refunded"
        assert record.amount_paise == 2000
    assert fake_refund == [("pay_paid_second", 2000)]


def test_amount_mismatch_is_refunded_and_recorded(fake_refund):
    product_id = make_product(price="55.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    client = TestClient(app)
    assert webhook(client, captured_event(rp_id, "pay_short_refund", 10000)).status_code == 200

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "pending_payment"
        assert db.get(Product, product_id).stock_quantity == 5
        record = db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_short_refund").one()
        assert record.note == "amount_mismatch"
        assert record.amount_paise == 10000
    assert fake_refund == [("pay_short_refund", 10000)]


def test_capture_for_refund_required_is_recorded_without_refund(fake_refund):
    product_id = make_product(price="10.00", stock=1)
    first, first_csrf = register("first@example.com")
    second, second_csrf = register("second@example.com")
    assert add_to_cart(first, first_csrf, product_id, 1).status_code == 200
    first_checkout = do_checkout(first, first_csrf)
    first_order_id = first_checkout.json()["order"]["id"]
    first_rp_id = first_checkout.json()["payment"]["razorpay_order_id"]

    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    with TestSessionLocal() as db:
        order = db.get(Order, first_order_id)
        order.reserved_until = past
        for reservation in db.query(Reservation).filter_by(order_id=first_order_id).all():
            reservation.expires_at = past
        db.commit()
    assert add_to_cart(second, second_csrf, product_id, 1).status_code == 200
    assert do_checkout(second, second_csrf).status_code == 201

    client = TestClient(app)
    assert webhook(client, captured_event(first_rp_id, "pay_first_expired", 1000)).status_code == 200
    with TestSessionLocal() as db:
        assert db.get(Order, first_order_id).status == "refund_required"
        assert db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_first_expired").one().note == "captured"

    assert webhook(client, captured_event(first_rp_id, "pay_refund_state", 1000)).status_code == 200
    with TestSessionLocal() as db:
        assert db.get(Order, first_order_id).status == "refund_required"
        assert db.get(Product, product_id).stock_quantity == 1
        record = db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_refund_state").one()
        assert record.note == "ignored_in_refund_required"
        assert record.amount_paise == 1000
    assert fake_refund == []


def test_refund_failure_records_auto_refund_failed_and_leaves_order_unchanged(fake_refund, monkeypatch):
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    client = TestClient(app)
    failed = {"event": "payment.failed", "payload": {"payment": {"entity": {"order_id": rp_id}}}}
    assert webhook(client, failed).status_code == 200

    def reject_refund(payment_id, amount_paise):
        fake_refund.append((payment_id, amount_paise))
        return False

    monkeypatch.setattr(services, "refund_payment", reject_refund)
    assert webhook(client, captured_event(rp_id, "pay_refund_rejected", 1000)).status_code == 200

    with TestSessionLocal() as db:
        order = db.get(Order, order_id)
        assert order.status == "payment_failed"
        assert order.paid_at is None
        assert db.get(Product, product_id).stock_quantity == 5
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 0
        record = db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_refund_rejected").one()
        assert record.note == "auto_refund_failed"
        assert record.amount_paise == 1000
    assert fake_refund == [("pay_refund_rejected", 1000)]


def test_same_payment_captured_twice_is_refunded_only_once(fake_refund):
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    client = TestClient(app)
    assert webhook(client, captured_event(rp_id, "pay_original_paid", 1000)).status_code == 200
    late_event = captured_event(rp_id, "pay_refund_once", 1000)
    assert webhook(client, late_event).status_code == 200
    assert webhook(client, late_event).status_code == 200

    with TestSessionLocal() as db:
        assert db.get(Order, order_id).status == "paid"
        assert db.get(Product, product_id).stock_quantity == 4
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 1
        assert db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_refund_once").count() == 1
        record = db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_refund_once").one()
        assert record.note == "auto_refunded"
    assert fake_refund == [("pay_refund_once", 1000)]


def test_pending_payment_expired_hold_with_free_stock_becomes_paid(fake_refund):
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    assert add_to_cart(student, csrf, product_id, 2).status_code == 200
    checkout = do_checkout(student, csrf)
    order_id = checkout.json()["order"]["id"]
    rp_id = checkout.json()["payment"]["razorpay_order_id"]
    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    with TestSessionLocal() as db:
        order = db.get(Order, order_id)
        order.reserved_until = past
        for reservation in db.query(Reservation).filter_by(order_id=order_id).all():
            reservation.expires_at = past
        db.commit()

    assert webhook(TestClient(app), captured_event(rp_id, "pay_expired_free_hook", 2000)).status_code == 200

    with TestSessionLocal() as db:
        order = db.get(Order, order_id)
        assert order.status == "paid"
        assert order.paid_at is not None
        assert db.get(Product, product_id).stock_quantity == 3
        assert db.query(CartItem).filter_by(user_id=order.user_id, product_id=product_id).count() == 0
        assert db.query(InventoryTransaction).filter_by(order_id=order_id).count() == 1
        assert db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_expired_free_hook").one().note == "captured"
        reservations = db.query(Reservation).filter_by(order_id=order_id).all()
        assert all(r.released_at is not None for r in reservations)
    assert fake_refund == []


def test_pending_payment_expired_hold_without_free_stock_goes_refund_required_no_refund(fake_refund):
    product_id = make_product(price="10.00", stock=1)
    first, first_csrf = register("first@example.com")
    second, second_csrf = register("second@example.com")
    assert add_to_cart(first, first_csrf, product_id, 1).status_code == 200
    first_checkout = do_checkout(first, first_csrf)
    first_order_id = first_checkout.json()["order"]["id"]
    first_rp_id = first_checkout.json()["payment"]["razorpay_order_id"]
    past = datetime.now(timezone.utc) - timedelta(minutes=1)
    with TestSessionLocal() as db:
        order = db.get(Order, first_order_id)
        order.reserved_until = past
        for reservation in db.query(Reservation).filter_by(order_id=first_order_id).all():
            reservation.expires_at = past
        db.commit()
    assert add_to_cart(second, second_csrf, product_id, 1).status_code == 200
    second_checkout = do_checkout(second, second_csrf)
    second_order_id = second_checkout.json()["order"]["id"]

    assert webhook(TestClient(app), captured_event(first_rp_id, "pay_expired_taken_hook", 1000)).status_code == 200

    with TestSessionLocal() as db:
        assert db.get(Order, first_order_id).status == "refund_required"
        assert db.get(Order, second_order_id).status == "pending_payment"
        assert db.get(Product, product_id).stock_quantity == 1
        assert db.query(InventoryTransaction).filter_by(order_id=first_order_id).count() == 0
        assert db.query(PaymentRecord).filter_by(razorpay_payment_id="pay_expired_taken_hook").one().note == "captured"
        reservations = db.query(Reservation).filter_by(order_id=first_order_id).all()
        assert all(r.released_at is not None for r in reservations)
        second_reservations = db.query(Reservation).filter_by(order_id=second_order_id).all()
        assert second_reservations
        assert all(r.released_at is None for r in second_reservations)
    assert fake_refund == []


def test_delete_print_job_linked_to_pending_order_returns_409():
    product_id = make_product(price="10.00", stock=5)
    student, csrf = register()
    user_id = user_id_for()
    assert add_to_cart(student, csrf, product_id, 1).status_code == 200
    checkout = do_checkout(student, csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]

    job_id = create_print_job(user_id, charge="16.00", order_id=order_id)

    response = student.delete(
        f"/api/print-jobs/{job_id}",
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"
    assert response.json()["error"]["message"] == "This print job is part of an active order."
    with TestSessionLocal() as db:
        job = db.get(PrintJob, job_id)
        assert job is not None
        assert job.order_id == order_id


def test_orders_current_and_other_students_order_returns_404():
    product_id = make_product(price="10.00", stock=5)
    first, first_csrf = register("first@example.com")
    second, _ = register("second@example.com")
    assert add_to_cart(first, first_csrf, product_id, 1).status_code == 200
    checkout = do_checkout(first, first_csrf)
    assert checkout.status_code == 201
    order_id = checkout.json()["order"]["id"]

    current = first.get("/api/orders/current")
    assert current.status_code == 200
    body = current.json()
    assert body["id"] == order_id
    assert body["status"] == "pending_payment"
    assert body["reserved_until"] is not None

    other = second.get(f"/api/orders/{order_id}")
    assert other.status_code == 404
    assert other.json()["error"]["code"] == "NOT_FOUND"
