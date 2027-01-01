from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""
    brevo_api_key: str = ""
    mail_from_email: str = ""
    mail_from_name: str = "SAC Order Pickup"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    otp_allowed_domain: str = "mail.jiit.ac.in"
    session_secret: str = ""
    database_url: str


@lru_cache
def get_settings() -> Settings:
    return Settings()
