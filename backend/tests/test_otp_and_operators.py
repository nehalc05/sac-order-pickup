import os
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+psycopg://sac_user:sac_local_password@localhost:5432/sac_test",
)

os.environ["DATABASE_URL"] = TEST_DATABASE_URL

from app import admin  # noqa: E402
from app import db as app_db  # noqa: E402
from app import models  # noqa: E402,F401
from app import otp  # noqa: E402
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402
from app.models import OtpCode, User  # noqa: E402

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
def fake_mail(monkeypatch):
    sent = []

    def fake_send(email, code):
        sent.append((email, code))

    monkeypatch.setattr(otp, "send_code_email", fake_send)
    monkeypatch.setattr(otp, "_secret", lambda: b"test-secret")
    return sent


@pytest.fixture(autouse=True)
def admin_uses_test_database(monkeypatch):
    monkeypatch.setattr(admin, "SessionLocal", TestSessionLocal)


@pytest.fixture
def client():
    return TestClient(app)


STUDENT_EMAIL = "2021ucs1234@mail.jiit.ac.in"
STUDENT_NAME = "2021ucs1234"


def request_otp(client, email=STUDENT_EMAIL):
    return client.post("/api/auth/otp/request", json={"email": email})


def verify_otp(client, email, code):
    return client.post(
        "/api/auth/otp/verify",
        json={"email": email, "code": code},
    )


def sent_code(fake_mail, email=STUDENT_EMAIL):
    return [code for sent_email, code in fake_mail if sent_email == email][-1]


def request_and_code(client, fake_mail, email=STUDENT_EMAIL):
    response = request_otp(client, email)
    assert response.status_code == 202
    return sent_code(fake_mail, email)


def verify_with_new_code(client, fake_mail, email=STUDENT_EMAIL):
    code = request_and_code(client, fake_mail, email)
    response = verify_otp(client, email, code)
    assert response.status_code == 200
    return response


def student_login(client, fake_mail, email=STUDENT_EMAIL):
    response = verify_with_new_code(client, fake_mail, email)
    return response.json()["csrf_token"]


def set_getpass(monkeypatch, *values):
    answers = iter(values)
    monkeypatch.setattr(admin, "getpass", lambda prompt="": next(answers))


def create_operator(
    monkeypatch,
    email="bhaiya@example.com",
    name="Bhaiya",
    password="TempPass123",
):
    set_getpass(monkeypatch, password, password)
    admin.create_operator(email, name)
    return password


def operator_login(client, email="bhaiya@example.com", password="TempPass123"):
    return client.post(
        "/api/auth/login",
        json={"email": email, "password": password},
    )


def change_password(client, csrf, current, new):
    return client.post(
        "/api/auth/change-password",
        json={"current_password": current, "new_password": new},
        headers={"X-CSRF-Token": csrf},
    )


def test_otp_request_allowed_domain_returns_202_and_sends_one_code(client, fake_mail):
    response = request_otp(client, "2021UCS1234@MAIL.JIIT.AC.IN")

    assert response.status_code == 202
    assert response.json() == {"status": "sent"}
    assert len(fake_mail) == 1
    assert fake_mail[0][0] == STUDENT_EMAIL


def test_otp_request_other_domain_returns_422_and_sends_nothing(client, fake_mail):
    response = request_otp(client, "student@example.com")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert fake_mail == []


def test_otp_request_malformed_email_returns_422(client, fake_mail):
    response = request_otp(client, "not-an-email")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert fake_mail == []


def test_otp_request_fourth_request_returns_202_but_sends_no_code(client, fake_mail):
    for _ in range(4):
        response = request_otp(client)

    assert response.status_code == 202
    assert response.json() == {"status": "sent"}
    assert len(fake_mail) == 3


def test_otp_stored_as_hash_not_raw_code(client, fake_mail):
    request_and_code(client, fake_mail)

    with TestSessionLocal() as db:
        row = db.query(OtpCode).one()
        assert row.code_hash != sent_code(fake_mail)
        assert sent_code(fake_mail) not in row.code_hash
        assert len(row.code_hash) == 64


