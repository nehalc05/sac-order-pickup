from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.auth import (
    create_session,
    csrf_matches,
    current_session,
    delete_session,
    get_active_session,
    hash_password,
    require_csrf,
    verify_password,
)
from app.config import get_settings
from app.db import get_db
from app.models import User, UserSession
from app.schemas import AuthResponse, LoginRequest, RegisterRequest, UserOut

router = APIRouter(prefix="/api/auth", tags=["auth"])

SESSION_COOKIE = "sac_session"


def error_response(status_code: int, code: str, message: str, details: list | None = None) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"error": {"code": code, "message": message, "details": details or []}},
    )


def set_session_cookie(response: Response, raw_token: str) -> None:
    secure = get_settings().app_env != "development"
    response.set_cookie(
        key=SESSION_COOKIE,
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=secure,
        path="/",
    )


def user_payload(user: User, csrf_token: str) -> dict:
    return AuthResponse(
        user=UserOut(id=user.id, full_name=user.full_name, email=user.email, role=user.role),
        csrf_token=csrf_token,
    ).model_dump()


@router.post("/register", status_code=201)
def register(body: RegisterRequest, db: Session = Depends(get_db)):
    email = body.email.lower()

    if db.query(User).filter(User.email == email).first() is not None:
        return error_response(409, "CONFLICT", "An account with this email already exists.")

    user = User(
        full_name=body.full_name.strip(),
        email=email,
        password_hash=hash_password(body.password),
        role="student",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    raw_token, csrf_token = create_session(db, user.id, datetime.now(timezone.utc))

    response = JSONResponse(status_code=201, content=user_payload(user, csrf_token))
    set_session_cookie(response, raw_token)
    return response


@router.post("/login")
def login(body: LoginRequest, db: Session = Depends(get_db)):
    email = body.email.lower()
    user = db.query(User).filter(User.email == email).first()

    if user is None or not verify_password(user.password_hash, body.password):
        return error_response(401, "NOT_AUTHENTICATED", "Incorrect email or password.")

    raw_token, csrf_token = create_session(db, user.id, datetime.now(timezone.utc))

    response = JSONResponse(status_code=200, content=user_payload(user, csrf_token))
    set_session_cookie(response, raw_token)
    return response


@router.post("/logout", status_code=204)
def logout(
    request: Request,
    db: Session = Depends(get_db),
    x_csrf_token: str | None = Header(default=None),
):
    raw_token = request.cookies.get(SESSION_COOKIE)
    response = Response(status_code=204)
    response.delete_cookie(key=SESSION_COOKIE, path="/")

    if not raw_token:
        return response

    session = get_active_session(db, raw_token, datetime.now(timezone.utc))
    if session is None:
        return response

    if not csrf_matches(session, x_csrf_token):
        return error_response(403, "FORBIDDEN", "Missing or invalid CSRF token.")

    delete_session(db, raw_token)
    return response


@router.get("/me")
def me(session: UserSession = Depends(current_session), db: Session = Depends(get_db)):
    user = db.get(User, session.user_id)
    if user is None:
        return error_response(401, "NOT_AUTHENTICATED", "Not logged in.")
    return user_payload(user, session.csrf_token)
