import os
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
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402
from app import models  # noqa: E402,F401
from app.models import Category, Product  # noqa: E402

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
    price="10.00",
    stock=1,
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


def test_list_returns_only_active_products(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        active = add_product(db, "A4 Notebook", category, active=True)
        inactive = add_product(db, "Old Notebook", category, active=False)
        db.commit()
        active_id = active.id
        inactive_id = inactive.id

    response = client.get("/api/products")
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == [active_id]
    assert all(item["id"] != inactive_id for item in body["items"])


def test_search_is_case_insensitive_and_filters_names(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        add_product(db, "A4 Notebook", category)
        add_product(db, "Notebook Cover", category)
        add_product(db, "Gel Pen", category)
        db.commit()

    response = client.get("/api/products", params={"search": "NOTE"})
    assert response.status_code == 200
    names = {item["name"] for item in response.json()["items"]}
    assert names == {"A4 Notebook", "Notebook Cover"}


def test_category_id_filters_products(client):
    with TestSessionLocal() as db:
        notebooks = add_category(db, "Notebooks")
        pens = add_category(db, "Pens and Writing")
        add_product(db, "A4 Notebook", notebooks)
        pen = add_product(db, "Gel Pen", pens)
        db.commit()
        pens_id = pens.id
        pen_id = pen.id

    response = client.get("/api/products", params={"category_id": pens_id})
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == [pen_id]


def test_in_stock_true_excludes_zero_stock_products(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        add_product(db, "In Stock Item", category, stock=5)
        add_product(db, "Out Of Stock Item", category, stock=0)
        db.commit()

    response = client.get("/api/products", params={"in_stock": "true"})
    assert response.status_code == 200
    names = {item["name"] for item in response.json()["items"]}
    assert names == {"In Stock Item"}


def test_is_available_false_for_zero_stock_product(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        add_product(db, "Out Of Stock Item", category, stock=0)
        db.commit()

    response = client.get("/api/products")
    assert response.status_code == 200
    item = response.json()["items"][0]
    assert item["stock_quantity"] == 0
    assert item["is_available"] is False


def test_price_is_two_decimal_string(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        add_product(db, "A4 Notebook", category, price="55.00")
        db.commit()

    response = client.get("/api/products")
    assert response.status_code == 200
    price = response.json()["items"][0]["price"]
    assert isinstance(price, str)
    assert price == "55.00"


def test_pagination_returns_distinct_pages(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        add_product(db, "Alpha Notebook", category)
        add_product(db, "Beta Notebook", category)
        add_product(db, "Gamma Notebook", category)
        db.commit()

    page1 = client.get("/api/products", params={"page_size": 1, "page": 1})
    page2 = client.get("/api/products", params={"page_size": 1, "page": 2})
    assert page1.status_code == 200
    assert page2.status_code == 200

    body1 = page1.json()
    body2 = page2.json()
    assert body1["total"] == 3
    assert body2["total"] == 3
    assert len(body1["items"]) == 1
    assert len(body2["items"]) == 1
    assert body1["items"][0]["id"] != body2["items"][0]["id"]


def test_page_zero_returns_422(client):
    response = client.get("/api/products", params={"page": 0})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_page_size_101_returns_422(client):
    response = client.get("/api/products", params={"page_size": 101})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_product_detail_returns_200_with_description(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(
            db,
            "A4 Notebook",
            category,
            price="55.00",
            description="200-page ruled notebook.",
        )
        db.commit()
        product_id = product.id

    response = client.get(f"/api/products/{product_id}")
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == product_id
    assert body["description"] == "200-page ruled notebook."
    assert body["price"] == "55.00"


def test_product_detail_inactive_returns_404(client):
    with TestSessionLocal() as db:
        category = add_category(db)
        product = add_product(db, "Old Notebook", category, active=False)
        db.commit()
        product_id = product.id

    response = client.get(f"/api/products/{product_id}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"


def test_product_detail_missing_returns_404(client):
    response = client.get("/api/products/999999")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "NOT_FOUND"