def test_otp_verify_correct_code_returns_200_and_creates_student(client, fake_mail):
    code = request_and_code(client, fake_mail)
    response = verify_otp(client, STUDENT_EMAIL, code)

    assert response.status_code == 200
    assert "sac_session" in response.cookies
    body = response.json()
    assert body["csrf_token"]
    assert body["user"]["email"] == STUDENT_EMAIL
    assert body["user"]["full_name"] == STUDENT_NAME
    assert body["user"]["role"] == "student"


def test_otp_verify_wrong_code_returns_401_with_standard_message(client, fake_mail):
    code = request_and_code(client, fake_mail)
    wrong = f"{(int(code) + 1) % 1_000_000:06d}"

    response = verify_otp(client, STUDENT_EMAIL, wrong)

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_AUTHENTICATED"
    assert response.json()["error"]["message"] == "Invalid or expired code."


def test_otp_verify_code_cannot_be_used_twice(client, fake_mail):
    code = request_and_code(client, fake_mail)
    assert verify_otp(client, STUDENT_EMAIL, code).status_code == 200

    response = verify_otp(client, STUDENT_EMAIL, code)

    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Invalid or expired code."


def test_otp_five_wrong_attempts_invalidate_correct_code(client, fake_mail):
    code = request_and_code(client, fake_mail)
    wrong = f"{(int(code) + 1) % 1_000_000:06d}"

    for _ in range(5):
        assert verify_otp(client, STUDENT_EMAIL, wrong).status_code == 401

    response = verify_otp(client, STUDENT_EMAIL, code)
    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Invalid or expired code."


def test_otp_expired_code_returns_401(client, fake_mail):
    code = request_and_code(client, fake_mail)
    with TestSessionLocal() as db:
        row = db.query(OtpCode).one()
        row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        db.commit()

    response = verify_otp(client, STUDENT_EMAIL, code)

    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Invalid or expired code."


def test_otp_code_for_one_email_does_not_work_for_another(client, fake_mail, monkeypatch):
    codes = iter(["111111", "222222"])
    monkeypatch.setattr(otp, "new_code", lambda: next(codes))
    other_email = "2022ucs5678@mail.jiit.ac.in"
    request_otp(client, STUDENT_EMAIL)
    request_otp(client, other_email)

    response = verify_otp(client, other_email, "111111")

    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Invalid or expired code."


def test_otp_verify_without_code_returns_401_with_standard_message(client):
    response = verify_otp(client, STUDENT_EMAIL, "123456")

    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Invalid or expired code."


def test_new_student_account_is_created_only_once(fake_mail):
    first_client = TestClient(app)
    first = verify_with_new_code(first_client, fake_mail)
    second_client = TestClient(app)
    second = verify_with_new_code(second_client, fake_mail)

    assert first.json()["user"]["id"] == second.json()["user"]["id"]
    with TestSessionLocal() as db:
        assert db.query(User).filter(User.email == STUDENT_EMAIL).count() == 1


def test_student_password_login_returns_401_incorrect_email_or_password(fake_mail):
    student = TestClient(app)
    student_login(student, fake_mail)
    other = TestClient(app)

    response = operator_login(other, STUDENT_EMAIL, "any-password-123")

    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Incorrect email or password."


def test_student_session_cannot_call_operator_route(fake_mail):
    student = TestClient(app)
    student_login(student, fake_mail)

    response = student.get("/api/print-jobs/1/file")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"


def test_operator_created_by_admin_can_login_and_me_shows_forced_change(client, monkeypatch):
    temp = create_operator(monkeypatch)

    login = operator_login(client, password=temp)
    assert login.status_code == 200
    assert login.json()["user"]["role"] == "operator"

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["must_change_password"] is True


