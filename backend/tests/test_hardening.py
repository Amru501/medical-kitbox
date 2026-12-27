from pathlib import Path
from uuid import uuid4

from argon2 import PasswordHasher, Type
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
import pytest

from app.auth import routes as auth_routes
from app.auth.dependencies import require_user
from app.auth.totp import (
    compute_totp,
    decrypt_totp_secret,
    encrypt_totp_secret,
    generate_totp_secret,
    totp_provisioning_uri,
    verify_totp,
)
from app.config import Settings, settings
from app.db.session import get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.refresh_token import RefreshToken
from app.models.user import User, UserRole
from app.security import (
    RequestSizeLimitMiddleware,
    SecurityHeadersMiddleware,
    SlidingWindowRateLimiter,
    register_error_handlers,
)


SYNTHETIC_SECRET = "synthetic-test-signing-secret-0123456789abcdef"
SYNTHETIC_PASSWORD = "synthetic-test-password-99"
HASHED_PASSWORD = PasswordHasher(type=Type.ID).hash(SYNTHETIC_PASSWORD)


class _FakeAuthDB:
    def __init__(self, user: User):
        self.user = user
        self.audits: list[AuditLog] = []
        self.tokens: list[RefreshToken] = []

    def scalar(self, stmt):
        sql = str(stmt)
        if "FROM users" in sql:
            return self.user
        if "FROM refresh_tokens" in sql:
            return self.tokens[-1].id if self.tokens else None
        return None

    def get(self, model, ident):
        if model is User and ident == self.user.id:
            return self.user
        return None

    def add(self, obj):
        if isinstance(obj, AuditLog):
            self.audits.append(obj)
        elif isinstance(obj, RefreshToken):
            if obj.id is None:
                obj.id = uuid4()
            self.tokens.append(obj)

    def flush(self):
        pass

    def commit(self):
        pass

    def execute(self, stmt):
        del stmt
        return 1


class _FailingDB:
    def execute(self, stmt):
        del stmt
        raise RuntimeError("secret-db-internal-connection-string")


def _make_user(role: UserRole, *, totp_secret: str | None = None, totp_enabled: bool = False) -> User:
    return User(
        id=uuid4(),
        facility_id=uuid4(),
        full_name="Synthetic User",
        email="synthetic@example.test",
        password_hash=HASHED_PASSWORD,
        role=role,
        is_active=True,
        failed_login_attempts=0,
        locked_until=None,
        totp_secret_encrypted=encrypt_totp_secret(totp_secret) if totp_secret else None,
        totp_enabled=totp_enabled,
    )


def test_totp_generation_encryption_and_window_verification(monkeypatch):
    monkeypatch.setattr(settings, "auth_signing_secret", SYNTHETIC_SECRET)
    monkeypatch.setattr(settings, "totp_encryption_key", None)

    secret = generate_totp_secret()
    assert len(secret) == 32
    encrypted = encrypt_totp_secret(secret)
    assert secret not in encrypted
    assert decrypt_totp_secret(encrypted) == secret

    user_id = uuid4()
    uri = totp_provisioning_uri(secret, user_id=user_id)
    assert uri.startswith("otpauth://totp/")
    assert str(user_id) in uri
    assert "@" not in uri

    base_time = 1_700_000_000
    code_now = compute_totp(secret, for_time=base_time)
    code_prev = compute_totp(secret, for_time=base_time - 30)
    code_old = compute_totp(secret, for_time=base_time - 120)

    assert verify_totp(secret, code_now, for_time=base_time)
    assert verify_totp(secret, code_prev, for_time=base_time, window=1)
    assert not verify_totp(secret, code_old, for_time=base_time, window=1)
    assert not verify_totp(secret, "12345", for_time=base_time)
    assert not verify_totp(secret, "abcdef", for_time=base_time)


@pytest.fixture(autouse=True)
def _preserve_dependency_overrides():
    previous = app.dependency_overrides.copy()
    try:
        yield
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


