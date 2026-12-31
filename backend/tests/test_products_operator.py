import os
from datetime import datetime, timezone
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
from app import models, otp, services  # noqa: E402
from app.auth import create_session, hash_password  # noqa: E402
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402
from app.models import (  # noqa: E402
    CartItem,
    Category,
    OrderItem,
    Product,
    ProductChange,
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


def make_category(name="Notebooks"):
    with TestSessionLocal() as db:
        category = Category(name=name)
        db.add(category)
        db.commit()
        db.refresh(category)
        return category.id


def make_product(category_id, name="A4 Notebook", price="55.00", stock=10, active=True):
    with TestSessionLocal() as db:
        product = Product(
            name=name,
            description="Test product.",
            category_id=category_id,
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


def make_operator(email="products-op@example.com"):
    return _create_operator(email)


def make_operator_needing_change(email="products-forced@example.com"):
    return _create_operator(email, must_change_password=True)


def operator_id_for(email):
    with TestSessionLocal() as db:
        return db.query(User).filter(User.email == email.lower()).one().id


def make_student_client(email="products-student@mail.jiit.ac.in"):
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


def product_payload(category_id, **overrides):
    payload = {
        "name": "A4 Notebook",
        "description": "200-page ruled notebook.",
        "category_id": category_id,
        "price": "55.00",
        "is_active": True,
    }
    payload.update(overrides)
    return payload


def create_product_via_api(client, csrf, category_id, include_csrf=True, **overrides):
    headers = {"X-CSRF-Token": csrf} if include_csrf else {}
    return client.post(
        "/api/operator/products",
        json=product_payload(category_id, **overrides),
        headers=headers,
    )


def patch_product(client, csrf, product_id, payload, include_csrf=True):
    headers = {"X-CSRF-Token": csrf} if include_csrf else {}
    return client.patch(
        f"/api/operator/products/{product_id}",
        json=payload,
        headers=headers,
    )


def make_checkout_order(product_id, qty=1):
    with TestSessionLocal() as db:
        user = User(
            full_name="Order Student",
            email="order-student@mail.jiit.ac.in",
            password_hash=None,
            role="student",
            must_change_password=False,
            is_disabled=False,
        )
        db.add(user)
        db.flush()
        db.add(CartItem(user_id=user.id, product_id=product_id, quantity=qty))
        db.commit()
        order = services.build_checkout(db, user.id, datetime.now(timezone.utc))
        db.commit()
        db.refresh(order)
        return order.id


def test_operator_product_list_includes_active_and_inactive():
    category_id = make_category()
    active = make_product(category_id, name="Active Product", active=True)
    inactive = make_product(category_id, name="Inactive Product", active=False)
    operator, _ = make_operator()

    response = operator.get("/api/operator/products")

    assert response.status_code == 200
    ids = {item["id"] for item in response.json()["items"]}
    assert ids == {active, inactive}
    assert response.json()["total"] == 2


def test_operator_product_list_active_false_returns_only_inactive():
    category_id = make_category()
    active = make_product(category_id, name="Active Product", active=True)
    inactive = make_product(category_id, name="Inactive Product", active=False)
    operator, _ = make_operator()

    response = operator.get("/api/operator/products", params={"active": "false"})

    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [inactive]
    assert active not in [item["id"] for item in response.json()["items"]]


def test_operator_product_list_category_filter():
    first_category = make_category("Notebooks")
    second_category = make_category("Pens")
    first = make_product(first_category, name="Notebook")
    second = make_product(second_category, name="Pen")
    operator, _ = make_operator()

    response = operator.get("/api/operator/products", params={"category_id": first_category})

    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [first]
    assert second not in [item["id"] for item in response.json()["items"]]


def test_operator_product_list_search_is_case_insensitive():
    category_id = make_category()
    notebook = make_product(category_id, name="Alpha Notebook")
    make_product(category_id, name="Beta Pen")
    operator, _ = make_operator()

    response = operator.get("/api/operator/products", params={"search": "alpha"})

    assert response.status_code == 200
    assert [item["id"] for item in response.json()["items"]] == [notebook]


def test_operator_product_list_pagination():
    category_id = make_category()
    make_product(category_id, name="Alpha")
    make_product(category_id, name="Beta")
    make_product(category_id, name="Gamma")
    operator, _ = make_operator()

    first_page = operator.get(
        "/api/operator/products",
        params={"page_size": 1, "page": 1},
    )
    second_page = operator.get(
        "/api/operator/products",
        params={"page_size": 1, "page": 2},
    )

    assert first_page.status_code == 200
    assert first_page.json()["total"] == 3
    assert len(first_page.json()["items"]) == 1
    assert second_page.status_code == 200
    assert len(second_page.json()["items"]) == 1
    assert first_page.json()["items"][0]["id"] != second_page.json()["items"][0]["id"]


def test_operator_product_list_page_size_101_returns_422():
    operator, _ = make_operator()

    response = operator.get("/api/operator/products", params={"page_size": 101})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_operator_product_list_includes_stock_and_low_stock():
    category_id = make_category()
    low = make_product(category_id, name="Low", stock=5)
    high = make_product(category_id, name="High", stock=6)
    operator, _ = make_operator()

    response = operator.get("/api/operator/products")

    assert response.status_code == 200
    by_id = {item["id"]: item for item in response.json()["items"]}
    assert by_id[low]["stock_quantity"] == 5
    assert by_id[low]["low_stock"] is True
    assert by_id[high]["stock_quantity"] == 6
    assert by_id[high]["low_stock"] is False


def test_student_calling_operator_product_list_returns_403():
    student, _ = make_student_client()

    response = student.get("/api/operator/products")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"


def test_operator_needing_password_change_calling_product_list_returns_403():
    operator, _ = make_operator_needing_change()

    response = operator.get("/api/operator/products")

    assert response.status_code == 403
    assert response.json()["error"]["message"] == "Password change required."


def test_create_product_returns_201_stock_zero_and_edit_change():
    category_id = make_category()
    operator, csrf = make_operator()
    operator_id = operator_id_for("products-op@example.com")

    response = create_product_via_api(operator, csrf, category_id)

    assert response.status_code == 201
    body = response.json()
    assert body["stock_quantity"] == 0
    assert body["price"] == "55.00"
    with TestSessionLocal() as db:
        product = db.get(Product, body["id"])
        assert product is not None
        assert product.stock_quantity == 0
        changes = db.query(ProductChange).filter(ProductChange.product_id == product.id).all()
        assert len(changes) == 1
        assert changes[0].kind == "edit"
        assert changes[0].old_value == ""
        assert changes[0].new_value == "A4 Notebook"
        assert changes[0].operator_id == operator_id


def test_create_product_normalizes_price_to_two_decimals():
    category_id = make_category()
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, category_id, price="55")

    assert response.status_code == 201
    assert response.json()["price"] == "55.00"
    with TestSessionLocal() as db:
        assert db.get(Product, response.json()["id"]).price == Decimal("55.00")


def test_create_product_price_zero_returns_422_naming_price():
    category_id = make_category()
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, category_id, price="0")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert any(detail["field"] == "price" for detail in response.json()["error"]["details"])
    with TestSessionLocal() as db:
        assert db.query(Product).count() == 0


