from datetime import datetime, timedelta, timezone

from app.auth import (
    ABSOLUTE_LIFETIME,
    IDLE_TIMEOUT,
    compute_expiry,
    hash_password,
    hash_token,
    new_token,
    verify_password,
)

UTC = timezone.utc


def test_password_hash_verifies_correct_password():
    stored = hash_password("correct-horse-battery")
    assert verify_password(stored, "correct-horse-battery") is True


def test_password_hash_rejects_wrong_password():
    stored = hash_password("correct-horse-battery")
    assert verify_password(stored, "wrong-password-here") is False


def test_password_hash_is_not_plaintext():
    stored = hash_password("correct-horse-battery")
    assert "correct-horse-battery" not in stored
    assert stored.startswith("$argon2")


def test_invalid_hash_string_returns_false():
    assert verify_password("not-a-real-hash", "anything") is False


def test_token_hash_is_deterministic_and_not_the_token():
    token = new_token()
    assert hash_token(token) == hash_token(token)
    assert hash_token(token) != token
    assert len(hash_token(token)) == 64


def test_new_tokens_are_unique():
    assert new_token() != new_token()


def test_idle_expiry_slides_forward():
    created = datetime(2026, 1, 1, tzinfo=UTC)
    last_seen = created + timedelta(days=3)
    expiry = compute_expiry(created, last_seen)
    assert expiry == last_seen + IDLE_TIMEOUT


def test_absolute_limit_caps_sliding_expiry():
    created = datetime(2026, 1, 1, tzinfo=UTC)
    last_seen = created + timedelta(days=19)
    expiry = compute_expiry(created, last_seen)
    assert expiry == created + ABSOLUTE_LIFETIME


def test_active_user_cannot_exceed_twenty_days():
    created = datetime(2026, 1, 1, tzinfo=UTC)
    last_seen = created + timedelta(days=25)
    expiry = compute_expiry(created, last_seen)
    assert expiry - created == ABSOLUTE_LIFETIME
