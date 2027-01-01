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
from app import inventory, models, otp, services  # noqa: E402
from app.auth import create_session, hash_password  # noqa: E402
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402
from app.models import (  # noqa: E402
    CartItem,
    Category,
    CounterSale,
    CounterSaleItem,
    InventoryTransaction,
    Order,
    OrderItem,
    PaymentRecord,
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
        db.refresh(product)
        return product.id


def _create_operator(email, password="OperatorPass123", must_change_password=False):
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


def make_operator(email="inventory-op@example.com"):
    return _create_operator(email)


def make_operator_needing_change(email="inventory-forced@example.com"):
    return _create_operator(email, must_change_password=True)


def operator_id_for(email):
    with TestSessionLocal() as db:
        return db.query(User).filter(User.email == email.lower()).one().id


def make_student_client(email="student@mail.jiit.ac.in"):
    with TestSessionLocal() as db:
        user = User(
            full_name="Student",
            email=email.lower(),
            password_hash=None,
            role="student",
            must_change_password=False,
            is_disabled=False,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        raw_token, csrf_token = create_session(db, user.id, datetime.now(timezone.utc))
    client = TestClient(app)
    client.cookies.set("sac_session", raw_token)
    return client, csrf_token


def make_student_with_reservation(product_id, qty):
    with TestSessionLocal() as db:
        user = User(
            full_name="Reserved Student",
            email="reserved-student@mail.jiit.ac.in",
            password_hash=None,
            role="student",
            must_change_password=False,
            is_disabled=False,
        )
        db.add(user)
        db.flush()
        db.add(CartItem(user_id=user.id, product_id=product_id, quantity=qty))
        db.commit()
        services.build_checkout(db, user.id, datetime.now(timezone.utc))
        db.commit()


def post_sale(client, csrf, items, payment_method="cash", include_csrf=True):
    headers = {"X-CSRF-Token": csrf} if include_csrf else {}
    return client.post(
        "/api/operator/counter-sales",
        json={"payment_method": payment_method, "items": items},
        headers=headers,
    )


def post_adjustment(client, csrf, product_id, change, reason="manual_adjustment", note=None, include_csrf=True):
    headers = {"X-CSRF-Token": csrf} if include_csrf else {}
    payload = {"product_id": product_id, "change": change, "reason": reason}
    if note is not None:
        payload["note"] = note
    return client.post(
        "/api/operator/inventory/adjustments",
        json=payload,
        headers=headers,
    )


def test_cash_counter_sale_returns_201_with_sum_of_line_totals():
    first = make_product("Notebook", price="55.00", stock=10)
    second = make_product("Pen", price="20.00", stock=10)
    operator, csrf = make_operator()

    response = post_sale(
        operator,
        csrf,
        [
            {"product_id": first, "quantity": 2},
            {"product_id": second, "quantity": 1},
        ],
    )

    assert response.status_code == 201
    body = response.json()
    assert body["payment_method"] == "cash"
    assert body["total"] == "130.00"
    assert sum(Decimal(item["line_total"]) for item in body["items"]) == Decimal(body["total"])


def test_upi_counter_sale_records_method_without_verified_payment_flag():
    product = make_product(stock=10)
    operator, csrf = make_operator()

    response = post_sale(
        operator,
        csrf,
        [{"product_id": product, "quantity": 1}],
        payment_method="upi",
    )

    assert response.status_code == 201
    assert response.json()["payment_method"] == "upi"
    assert "verified" not in response.json()
    with TestSessionLocal() as db:
        assert db.query(PaymentRecord).count() == 0


def test_counter_sale_deducts_stock_and_writes_one_transaction_per_line():
    first = make_product("Notebook", price="55.00", stock=10)
    second = make_product("Pen", price="20.00", stock=8)
    operator, csrf = make_operator()
    operator_id = operator_id_for("inventory-op@example.com")

    response = post_sale(
        operator,
        csrf,
        [
            {"product_id": first, "quantity": 2},
            {"product_id": second, "quantity": 3},
        ],
    )

    assert response.status_code == 201
    sale_id = response.json()["id"]
    with TestSessionLocal() as db:
        assert db.get(Product, first).stock_quantity == 8
        assert db.get(Product, second).stock_quantity == 5
        rows = (
            db.query(InventoryTransaction)
            .filter(InventoryTransaction.counter_sale_id == sale_id)
            .order_by(InventoryTransaction.product_id)
            .all()
        )
        assert len(rows) == 2
        assert [(r.product_id, r.change, r.reason, r.operator_id, r.counter_sale_id) for r in rows] == [
            (first, -2, "counter_sale", operator_id, sale_id),
            (second, -3, "counter_sale", operator_id, sale_id),
        ]


def test_counter_sale_insufficient_stock_returns_409_and_changes_nothing():
    product = make_product(stock=2)
    operator, csrf = make_operator()

    response = post_sale(operator, csrf, [{"product_id": product, "quantity": 3}])

    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "CONFLICT"
    assert error["details"][0]["product_id"] == product
    assert error["details"][0]["requested"] == 3
    assert error["details"][0]["available"] == 2
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 2
        assert db.query(CounterSale).count() == 0
        assert db.query(CounterSaleItem).count() == 0
        assert db.query(InventoryTransaction).count() == 0


def test_counter_sale_refused_for_quantity_held_by_active_reservations():
    product = make_product(stock=5)
    make_student_with_reservation(product, 3)
    operator, csrf = make_operator()

    response = post_sale(operator, csrf, [{"product_id": product, "quantity": 3}])

    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "CONFLICT"
    assert error["details"][0]["available"] == 2
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 5
        assert db.query(CounterSale).count() == 0


def test_counter_sale_inactive_product_returns_409():
    product = make_product(stock=10, active=False)
    operator, csrf = make_operator()

    response = post_sale(operator, csrf, [{"product_id": product, "quantity": 1}])

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"
    assert response.json()["error"]["details"][0]["product_id"] == product
    with TestSessionLocal() as db:
        assert db.query(CounterSale).count() == 0


def test_counter_sale_unknown_product_returns_409_with_unavailable_detail():
    operator, csrf = make_operator()

    response = post_sale(operator, csrf, [{"product_id": 999999, "quantity": 1}])

    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "CONFLICT"
    assert error["details"][0]["product_id"] == 999999
    assert error["details"][0]["available"] == 0


def test_counter_sale_empty_items_returns_422():
    operator, csrf = make_operator()

    response = post_sale(operator, csrf, [])

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_counter_sale_quantity_out_of_range_returns_422():
    product = make_product(stock=200)
    operator, csrf = make_operator()

    for quantity in (0, 100):
        response = post_sale(operator, csrf, [{"product_id": product, "quantity": quantity}])
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_counter_sale_unknown_payment_method_returns_422():
    product = make_product(stock=10)
    operator, csrf = make_operator()

    response = post_sale(
        operator,
        csrf,
        [{"product_id": product, "quantity": 1}],
        payment_method="card",
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 10
        assert db.query(CounterSale).count() == 0


def test_counter_sale_ignores_client_price_and_uses_product_price():
    product = make_product(price="55.00", stock=10)
    operator, csrf = make_operator()

    response = operator.post(
        "/api/operator/counter-sales",
        json={
            "payment_method": "cash",
            "items": [{"product_id": product, "quantity": 2, "price": "1.00"}],
        },
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 201
    body = response.json()
    assert body["total"] == "110.00"
    assert body["items"][0]["unit_price"] == "55.00"
    assert body["items"][0]["line_total"] == "110.00"


def test_counter_sale_uses_current_price_after_price_change():
    product = make_product(price="10.00", stock=10)
    operator, csrf = make_operator()

    first = post_sale(operator, csrf, [{"product_id": product, "quantity": 2}])
    assert first.status_code == 201
    assert first.json()["total"] == "20.00"
    with TestSessionLocal() as db:
        row = db.get(Product, product)
        row.price = Decimal("15.00")
        db.commit()

    second = post_sale(operator, csrf, [{"product_id": product, "quantity": 2}])

    assert second.status_code == 201
    assert second.json()["total"] == "30.00"


def test_counter_sale_without_csrf_returns_403_and_changes_nothing():
    product = make_product(stock=5)
    operator, csrf = make_operator()

    response = post_sale(
        operator,
        csrf,
        [{"product_id": product, "quantity": 1}],
        include_csrf=False,
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 5
        assert db.query(CounterSale).count() == 0


def test_student_calling_counter_sale_returns_403():
    product = make_product(stock=5)
    student, csrf = make_student_client()

    response = post_sale(student, csrf, [{"product_id": product, "quantity": 1}])

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 5
        assert db.query(CounterSale).count() == 0


def test_operator_needing_password_change_gets_403_and_nothing_changes():
    product = make_product(stock=5)
    operator, csrf = make_operator_needing_change()

    response = post_sale(operator, csrf, [{"product_id": product, "quantity": 1}])

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    assert response.json()["error"]["message"] == "Password change required."
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 5
        assert db.query(CounterSale).count() == 0


def test_counter_sale_list_defaults_to_today_newest_first():
    product = make_product(stock=100)
    operator, _ = make_operator()
    operator_id = operator_id_for("inventory-op@example.com")
    now = datetime.now(timezone.utc)
    day = inventory.today_in_shop_tz(now)
    day_start, _ = inventory.shop_day_bounds(day)
    with TestSessionLocal() as db:
        older = inventory.record_counter_sale(
            db, operator_id, "cash", [(product, 1)], day_start + timedelta(hours=11)
        )
        newer = inventory.record_counter_sale(
            db, operator_id, "cash", [(product, 1)], day_start + timedelta(hours=12)
        )
        yesterday = inventory.record_counter_sale(
            db, operator_id, "cash", [(product, 1)], day_start - timedelta(hours=1)
        )

    response = operator.get("/api/operator/counter-sales")

    assert response.status_code == 200
    ids = [item["id"] for item in response.json()["items"]]
    assert ids == [newer.id, older.id]
    assert yesterday.id not in ids


def test_counter_sale_list_filters_by_kolkata_day():
    product = make_product(stock=50)
    operator, _ = make_operator()
    operator_id = operator_id_for("inventory-op@example.com")
    first_local = datetime(2026, 12, 31, 23, 30, tzinfo=inventory.SHOP_TZ)
    second_local = datetime(2027, 1, 1, 0, 30, tzinfo=inventory.SHOP_TZ)
    with TestSessionLocal() as db:
        first = inventory.record_counter_sale(
            db, operator_id, "cash", [(product, 1)], first_local.astimezone(timezone.utc)
        )
        second = inventory.record_counter_sale(
            db, operator_id, "cash", [(product, 1)], second_local.astimezone(timezone.utc)
        )

    first_day = operator.get("/api/operator/counter-sales", params={"date": "2026-12-31"})
    second_day = operator.get("/api/operator/counter-sales", params={"date": "2027-01-01"})

    assert first_day.status_code == 200
    assert [item["id"] for item in first_day.json()["items"]] == [first.id]
    assert second_day.status_code == 200
    assert [item["id"] for item in second_day.json()["items"]] == [second.id]


def test_sales_report_includes_paid_online_orders_and_print_jobs():
    product = make_product()
    operator, _ = make_operator()
    paid_at = datetime(2027, 1, 1, 12, 0, tzinfo=timezone.utc)
    with TestSessionLocal() as db:
        student = User(
            full_name="Student",
            email="sales-student@mail.jiit.ac.in",
            password_hash=None,
            role="student",
            must_change_password=False,
            is_disabled=False,
        )
        db.add(student)
        db.flush()
        order = Order(
            user_id=student.id,
            status="paid",
            total=Decimal("59.00"),
            paid_at=paid_at,
            created_at=paid_at,
        )
        db.add(order)
        db.flush()
        db.add(OrderItem(
            order_id=order.id,
            product_id=product,
            name="A4 Notebook",
            unit_price=Decimal("55.00"),
            quantity=1,
            line_total=Decimal("55.00"),
        ))
        db.add(PrintJob(
            user_id=student.id,
            original_filename="notes.pdf",
            stored_name="sales-report-print-job",
            page_count=2,
            copies=1,
            colour=False,
            order_id=order.id,
            unit_rate=Decimal("2.00"),
            charge=Decimal("4.00"),
        ))
        db.commit()

    response = operator.get("/api/operator/counter-sales", params={"date": "2027-01-01"})

    assert response.status_code == 200
    report = response.json()
    assert report["items"] == []
    assert len(report["online_orders"]) == 1
    online_order = report["online_orders"][0]
    assert online_order["total"] == "59.00"
    assert online_order["payment_method"] == "razorpay"
    assert online_order["source"] == "online"
    assert [item["name"] for item in online_order["items"]] == [
        "A4 Notebook",
        "Print job: notes.pdf",
    ]


def test_counter_sale_list_malformed_date_returns_422():
    operator, _ = make_operator()

    response = operator.get("/api/operator/counter-sales", params={"date": "31-12-2026"})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_restock_adjustment_adds_stock_and_records_transaction():
    product = make_product(stock=5)
    operator, csrf = make_operator()
    operator_id = operator_id_for("inventory-op@example.com")

    response = post_adjustment(operator, csrf, product, 3, reason="restock")

    assert response.status_code == 201
    body = response.json()
    assert body["stock_quantity"] == 8
    assert body["transaction"]["reason"] == "restock"
    assert body["transaction"]["change"] == 3
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 8
        rows = db.query(InventoryTransaction).all()
        assert len(rows) == 1
        assert rows[0].reason == "restock"
        assert rows[0].operator_id == operator_id


def test_manual_adjustment_removes_stock_and_records_note():
    product = make_product(stock=10)
    operator, csrf = make_operator()
    operator_id = operator_id_for("inventory-op@example.com")

    response = post_adjustment(
        operator,
        csrf,
        product,
        -2,
        reason="manual_adjustment",
        note="damaged in storage",
    )

    assert response.status_code == 201
    body = response.json()
    assert body["stock_quantity"] == 8
    assert body["transaction"]["reason"] == "manual_adjustment"
    assert body["transaction"]["note"] == "damaged in storage"
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 8
        tx = db.query(InventoryTransaction).one()
        assert tx.note == "damaged in storage"
        assert tx.operator_id == operator_id


def test_adjustment_below_zero_returns_409_and_leaves_stock():
    product = make_product(stock=2)
    operator, csrf = make_operator()

    response = post_adjustment(operator, csrf, product, -3, reason="manual_adjustment")

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 2
        assert db.query(InventoryTransaction).count() == 0


def test_adjustment_zero_change_returns_422():
    product = make_product(stock=2)
    operator, csrf = make_operator()

    response = post_adjustment(operator, csrf, product, 0, reason="manual_adjustment")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 2
        assert db.query(InventoryTransaction).count() == 0


def test_adjustment_unknown_reason_returns_422():
    product = make_product(stock=2)
    operator, csrf = make_operator()

    response = post_adjustment(operator, csrf, product, 1, reason="correction")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    with TestSessionLocal() as db:
        assert db.query(InventoryTransaction).count() == 0


def test_adjustment_unknown_product_returns_404():
    operator, csrf = make_operator()

    response = post_adjustment(operator, csrf, 999999, 1, reason="restock")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_inventory_list_marks_low_stock_and_counts():
    low = make_product("Low Stock", stock=5)
    zero = make_product("Zero Stock", stock=0)
    high = make_product("High Stock", stock=6)
    inactive = make_product("Inactive Stock", stock=1, active=False)
    operator, _ = make_operator()

    response = operator.get("/api/operator/inventory")

    assert response.status_code == 200
    body = response.json()
    by_id = {item["product_id"]: item for item in body["items"]}
    assert set(by_id) == {low, zero, high}
    assert inactive not in by_id
    assert by_id[low]["low_stock"] is True
    assert by_id[zero]["low_stock"] is True
    assert by_id[high]["low_stock"] is False
    assert body["low_stock_count"] == 2


def test_inventory_transactions_returns_history_newest_first_with_reason_and_operator():
    product = make_product(stock=10)
    operator, _ = make_operator()
    operator_id = operator_id_for("inventory-op@example.com")
    t1 = datetime(2026, 12, 31, 10, 0, tzinfo=timezone.utc)
    t2 = t1 + timedelta(minutes=5)
    with TestSessionLocal() as db:
        inventory.record_adjustment(db, operator_id, product, 2, "restock", None, t1)
        sale = inventory.record_counter_sale(db, operator_id, "cash", [(product, 1)], t2)

    response = operator.get(
        "/api/operator/inventory/transactions",
        params={"product_id": product},
    )

    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 2
    assert items[0]["reason"] == "counter_sale"
    assert items[0]["change"] == -1
    assert items[0]["counter_sale_id"] == sale.id
    assert items[0]["operator_id"] == operator_id
    assert items[1]["reason"] == "restock"
    assert items[1]["change"] == 2
    assert items[1]["operator_id"] == operator_id


def test_inventory_transactions_unknown_product_returns_404():
    operator, _ = make_operator()

    response = operator.get(
        "/api/operator/inventory/transactions",
        params={"product_id": 999999},
    )

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_every_sale_and_adjustment_transaction_records_operator_id():
    first = make_product("Notebook", stock=10)
    second = make_product("Pen", stock=10)
    operator, csrf = make_operator()
    operator_id = operator_id_for("inventory-op@example.com")

    sale_response = post_sale(
        operator,
        csrf,
        [
            {"product_id": first, "quantity": 1},
            {"product_id": second, "quantity": 1},
        ],
    )
    adjustment_response = post_adjustment(operator, csrf, first, 2, reason="restock")

    assert sale_response.status_code == 201
    assert adjustment_response.status_code == 201
    with TestSessionLocal() as db:
        rows = db.query(InventoryTransaction).all()
        assert len(rows) == 3
        assert all(row.operator_id == operator_id for row in rows)