def test_doctor_and_admin_mfa_setup_enable_and_login_enforcement(monkeypatch):
    monkeypatch.setattr(settings, "auth_signing_secret", SYNTHETIC_SECRET)
    monkeypatch.setattr(settings, "totp_encryption_key", None)
    monkeypatch.setattr(settings, "login_rate_limit_per_minute", 50)
    monkeypatch.setattr(settings, "sensitive_rate_limit_per_minute", 50)
    monkeypatch.setattr(settings, "mfa_require_enrollment", True)

    for role in (UserRole.doctor, UserRole.hospital_admin):
        user = _make_user(role, totp_enabled=False)
        db = _FakeAuthDB(user)
        app.dependency_overrides[get_db] = (lambda d: (lambda: d))(db)
        app.dependency_overrides[require_user] = (lambda u: (lambda: u))(user)
        try:
            client = TestClient(app)

            # Unenrolled privileged user blocked when MFA_REQUIRE_ENROLLMENT=true.
            res_blocked = client.post(
                "/api/v1/auth/login",
                json={"email": user.email, "password": SYNTHETIC_PASSWORD},
            )
            assert res_blocked.status_code == 403
            assert db.audits[-1].event_metadata == {"reason": "mfa_enrollment_required"}

            # Setup returns secret + URI with no-store.
            setup = client.post("/api/v1/auth/mfa/setup")
            assert setup.status_code == 200
            assert setup.headers["cache-control"] == "no-store"
            secret = setup.json()["secret"]
            assert user.totp_secret_encrypted is not None
            assert secret not in user.totp_secret_encrypted

            # Enable rejects wrong code, accepts valid code.
            assert client.post("/api/v1/auth/mfa/enable", json={"totp_code": "000000"}).status_code in {401}
            valid_code = compute_totp(secret)
            enabled = client.post("/api/v1/auth/mfa/enable", json={"totp_code": valid_code})
            assert enabled.status_code == 200
            assert enabled.json() == {"totp_enabled": True}
            assert user.totp_enabled is True

            # Login without TOTP fails.
            missing_mfa = client.post(
                "/api/v1/auth/login",
                json={"email": user.email, "password": SYNTHETIC_PASSWORD},
            )
            assert missing_mfa.status_code == 401
            assert missing_mfa.json()["error"]["code"] == "http_401"

            # Login with wrong TOTP fails and increments failed_login_attempts.
            wrong_code = "000000" if valid_code != "000000" else "111111"
            bad_mfa = client.post(
                "/api/v1/auth/login",
                json={"email": user.email, "password": SYNTHETIC_PASSWORD, "totp_code": wrong_code},
            )
            assert bad_mfa.status_code == 401
            assert user.failed_login_attempts == 1

            # Login with valid TOTP succeeds.
            ok = client.post(
                "/api/v1/auth/login",
                json={"email": user.email, "password": SYNTHETIC_PASSWORD, "totp_code": valid_code},
            )
            assert ok.status_code == 200
            assert "access_token" in ok.json()
            assert user.failed_login_attempts == 0
        finally:
            app.dependency_overrides.clear()

    # Worker cannot access privileged MFA setup endpoint.
    worker = _make_user(UserRole.worker)
    app.dependency_overrides[require_user] = lambda: worker
    try:
        client = TestClient(app)
        assert client.post("/api/v1/auth/mfa/setup").status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_security_headers_cors_and_readiness(monkeypatch):
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "auth_signing_secret", SYNTHETIC_SECRET)

    db = _FakeAuthDB(_make_user(UserRole.worker))
    app.dependency_overrides[get_db] = lambda: db
    try:
        client = TestClient(app)
        res = client.get("/api/v1/ready", headers={"Origin": "https://evil.example"})
        assert res.status_code == 200
        assert res.json() == {"status": "ready", "checks": {"database": "ok", "auth_secret": "ok"}}
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["x-frame-options"] == "DENY"
        assert res.headers["referrer-policy"] == "no-referrer"
        assert res.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
        assert res.headers["x-permitted-cross-domain-policies"] == "none"
        assert "max-age=31536000" in res.headers["strict-transport-security"]
        assert "access-control-allow-origin" not in res.headers
    finally:
        app.dependency_overrides.clear()

    # Failing DB returns 503 without leaking internal error message.
    app.dependency_overrides[get_db] = lambda: _FailingDB()
    try:
        client = TestClient(app)
        res = client.get("/api/v1/ready")
        assert res.status_code == 503
        assert res.json() == {"status": "not_ready", "checks": {"database": "error", "auth_secret": "ok"}}
        assert "secret-db-internal-connection-string" not in res.text
    finally:
        app.dependency_overrides.clear()

    # Wildcard CORS origin is rejected.
    with pytest.raises(RuntimeError, match="Wildcard"):
        _ = Settings(cors_allowed_origins="*").cors_origins_list