def test_operator_with_forced_change_cannot_download_print_job(client, monkeypatch):
    temp = create_operator(monkeypatch)
    assert operator_login(client, password=temp).status_code == 200

    response = client.get("/api/print-jobs/1/file")

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "FORBIDDEN"
    assert response.json()["error"]["message"] == "Password change required."


def test_change_password_success_returns_204_and_clears_forced_change(client, monkeypatch):
    temp = create_operator(monkeypatch)
    login = operator_login(client, password=temp)
    csrf = login.json()["csrf_token"]

    response = change_password(client, csrf, temp, "NewTempPass456")

    assert response.status_code == 204
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["must_change_password"] is False


def test_change_password_wrong_current_returns_401(client, monkeypatch):
    temp = create_operator(monkeypatch)
    login = operator_login(client, password=temp)
    csrf = login.json()["csrf_token"]

    response = change_password(client, csrf, "WrongPass123", "NewTempPass456")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "NOT_AUTHENTICATED"


def test_change_password_blocklisted_returns_422(client, monkeypatch):
    temp = create_operator(monkeypatch)
    login = operator_login(client, password=temp)
    csrf = login.json()["csrf_token"]

    response = change_password(client, csrf, temp, "password")

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_change_password_same_password_returns_422(client, monkeypatch):
    temp = create_operator(monkeypatch)
    login = operator_login(client, password=temp)
    csrf = login.json()["csrf_token"]

    response = change_password(client, csrf, temp, temp)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"


def test_after_password_change_new_password_logs_in_and_old_does_not(monkeypatch):
    temp = create_operator(monkeypatch)
    operator = TestClient(app)
    login = operator_login(operator, password=temp)
    csrf = login.json()["csrf_token"]
    assert change_password(operator, csrf, temp, "NewTempPass456").status_code == 204

    old_login = operator_login(TestClient(app), password=temp)
    new_login = operator_login(TestClient(app), password="NewTempPass456")

    assert old_login.status_code == 401
    assert new_login.status_code == 200


def test_disable_operator_blocks_login_and_ends_existing_session(client, monkeypatch):
    temp = create_operator(monkeypatch)
    assert operator_login(client, password=temp).status_code == 200
    assert client.get("/api/auth/me").status_code == 200

    admin.disable_operator("bhaiya@example.com")

    assert client.get("/api/auth/me").status_code == 401
    response = operator_login(TestClient(app), password=temp)
    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Incorrect email or password."


def test_enable_operator_restores_login(monkeypatch):
    temp = create_operator(monkeypatch)
    admin.disable_operator("bhaiya@example.com")

    admin.enable_operator("bhaiya@example.com")

    response = operator_login(TestClient(app), password=temp)
    assert response.status_code == 200


def test_reset_password_sets_temp_password_forced_change_and_ends_sessions(client, monkeypatch):
    temp = create_operator(monkeypatch)
    login = operator_login(client, password=temp)
    csrf = login.json()["csrf_token"]
    assert change_password(client, csrf, temp, "OperatorPass123").status_code == 204
    active = TestClient(app)
    assert operator_login(active, password="OperatorPass123").status_code == 200
    assert active.get("/api/auth/me").status_code == 200

    set_getpass(monkeypatch, "ResetPass456", "ResetPass456")
    admin.reset_password("bhaiya@example.com")

    assert active.get("/api/auth/me").status_code == 401
    assert operator_login(TestClient(app), password="OperatorPass123").status_code == 401
    new_client = TestClient(app)
    new_login = operator_login(new_client, password="ResetPass456")
    assert new_login.status_code == 200
    assert new_client.get("/api/auth/me").json()["must_change_password"] is True


def test_list_operators_never_outputs_password_hash(monkeypatch, capsys):
    create_operator(monkeypatch)
    with TestSessionLocal() as db:
        password_hash = db.query(User).filter(User.email == "bhaiya@example.com").one().password_hash
    capsys.readouterr()

    admin.list_operators()

    output = capsys.readouterr().out
    assert "bhaiya@example.com" in output
    assert "Bhaiya" in output
    assert password_hash not in output
