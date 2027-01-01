import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from sqlalchemy.orm import Session

from app.models import UserSession

IDLE_TIMEOUT = timedelta(days=7)
ABSOLUTE_LIFETIME = timedelta(days=20)

_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def compute_expiry(created_at: datetime, last_seen_at: datetime) -> datetime:
    idle_expiry = last_seen_at + IDLE_TIMEOUT
    absolute_expiry = created_at + ABSOLUTE_LIFETIME
    return min(idle_expiry, absolute_expiry)


def create_session(db: Session, user_id: int, now: datetime) -> tuple[str, str]:
    raw_token = new_token()
    csrf_token = new_token()
    session = UserSession(
        user_id=user_id,
        token_hash=hash_token(raw_token),
        csrf_token=csrf_token,
        created_at=now,
        last_seen_at=now,
        expires_at=compute_expiry(now, now),
    )
    db.add(session)
    db.commit()
    return raw_token, csrf_token


def get_active_session(db: Session, raw_token: str, now: datetime) -> UserSession | None:
    session = (
        db.query(UserSession)
        .filter(UserSession.token_hash == hash_token(raw_token))
        .one_or_none()
    )
    if session is None:
        return None
    if session.expires_at <= now:
        db.delete(session)
        db.commit()
        return None
    session.last_seen_at = now
    session.expires_at = compute_expiry(session.created_at, now)
    db.commit()
    return session


def delete_session(db: Session, raw_token: str) -> None:
    db.query(UserSession).filter(
        UserSession.token_hash == hash_token(raw_token)
    ).delete()
    db.commit()


def csrf_matches(session: UserSession, header_value: str | None) -> bool:
    if not header_value:
        return False
    return hmac.compare_digest(session.csrf_token, header_value)


from fastapi import Cookie, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.models import User

SESSION_COOKIE = "sac_session"


def current_session(
    sac_session: str | None = Cookie(default=None),
    db: DBSession = Depends(get_db),
) -> UserSession:
    if not sac_session:
        raise HTTPException(status_code=401, detail="not authenticated")
    session = get_active_session(db, sac_session, datetime.now(timezone.utc))
    if session is None:
        raise HTTPException(status_code=401, detail="not authenticated")
    user = db.get(User, session.user_id)
    if user is None or user.is_disabled:
        raise HTTPException(status_code=401, detail="not authenticated")
    return session


def require_csrf(
    session: UserSession = Depends(current_session),
    x_csrf_token: str | None = Header(default=None),
) -> UserSession:
    if not csrf_matches(session, x_csrf_token):
        raise HTTPException(status_code=403, detail="csrf check failed")
    return session
