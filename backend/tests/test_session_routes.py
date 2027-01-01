import os
from datetime import datetime, timezone
from types import SimpleNamespace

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
from app.models import User  # noqa: E402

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


def register(client, email="asha@example.com", password="at-least-8-chars"):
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
    return SimpleNamespace(json=lambda: {"csrf_token": csrf_token})


def test_me_without_session_returns_401(client):
    response = client.get("/api/auth/me")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_AUTHENTICATED"


def test_me_with_session_returns_user_and_csrf(client):
    reg = register(client)
    response = client.get("/api/auth/me")
    assert response.status_code == 200
    body = response.json()
    assert body["user"]["email"] == "asha@example.com"
    assert body["csrf_token"] == reg.json()["csrf_token"]


def test_logout_without_csrf_header_returns_403_and_keeps_session(client):
    register(client)
    response = client.post("/api/auth/logout")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    assert client.get("/api/auth/me").status_code == 200


def test_logout_with_wrong_csrf_header_returns_403(client):
    register(client)
    response = client.post("/api/auth/logout", headers={"X-CSRF-Token": "wrong"})
    assert response.status_code == 403
    assert client.get("/api/auth/me").status_code == 200


def test_logout_with_correct_csrf_header_returns_204_and_ends_session(client):
    reg = register(client)
    csrf = reg.json()["csrf_token"]
    response = client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    assert response.status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_logout_without_session_returns_204(client):
    response = client.post("/api/auth/logout")
    assert response.status_code == 204


def test_expired_session_is_rejected_and_removed(client):
    from datetime import datetime, timedelta, timezone
    from app.models import UserSession

    register(client)
    with TestSessionLocal() as db:
        row = db.query(UserSession).one()
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()

    assert client.get("/api/auth/me").status_code == 401
    with TestSessionLocal() as db:
        assert db.query(UserSession).count() == 0


def test_sliding_expiry_extends_on_use(client):
    from datetime import datetime, timedelta, timezone
    from app.models import UserSession

    register(client)
    with TestSessionLocal() as db:
        row = db.query(UserSession).one()
        row.expires_at = datetime.now(timezone.utc) + timedelta(hours=1)
        db.commit()
        before = row.expires_at

    client.get("/api/auth/me")

    with TestSessionLocal() as db:
        after = db.query(UserSession).one().expires_at
    assert after > before


def test_absolute_limit_is_enforced_on_use(client):
    from datetime import datetime, timedelta, timezone
    from app.models import UserSession

    register(client)
    with TestSessionLocal() as db:
        row = db.query(UserSession).one()
        row.created_at = datetime.now(timezone.utc) - timedelta(days=19)
        db.commit()

    client.get("/api/auth/me")

    with TestSessionLocal() as db:
        row = db.query(UserSession).one()
        assert row.expires_at <= row.created_at + timedelta(days=20, seconds=1)
