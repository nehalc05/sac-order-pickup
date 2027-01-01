import os
from datetime import datetime, timezone
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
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
from app.models import Category, Product, User  # noqa: E402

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


@pytest.fixture
def client():
    return TestClient(app)


def add_category(db, name="Notebooks"):
    category = Category(name=name)
    db.add(category)
    db.flush()
    return category


def add_product(
    db,
    name,
    category,
    price="55.00",
    stock=24,
    active=True,
    description="Test product.",
):
    product = Product(
        name=name,
        description=description,
        category_id=category.id,
        price=Decimal(price),
        stock_quantity=stock,
        is_active=active,
    )
    db.add(product)
    db.flush()
    return product


def register_user(email="asha@example.com"):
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


def test_get_cart_without_session_returns_401():
    response = TestClient(app).get("/api/cart")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_AUTHENTICATED"


def test_empty_cart_returns_empty_shape():
    student, _ = register_user()
    response = student.get("/api/cart")
    assert response.status_code == 200
    assert response.json() == {"items": [], "item_count": 0, "total": "0.00"}


def test_add_product_returns_line_total_and_total():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category, price="55.00", stock=24)
        db.commit()
        product_id = product.id

    student, csrf = register_user()
    response = student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 2},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["item_count"] == 2
    assert body["total"] == "110.00"
    assert len(body["items"]) == 1
    line = body["items"][0]
    assert line["product_id"] == product_id
    assert line["unit_price"] == "55.00"
    assert line["quantity"] == 2
    assert line["line_total"] == "110.00"
    assert line["is_available"] is True


def test_adding_same_product_twice_increases_quantity_without_duplicate_line():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category, price="55.00", stock=24)
        db.commit()
        product_id = product.id

    student, csrf = register_user()
    student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 1},
        headers={"X-CSRF-Token": csrf},
    )
    response = student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 2},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["items"]) == 1
    assert body["items"][0]["quantity"] == 3
    assert body["item_count"] == 3
    assert body["total"] == "165.00"


def test_adding_more_than_stock_returns_409_and_leaves_cart_unchanged():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category, price="10.00", stock=3)
        db.commit()
        product_id = product.id

    student, csrf = register_user()
    first = student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 2},
        headers={"X-CSRF-Token": csrf},
    )
    assert first.status_code == 200

    response = student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 2},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"
    assert response.json()["error"]["message"] == "Only 3 in stock."

    cart = student.get("/api/cart").json()
    assert cart["items"][0]["quantity"] == 2
    assert cart["total"] == "20.00"


def test_adding_inactive_product_returns_404():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "Old Notebook", category, active=False)
        db.commit()
        product_id = product.id

    student, csrf = register_user()
    response = student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 1},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
    assert student.get("/api/cart").json()["items"] == []


def test_adding_nonexistent_product_returns_404():
    student, csrf = register_user()
    response = student.post(
        "/api/cart/items",
        json={"product_id": 999999, "quantity": 1},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_add_without_csrf_header_returns_403_and_nothing_added():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category)
        db.commit()
        product_id = product.id

    student, _ = register_user()
    response = student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 1},
    )
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    assert student.get("/api/cart").json()["items"] == []


def test_patch_quantity_zero_removes_item():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category)
        db.commit()
        product_id = product.id

    student, csrf = register_user()
    student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 2},
        headers={"X-CSRF-Token": csrf},
    )
    response = student.patch(
        f"/api/cart/items/{product_id}",
        json={"quantity": 0},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 200
    assert response.json() == {"items": [], "item_count": 0, "total": "0.00"}


def test_patch_above_stock_returns_409_and_keeps_old_quantity():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category, price="10.00", stock=3)
        db.commit()
        product_id = product.id

    student, csrf = register_user()
    student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 2},
        headers={"X-CSRF-Token": csrf},
    )
    response = student.patch(
        f"/api/cart/items/{product_id}",
        json={"quantity": 4},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "CONFLICT"

    cart = student.get("/api/cart").json()
    assert cart["items"][0]["quantity"] == 2
    assert cart["total"] == "20.00"


def test_delete_removes_item_and_deleting_absent_returns_404():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category)
        db.commit()
        product_id = product.id

    student, csrf = register_user()
    student.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 1},
        headers={"X-CSRF-Token": csrf},
    )
    response = student.delete(
        f"/api/cart/items/{product_id}",
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 200
    assert response.json() == {"items": [], "item_count": 0, "total": "0.00"}

    missing = student.delete(
        f"/api/cart/items/{product_id}",
        headers={"X-CSRF-Token": csrf},
    )
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "NOT_FOUND"


def test_total_is_sum_of_line_totals_for_two_products():
    with TestSessionLocal() as db:
        category = add_category(db)
        pen = add_product(db, "Gel Pen", category, price="15.00", stock=50)
        paper = add_product(db, "A4 Paper Ream", category, price="320.00", stock=10)
        db.commit()
        pen_id = pen.id
        paper_id = paper.id

    student, csrf = register_user()
    student.post(
        "/api/cart/items",
        json={"product_id": pen_id, "quantity": 2},
        headers={"X-CSRF-Token": csrf},
    )
    response = student.post(
        "/api/cart/items",
        json={"product_id": paper_id, "quantity": 1},
        headers={"X-CSRF-Token": csrf},
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["items"]) == 2
    assert body["item_count"] == 3
    line_sum = sum(Decimal(item["line_total"]) for item in body["items"])
    assert body["total"] == "350.00"
    assert Decimal(body["total"]) == line_sum


def test_second_students_cart_is_separate():
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "A4 Notebook", category)
        db.commit()
        product_id = product.id

    first, first_csrf = register_user("first@example.com")
    second, second_csrf = register_user("second@example.com")

    added = first.post(
        "/api/cart/items",
        json={"product_id": product_id, "quantity": 2},
        headers={"X-CSRF-Token": first_csrf},
    )
    assert added.status_code == 200

    second_cart = second.get("/api/cart")
    assert second_cart.status_code == 200
    assert second_cart.json() == {"items": [], "item_count": 0, "total": "0.00"}

    first_cart = first.get("/api/cart")
    assert first_cart.status_code == 200
    assert first_cart.json()["item_count"] == 2
    assert Decimal(first_cart.json()["total"]) == Decimal("110.00")

    forbidden_change = second.delete(
        f"/api/cart/items/{product_id}",
        headers={"X-CSRF-Token": second_csrf},
    )
    assert forbidden_change.status_code == 404
    assert first.get("/api/cart").json()["item_count"] == 2
