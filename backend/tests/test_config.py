from types import SimpleNamespace

from app import services
from app.config import Settings


def test_settings_maps_razorpay_environment_names(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://user:pass@localhost:5432/test")
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_from_env")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "secret-from-env")
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", "webhook-from-env")

    settings = Settings(_env_file=None)

    assert settings.razorpay_key_id == "rzp_test_from_env"
    assert settings.razorpay_key_secret == "secret-from-env"
    assert settings.razorpay_webhook_secret == "webhook-from-env"


def test_razorpay_credentials_trims_configuration(monkeypatch):
    monkeypatch.setattr(
        services,
        "get_settings",
        lambda: SimpleNamespace(
            razorpay_key_id=" rzp_test_key ",
            razorpay_key_secret=" secret ",
            razorpay_webhook_secret=" webhook ",
        ),
    )

    assert services.razorpay_credentials() == ("rzp_test_key", "secret", "webhook")