def test_docs_csp_relaxed_only_in_development(monkeypatch):
    client = TestClient(app)

    monkeypatch.setattr(settings, "environment", "development")
    dev_docs = client.get("/docs")
    assert dev_docs.status_code == 200
    assert "https://cdn.jsdelivr.net" in dev_docs.headers["content-security-policy"]
    assert "https://fastapi.tiangolo.com" in dev_docs.headers["content-security-policy"]
    assert "frame-ancestors 'none'" in dev_docs.headers["content-security-policy"]

    # API routes (and /openapi.json) still keep the strict CSP in development.
    dev_schema = client.get("/openapi.json")
    assert dev_schema.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"

    # In production, /docs keeps the strict CSP too.
    monkeypatch.setattr(settings, "environment", "production")
    prod_docs = client.get("/docs")
    assert prod_docs.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"


def test_request_size_limit_and_consistent_error_responses():
    mini = FastAPI()
    register_error_handlers(mini)
    mini.add_middleware(RequestSizeLimitMiddleware, max_bytes=64)
    mini.add_middleware(SecurityHeadersMiddleware)

    @mini.post("/echo")
    def echo(payload: dict):
        return payload

    @mini.get("/boom")
    def boom():
        raise RuntimeError("sensitive-internal-trace-detail")

    client = TestClient(mini, raise_server_exceptions=False)

    too_big = client.post("/echo", json={"data": "x" * 100})
    assert too_big.status_code == 413
    assert too_big.json()["error"]["code"] == "request_too_large"
    assert too_big.headers["x-content-type-options"] == "nosniff"

    err = client.get("/boom")
    assert err.status_code == 500
    assert err.json()["error"] == {"code": "internal_error", "message": "Internal server error"}
    assert "sensitive-internal-trace-detail" not in err.text

    invalid = client.post("/echo", json=["not-a-dict"])
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "validation_error"
    # Validation response must not echo back raw input payloads.
    assert "not-a-dict" not in invalid.text


def test_sliding_window_rate_limiter():
    limiter = SlidingWindowRateLimiter(window_seconds=60)
    limiter.check("scope:ip-1", 2)
    limiter.check("scope:ip-1", 2)
    with pytest.raises(HTTPException) as exc:
        limiter.check("scope:ip-1", 2)
    assert exc.value.status_code == 429
    assert "Retry-After" in exc.value.headers


def test_backup_and_restore_scripts_enforce_encrypted_streaming():
    scripts_dir = Path(__file__).resolve().parents[1] / "scripts"
    backup = (scripts_dir / "backup_db.sh").read_text(encoding="utf-8")
    restore = (scripts_dir / "restore_db.sh").read_text(encoding="utf-8")
    smoke = (scripts_dir / "test_backup_restore.sh").read_text(encoding="utf-8")

    for content in (backup, restore, smoke):
        assert "umask 077" in content
        assert "-pass pass:" not in content
        assert "env:BACKUP_PASSPHRASE" in content
        assert "pbkdf2" in content
    assert "pg_dump" in backup
    assert "pg_restore" in restore
    assert "PGDMP" in smoke
