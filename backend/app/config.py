from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/smart_medical_kitbox"
    environment: str = "development"
    auth_signing_secret: str = ""
    access_token_ttl_seconds: int = 900
    refresh_token_ttl_days: int = 30
    login_rate_limit_per_minute: int = 10
    dev_seed_password: str | None = None

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()