def test_create_product_price_too_large_returns_422_naming_price():
    category_id = make_category()
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, category_id, price="100000")

    assert response.status_code == 422
    assert any(detail["field"] == "price" for detail in response.json()["error"]["details"])
    with TestSessionLocal() as db:
        assert db.query(Product).count() == 0


def test_create_product_price_rounds_to_two_decimals():
    category_id = make_category()
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, category_id, price="55.555")

    assert response.status_code == 201
    assert response.json()["price"] == "55.56"
    with TestSessionLocal() as db:
        assert db.get(Product, response.json()["id"]).price == Decimal("55.56")


def test_create_product_missing_name_returns_422():
    category_id = make_category()
    operator, csrf = make_operator()
    payload = product_payload(category_id)
    payload.pop("name")

    response = operator.post(
        "/api/operator/products",
        json=payload,
        headers={"X-CSRF-Token": csrf},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_create_product_one_character_name_returns_422():
    category_id = make_category()
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, category_id, name="A")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_create_product_unknown_category_returns_404():
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, 999999)

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_create_product_without_csrf_returns_403_and_creates_nothing():
    category_id = make_category()
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, category_id, include_csrf=False)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.query(Product).count() == 0
        assert db.query(ProductChange).count() == 0


def test_student_calling_create_product_returns_403():
    category_id = make_category()
    student, csrf = make_student_client()

    response = create_product_via_api(student, csrf, category_id)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.query(Product).count() == 0


def test_create_product_ignores_stock_quantity_and_starts_at_zero():
    category_id = make_category()
    operator, csrf = make_operator()

    response = create_product_via_api(operator, csrf, category_id, stock_quantity=99)

    assert response.status_code == 201
    assert response.json()["stock_quantity"] == 0
    with TestSessionLocal() as db:
        assert db.get(Product, response.json()["id"]).stock_quantity == 0


def test_update_product_price_records_one_price_change():
    category_id = make_category()
    product = make_product(category_id, price="55.00")
    operator, csrf = make_operator()
    operator_id = operator_id_for("products-op@example.com")

    response = patch_product(operator, csrf, product, {"price": "60.00"})

    assert response.status_code == 200
    assert response.json()["price"] == "60.00"
    with TestSessionLocal() as db:
        assert db.get(Product, product).price == Decimal("60.00")
        changes = db.query(ProductChange).filter(ProductChange.product_id == product).all()
        assert len(changes) == 1
        assert changes[0].kind == "price"
        assert changes[0].old_value == "55.00"
        assert changes[0].new_value == "60.00"
        assert changes[0].operator_id == operator_id


