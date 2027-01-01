import hashlib
import hmac
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta
from email.message import EmailMessage

import httpx
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import OtpCode

CODE_TTL = timedelta(minutes=10)
REQUEST_WINDOW = timedelta(minutes=15)
MAX_REQUESTS_PER_WINDOW = 3
MAX_ATTEMPTS = 5
BREVO_URL = "https://api.brevo.com/v3/smtp/email"


class OtpSendError(Exception):
    pass


def _smtp_send(email: str, code: str) -> None:
    s = get_settings()
    msg = EmailMessage()
    msg["Subject"] = "Your SAC Order & Pickup login code"
    msg["From"] = f"{s.mail_from_name} <{s.mail_from_email}>"
    msg["To"] = email
    msg.set_content(
        f"Your login code is {code}. It expires in 10 minutes. "
        "If you did not request it, you can ignore this email."
    )
    try:
        context = ssl.create_default_context()
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as server:
            server.starttls(context=context)
            server.login(s.smtp_user, s.smtp_password)
            server.send_message(msg)
    except (smtplib.SMTPException, OSError) as exc:
        raise OtpSendError("Email could not be sent.") from exc


def is_allowed_email(email: str) -> bool:
    domain = get_settings().otp_allowed_domain
    local, sep, host = email.rpartition("@")
    return bool(sep and local and host == domain)


def _secret() -> bytes:
    key = get_settings().session_secret or get_settings().brevo_api_key
    if not key:
        raise OtpSendError("OTP secret is not configured.")
    return key.encode("utf-8")


def hash_code(email: str, code: str) -> str:
    return hmac.new(_secret(), f"{email}|{code}".encode("utf-8"), hashlib.sha256).hexdigest()


def new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def recent_request_count(db: Session, email: str, now: datetime) -> int:
    return (
        db.query(OtpCode)
        .filter(OtpCode.email == email, OtpCode.created_at > now - REQUEST_WINDOW)
        .count()
    )


def create_code(db: Session, email: str, now: datetime) -> str | None:
    if recent_request_count(db, email, now) >= MAX_REQUESTS_PER_WINDOW:
        return None
    code = new_code()
    db.add(OtpCode(
        email=email,
        code_hash=hash_code(email, code),
        attempts=0,
        expires_at=now + CODE_TTL,
        created_at=now,
    ))
    db.commit()
    return code


def send_code_email(email: str, code: str) -> None:
    if get_settings().smtp_host:
        _smtp_send(email, code)
        return
    s = get_settings()
    if not s.brevo_api_key or not s.mail_from_email:
        raise OtpSendError("Email sender is not configured.")
    body = {
        "sender": {"email": s.mail_from_email, "name": s.mail_from_name},
        "to": [{"email": email}],
        "subject": "Your SAC Order & Pickup login code",
        "textContent": (
            f"Your login code is {code}. It expires in 10 minutes. "
            "If you did not request it, you can ignore this email."
        ),
    }
    try:
        response = httpx.post(
            BREVO_URL,
            json=body,
            headers={"api-key": s.brevo_api_key, "accept": "application/json"},
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise OtpSendError("Email could not be sent.") from exc
    if response.status_code >= 300:
        raise OtpSendError("Email could not be sent.")


def check_code(db: Session, email: str, code: str, now: datetime) -> bool:
    row = (
        db.query(OtpCode)
        .filter(
            OtpCode.email == email,
            OtpCode.used_at.is_(None),
            OtpCode.expires_at > now,
            OtpCode.attempts < MAX_ATTEMPTS,
        )
        .order_by(OtpCode.id.desc())
        .with_for_update()
        .first()
    )
    if row is None:
        return False
    if hmac.compare_digest(row.code_hash, hash_code(email, code)):
        row.used_at = now
        db.commit()
        return True
    row.attempts += 1
    db.commit()
    return False
