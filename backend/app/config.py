from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/smart_medical_kitbox"
    environment: str = "development"
    auth_signing_secret: str = ""
    access_token_ttl_seconds: int = 900
    refresh_token_ttl_days: int = 30
    login_rate_limit_per_minute: int = 10
    sensitive_rate_limit_per_minute: int = 30
    max_request_body_bytes: int = 2_097_152
    cors_allowed_origins: str = (
        "https://localhost,http://localhost,http://localhost:5173,https://localhost:5173,http://localhost:5174,http://localhost:5175,capacitor://localhost"
    )
    totp_encryption_key: str | None = None
    mfa_require_enrollment: bool = False
    dev_seed_password: str | None = None
    email_backend: str = "console"
    aws_region: str | None = None
    ses_sender_email: str | None = None
    google_oauth_client_id: str | None = None
    patient_web_url: str = "http://localhost:5174"
    patient_session_ttl_seconds: int = 900

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origins_list(self) -> list[str]:
        origins = [origin.strip() for origin in self.cors_allowed_origins.split(",") if origin.strip()]
        if any(origin == "*" for origin in origins):
            raise RuntimeError("Wildcard '*' is not allowed in CORS_ALLOWED_ORIGINS")
        return origins


settings = Settings()
