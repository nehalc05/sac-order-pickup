import os
import smtplib
from types import SimpleNamespace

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
from app import otp  # noqa: E402
from app.db import Base  # noqa: E402
from app.main import app  # noqa: E402

test_engine = create_engine(TEST_DATABASE_URL, pool_pre_ping=True)
TestSessionLocal = sessionmaker(bind=test_engine, autoflush=False, expire_on_commit=False)


def override_get_db():
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[app_db.get_db] = override_get_db

STUDENT_EMAIL = "2021ucs1234@mail.jiit.ac.in"
CODE = "123456"
SMTP_HOST = "smtp.test.example"
SMTP_PORT = 587
SMTP_USER = "sender@test.example"
SMTP_PASSWORD = "test-smtp-password"
MAIL_FROM_EMAIL = "sender@test.example"
MAIL_FROM_NAME = "SAC Order Pickup"
BREVO_API_KEY = "test-brevo-key"


@pytest.fixture(autouse=True)
def fresh_tables():
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield


@pytest.fixture
def settings_factory(monkeypatch):
    def make(**overrides):
        values = {
            "smtp_host": SMTP_HOST,
            "smtp_port": SMTP_PORT,
            "smtp_user": SMTP_USER,
            "smtp_password": SMTP_PASSWORD,
            "mail_from_email": MAIL_FROM_EMAIL,
            "mail_from_name": MAIL_FROM_NAME,
            "brevo_api_key": BREVO_API_KEY,
            "otp_allowed_domain": "mail.jiit.ac.in",
            "session_secret": "test-secret",
        }
        values.update(overrides)
        settings = SimpleNamespace(**values)
        monkeypatch.setattr(otp, "get_settings", lambda: settings)
        return settings

    return make


class FakeSMTP:
    instances = []
    fail_on = None
    fail_with = None

    def __init__(self, host, port, timeout=None):
        if self.fail_on == "connect":
            raise self.fail_with()
        self.host = host
        self.port = port
        self.timeout = timeout
        self.calls = []
        self.messages = []
        self.fail_on = type(self).fail_on
        self.fail_with = type(self).fail_with
        type(self).instances.append(self)

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def starttls(self, context=None):
        self.calls.append(("starttls", context))
        if self.fail_on == "starttls":
            raise self.fail_with()

    def login(self, user, password):
        self.calls.append(("login", user, password))
        if self.fail_on == "login":
            raise self.fail_with()

    def send_message(self, msg):
        self.calls.append(("send_message", msg))
        self.messages.append(msg)
        if self.fail_on == "send_message":
            raise self.fail_with()


@pytest.fixture
def fake_smtp(monkeypatch):
    FakeSMTP.instances = []
    FakeSMTP.fail_on = None
    FakeSMTP.fail_with = None
    monkeypatch.setattr(otp.smtplib, "SMTP", FakeSMTP)
    return FakeSMTP


@pytest.fixture
def brevo_calls(monkeypatch):
    calls = []

    def fake_post(url, json=None, headers=None, timeout=None):
        calls.append({"url": url, "json": json, "headers": headers, "timeout": timeout})
        return SimpleNamespace(status_code=201)

    monkeypatch.setattr(otp.httpx, "post", fake_post)
    return calls


def test_smtp_path_starts_tls_logs_in_and_sends_once(settings_factory, fake_smtp, brevo_calls):
    settings_factory()

    otp.send_code_email(STUDENT_EMAIL, CODE)

    assert len(fake_smtp.instances) == 1
    server = fake_smtp.instances[0]
    assert server.host == SMTP_HOST
    assert server.port == SMTP_PORT
    assert [call[0] for call in server.calls] == ["starttls", "login", "send_message"]
    assert server.calls[0][1] is not None
    assert server.calls[1] == ("login", SMTP_USER, SMTP_PASSWORD)
    assert brevo_calls == []


def test_smtp_message_headers_use_student_and_sender(settings_factory, fake_smtp, brevo_calls):
    settings_factory()

    otp.send_code_email(STUDENT_EMAIL, CODE)

    msg = fake_smtp.instances[0].messages[0]
    assert msg["To"] == STUDENT_EMAIL
    assert msg["From"] == f"{MAIL_FROM_NAME} <{MAIL_FROM_EMAIL}>"
    assert brevo_calls == []


def test_smtp_message_body_contains_code_and_subject_matches_brevo(settings_factory, fake_smtp, brevo_calls):
    settings_factory()
    otp.send_code_email(STUDENT_EMAIL, CODE)
    smtp_msg = fake_smtp.instances[0].messages[0]

    brevo_calls.clear()
    fake_smtp.instances.clear()
    settings_factory(smtp_host="")
    otp.send_code_email(STUDENT_EMAIL, CODE)

    assert CODE in smtp_msg.get_content()
    assert smtp_msg["Subject"] == brevo_calls[0]["json"]["subject"]
    assert smtp_msg.get_content().strip() == brevo_calls[0]["json"]["textContent"]


def test_empty_smtp_host_uses_brevo_and_not_smtp(settings_factory, fake_smtp, brevo_calls):
    settings_factory(smtp_host="")

    otp.send_code_email(STUDENT_EMAIL, CODE)

    assert len(brevo_calls) == 1
    assert brevo_calls[0]["url"] == otp.BREVO_URL
    assert brevo_calls[0]["json"]["to"] == [{"email": STUDENT_EMAIL}]
    assert CODE in brevo_calls[0]["json"]["textContent"]
    assert fake_smtp.instances == []


def test_smtp_exception_raises_otp_send_error(settings_factory, fake_smtp, brevo_calls):
    settings_factory()
    fake_smtp.fail_on = "send_message"
    fake_smtp.fail_with = smtplib.SMTPException

    with pytest.raises(otp.OtpSendError):
        otp.send_code_email(STUDENT_EMAIL, CODE)

    assert brevo_calls == []


def test_smtp_os_error_raises_otp_send_error(settings_factory, fake_smtp, brevo_calls):
    settings_factory()
    fake_smtp.fail_on = "connect"
    fake_smtp.fail_with = OSError

    with pytest.raises(otp.OtpSendError):
        otp.send_code_email(STUDENT_EMAIL, CODE)

    assert brevo_calls == []


def test_otp_request_route_returns_202_with_smtp_path(settings_factory, fake_smtp, brevo_calls):
    settings_factory()
    client = TestClient(app)

    response = client.post("/api/auth/otp/request", json={"email": STUDENT_EMAIL})

    assert response.status_code == 202
    assert response.json() == {"status": "sent"}
    assert len(fake_smtp.instances) == 1
    assert fake_smtp.instances[0].calls[-1][0] == "send_message"
    assert CODE not in response.text
    assert SMTP_PASSWORD not in response.text
    assert brevo_calls == []


def test_otp_request_route_returns_500_when_smtp_fails(
    settings_factory, fake_smtp, brevo_calls, monkeypatch
):
    settings_factory()
    fake_smtp.fail_on = "send_message"
    fake_smtp.fail_with = smtplib.SMTPException
    sent_codes = []
    original_send = otp._smtp_send

    def capture_code(email, code):
        sent_codes.append(code)
        return original_send(email, code)

    monkeypatch.setattr(otp, "_smtp_send", capture_code)
    client = TestClient(app)
    response = client.post("/api/auth/otp/request", json={"email": STUDENT_EMAIL})

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert sent_codes
    assert sent_codes[0] not in response.text
    assert SMTP_PASSWORD not in response.text
    assert brevo_calls == []
