import argparse
import sys
from getpass import getpass

from app.auth import hash_password
from app.db import SessionLocal
from app.models import User, UserSession

BLOCKLIST = {"password", "12345678", "123456789", "qwerty", "11111111", "password1"}


def _validate_password(pw: str) -> None:
    if len(pw) < 8 or len(pw) > 128:
        raise SystemExit("Password must be 8 to 128 characters.")
    if pw.lower() in BLOCKLIST:
        raise SystemExit("That password is too common.")


def _prompt_password() -> str:
    pw = getpass("Temporary password (min 8 characters): ")
    _validate_password(pw)
    if getpass("Repeat password: ") != pw:
        raise SystemExit("Passwords do not match.")
    return pw


def create_operator(email: str, name: str) -> None:
    email = email.strip().lower()
    db = SessionLocal()
    try:
        if db.query(User).filter(User.email == email).first():
            raise SystemExit("An account with this email already exists.")
        pw = _prompt_password()
        db.add(User(
            full_name=name.strip(),
            email=email,
            password_hash=hash_password(pw),
            role="operator",
            must_change_password=True,
            is_disabled=False,
        ))
        db.commit()
        print(f"Operator created: {email}")
    finally:
        db.close()


def _operator(db, email: str) -> User:
    user = db.query(User).filter(User.email == email.strip().lower()).one_or_none()
    if user is None or user.role != "operator":
        raise SystemExit("No operator with that email.")
    return user


def disable_operator(email: str) -> None:
    db = SessionLocal()
    try:
        user = _operator(db, email)
        user.is_disabled = True
        db.query(UserSession).filter(UserSession.user_id == user.id).delete(synchronize_session=False)
        db.commit()
        print(f"Operator disabled: {user.email}")
    finally:
        db.close()


def enable_operator(email: str) -> None:
    db = SessionLocal()
    try:
        user = _operator(db, email)
        user.is_disabled = False
        db.commit()
        print(f"Operator enabled: {user.email}")
    finally:
        db.close()


def reset_password(email: str) -> None:
    db = SessionLocal()
    try:
        user = _operator(db, email)
        pw = _prompt_password()
        user.password_hash = hash_password(pw)
        user.must_change_password = True
        db.query(UserSession).filter(UserSession.user_id == user.id).delete(synchronize_session=False)
        db.commit()
        print(f"Password reset: {user.email}")
    finally:
        db.close()


def list_operators() -> None:
    db = SessionLocal()
    try:
        users = db.query(User).filter(User.role == "operator").order_by(User.email).all()
        if not users:
            print("No operators.")
            return
        for u in users:
            state = "disabled" if u.is_disabled else "enabled"
            change = "change pending" if u.must_change_password else "ok"
            print(f"{u.email}\t{u.full_name}\t{state}\t{change}")
    finally:
        db.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.admin")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("create-operator")
    p.add_argument("email")
    p.add_argument("name")

    for cmd in ("disable-operator", "enable-operator", "reset-password"):
        q = sub.add_parser(cmd)
        q.add_argument("email")

    sub.add_parser("list-operators")

    args = parser.parse_args(argv)
    if args.command == "create-operator":
        create_operator(args.email, args.name)
    elif args.command == "disable-operator":
        disable_operator(args.email)
    elif args.command == "enable-operator":
        enable_operator(args.email)
    elif args.command == "reset-password":
        reset_password(args.email)
    elif args.command == "list-operators":
        list_operators()
    return 0


if __name__ == "__main__":
    sys.exit(main())