def test_update_product_deactivate_records_visibility_and_hides_from_customer_list():
    category_id = make_category()
    product = make_product(category_id, name="Visible Product", active=True)
    operator, csrf = make_operator()
    before = TestClient(app).get("/api/products")
    assert product in [item["id"] for item in before.json()["items"]]

    response = patch_product(operator, csrf, product, {"is_active": False})

    assert response.status_code == 200
    assert response.json()["is_active"] is False
    with TestSessionLocal() as db:
        changes = db.query(ProductChange).filter(ProductChange.product_id == product).all()
        assert len(changes) == 1
        assert changes[0].kind == "visibility"
        assert changes[0].old_value == "active"
        assert changes[0].new_value == "inactive"
    after = TestClient(app).get("/api/products")
    assert product not in [item["id"] for item in after.json()["items"]]


def test_update_product_name_records_one_edit_change():
    category_id = make_category()
    product = make_product(category_id, name="Old Notebook")
    operator, csrf = make_operator()

    response = patch_product(operator, csrf, product, {"name": "New Notebook"})

    assert response.status_code == 200
    assert response.json()["name"] == "New Notebook"
    with TestSessionLocal() as db:
        changes = db.query(ProductChange).filter(ProductChange.product_id == product).all()
        assert len(changes) == 1
        assert changes[0].kind == "edit"
        assert changes[0].old_value == "Old Notebook"
        assert changes[0].new_value == "New Notebook"


def test_update_product_same_price_writes_no_change():
    category_id = make_category()
    product = make_product(category_id, price="55.00")
    operator, csrf = make_operator()

    response = patch_product(operator, csrf, product, {"price": "55.00"})

    assert response.status_code == 200
    assert response.json()["price"] == "55.00"
    with TestSessionLocal() as db:
        assert db.query(ProductChange).filter(ProductChange.product_id == product).count() == 0


def test_update_product_stock_quantity_returns_422_naming_field():
    category_id = make_category()
    product = make_product(category_id, stock=7)
    operator, csrf = make_operator()

    response = patch_product(operator, csrf, product, {"stock_quantity": 99})

    assert response.status_code == 422
    assert any(
        detail["field"] == "stock_quantity"
        for detail in response.json()["error"]["details"]
    )
    with TestSessionLocal() as db:
        assert db.get(Product, product).stock_quantity == 7
        assert db.query(ProductChange).filter(ProductChange.product_id == product).count() == 0


def test_update_product_combined_price_and_name_writes_two_changes():
    category_id = make_category()
    product = make_product(category_id, name="Old Notebook", price="55.00")
    operator, csrf = make_operator()

    response = patch_product(
        operator,
        csrf,
        product,
        {"price": "60.00", "name": "New Notebook"},
    )

    assert response.status_code == 200
    with TestSessionLocal() as db:
        changes = (
            db.query(ProductChange)
            .filter(ProductChange.product_id == product)
            .order_by(ProductChange.id)
            .all()
        )
        assert len(changes) == 2
        assert {change.kind for change in changes} == {"price", "edit"}


def test_update_unknown_product_returns_404():
    operator, csrf = make_operator()

    response = patch_product(operator, csrf, 999999, {"name": "Valid Name"})

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_update_product_without_csrf_returns_403_and_changes_nothing():
    category_id = make_category()
    product = make_product(category_id, price="55.00")
    operator, csrf = make_operator()

    response = patch_product(
        operator,
        csrf,
        product,
        {"price": "60.00"},
        include_csrf=False,
    )

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    with TestSessionLocal() as db:
        assert db.get(Product, product).price == Decimal("55.00")
        assert db.query(ProductChange).filter(ProductChange.product_id == product).count() == 0


def test_price_change_does_not_change_earlier_order_item_price():
    category_id = make_category()
    product = make_product(category_id, price="55.00", stock=10)
    order_id = make_checkout_order(product)
    operator, csrf = make_operator()
    with TestSessionLocal() as db:
        item = db.query(OrderItem).filter(OrderItem.order_id == order_id).one()
        assert item.unit_price == Decimal("55.00")

    response = patch_product(operator, csrf, product, {"price": "60.00"})

    assert response.status_code == 200
    with TestSessionLocal() as db:
        item = db.query(OrderItem).filter(OrderItem.order_id == order_id).one()
        assert item.unit_price == Decimal("55.00")
        assert db.get(Product, product).price == Decimal("60.00")


def test_product_history_lists_changes_newest_first_with_operator():
    category_id = make_category()
    product = make_product(category_id, name="Old Notebook", price="55.00")
    operator, csrf = make_operator()
    assert patch_product(operator, csrf, product, {"price": "60.00"}).status_code == 200
    assert patch_product(operator, csrf, product, {"name": "New Notebook"}).status_code == 200

    response = operator.get(f"/api/operator/products/{product}/history")

    assert response.status_code == 200
    items = response.json()["items"]
    assert [item["kind"] for item in items] == ["edit", "price"]
    assert items[0]["old_value"] == "Old Notebook"
    assert items[0]["new_value"] == "New Notebook"
    assert items[1]["old_value"] == "55.00"
    assert items[1]["new_value"] == "60.00"
    assert all(item["operator"] == "products-op@example.com" for item in items)


def test_product_history_unknown_product_returns_404():
    operator, _ = make_operator()

    response = operator.get("/api/operator/products/999999/history")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
