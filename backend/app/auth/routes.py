from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
import math
import threading
import time
from uuid import UUID

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import require_role, require_user
from app.auth.schemas import (
    LoginRequest,
    LogoutRequest,
    MfaEnableRequest,
    MfaSetupResponse,
    MfaStatusResponse,
    RefreshRequest,
    TokenResponse,
)
from app.auth.tokens import (
    create_access_token,
    create_refresh_token,
    hash_refresh_token,
)
from app.auth.totp import (
    MFA_ROLES,
    decrypt_totp_secret,
    encrypt_totp_secret,
    generate_totp_secret,
    totp_provisioning_uri,
    verify_totp,
)
from app.config import settings
from app.db.session import get_db
from app.models.refresh_token import RefreshToken
from app.models.user import User, UserRole
from app.security import enforce_sensitive_rate_limit
from app.services.audit import record_audit


router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
password_hasher = PasswordHasher(type=Type.ID)
LOCKOUT_DURATION = timedelta(minutes=15)
RATE_WINDOW_SECONDS = 60
_login_attempts: dict[str, deque[float]] = defaultdict(deque)
_login_attempts_lock = threading.Lock()


def _enforce_ip_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    with _login_attempts_lock:
        attempts = _login_attempts[client_ip]
        while attempts and attempts[0] <= now - RATE_WINDOW_SECONDS:
            attempts.popleft()
        if len(attempts) >= settings.login_rate_limit_per_minute:
            retry_after = max(1, math.ceil(attempts[0] + RATE_WINDOW_SECONDS - now))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many login attempts",
                headers={"Retry-After": str(retry_after)},
            )
        attempts.append(now)


def _new_refresh_token(db: Session, user_id: UUID) -> tuple[str, RefreshToken]:
    raw_token = create_refresh_token()
    stored_token = RefreshToken(
        user_id=user_id,
        token_hash=hash_refresh_token(raw_token),
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_ttl_days),
    )
    db.add(stored_token)
    db.flush()
    return raw_token, stored_token


def _token_response(db: Session, user_id: UUID) -> TokenResponse:
    raw_refresh_token, stored_refresh_token = _new_refresh_token(db, user_id)
    return TokenResponse(
        access_token=create_access_token(user_id, stored_refresh_token.id),
        expires_in=settings.access_token_ttl_seconds,
        refresh_token=raw_refresh_token,
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    client_ip = request.client.host if request.client else "unknown"
    try:
        _enforce_ip_rate_limit(client_ip)
    except HTTPException:
        record_audit(
            db,
            actor_id=None,
            action="auth.login_failure",
            resource_type="user",
            resource_id=None,
            facility_id=None,
            result="failure",
            metadata={"reason": "rate_limited"},
        )
        db.commit()
        raise
    user = db.scalar(select(User).where(User.email == payload.email.casefold()).with_for_update())
    now = datetime.now(timezone.utc)

    if user is None:
        # Keep unknown-account failures close to the cost of an Argon2id verification.
        password_hasher.hash(payload.password)
        record_audit(
            db,
            actor_id=None,
            action="auth.login_failure",
            resource_type="user",
            resource_id=None,
            facility_id=None,
            result="failure",
            metadata={"reason": "invalid_credentials"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    if user.locked_until is not None:
        locked_until = user.locked_until
        if locked_until.tzinfo is None:
            locked_until = locked_until.replace(tzinfo=timezone.utc)
        if locked_until > now:
            record_audit(
                db,
                actor_id=user.id,
                action="auth.login_failure",
                resource_type="user",
                resource_id=user.id,
                facility_id=user.facility_id,
                result="failure",
                metadata={"reason": "account_locked"},
            )
            record_audit(
                db,
                actor_id=user.id,
                action="auth.lockout",
                resource_type="user",
                resource_id=user.id,
                facility_id=user.facility_id,
                result="locked",
                metadata={"reason": "account_locked", "lockout_minutes": 15},
            )
            db.commit()
            raise HTTPException(status_code=status.HTTP_423_LOCKED, detail="Account temporarily locked")
        user.locked_until = None
        user.failed_login_attempts = 0

    try:
        password_valid = password_hasher.verify(user.password_hash, payload.password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        password_valid = False

    if not password_valid:
        user.failed_login_attempts += 1
        record_audit(
            db,
            actor_id=user.id,
            action="auth.login_failure",
            resource_type="user",
            resource_id=user.id,
            facility_id=user.facility_id,
            result="failure",
            metadata={"reason": "invalid_credentials"},
        )
        if user.failed_login_attempts >= 5:
            user.locked_until = now + LOCKOUT_DURATION
            record_audit(
                db,
                actor_id=user.id,
                action="auth.lockout",
                resource_type="user",
                resource_id=user.id,
                facility_id=user.facility_id,
                result="locked",
                metadata={"reason": "account_locked", "lockout_minutes": 15},
            )
        db.commit()
        if user.locked_until is not None:
            raise HTTPException(status_code=status.HTTP_423_LOCKED, detail="Account temporarily locked")
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    if not user.is_active:
        record_audit(
            db,
            actor_id=user.id,
            action="auth.login_failure",
            resource_type="user",
            resource_id=user.id,
            facility_id=user.facility_id,
            result="failure",
            metadata={"reason": "account_inactive"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    if user.role in MFA_ROLES:
        if user.totp_enabled and user.totp_secret_encrypted:
            if not payload.totp_code:
                record_audit(
                    db,
                    actor_id=user.id,
                    action="auth.mfa_required",
                    resource_type="user",
                    resource_id=user.id,
                    facility_id=user.facility_id,
                    result="failure",
                    metadata={"reason": "mfa_required"},
                )
                db.commit()
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="MFA code required",
                )
            secret = decrypt_totp_secret(user.totp_secret_encrypted)
            if not verify_totp(secret, payload.totp_code):
                user.failed_login_attempts += 1
                record_audit(
                    db,
                    actor_id=user.id,
                    action="auth.mfa_failure",
                    resource_type="user",
                    resource_id=user.id,
                    facility_id=user.facility_id,
                    result="failure",
                    metadata={"reason": "invalid_mfa"},
                )
                if user.failed_login_attempts >= 5:
                    user.locked_until = now + LOCKOUT_DURATION
                    record_audit(
                        db,
                        actor_id=user.id,
                        action="auth.lockout",
                        resource_type="user",
                        resource_id=user.id,
                        facility_id=user.facility_id,
                        result="locked",
                        metadata={"reason": "account_locked", "lockout_minutes": 15},
                    )
                db.commit()
                if user.locked_until is not None:
                    raise HTTPException(
                        status_code=status.HTTP_423_LOCKED,
                        detail="Account temporarily locked",
                    )
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid MFA code",
                )
        elif settings.mfa_require_enrollment:
            record_audit(
                db,
                actor_id=user.id,
                action="auth.mfa_required",
                resource_type="user",
                resource_id=user.id,
                facility_id=user.facility_id,
                result="denied",
                metadata={"reason": "mfa_enrollment_required"},
            )
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="MFA enrollment required",
            )

    user.failed_login_attempts = 0
    user.locked_until = None
    result = _token_response(db, user.id)
    record_audit(
        db,
        actor_id=user.id,
        action="auth.login_success",
        resource_type="user",
        resource_id=user.id,
        facility_id=user.facility_id,
        result="success",
    )
    db.commit()
    return result


@router.post("/mfa/setup", response_model=MfaSetupResponse)
def setup_mfa(
    request: Request,
    user: User = Depends(require_role(UserRole.doctor, UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Create a pending encrypted TOTP secret for doctor or hospital_admin roles."""
    enforce_sensitive_rate_limit(request, "mfa_setup", limit=10)
    if user.totp_enabled:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="MFA is already enabled")
    secret = generate_totp_secret()
    user.totp_secret_encrypted = encrypt_totp_secret(secret)
    record_audit(
        db,
        actor_id=user.id,
        action="auth.mfa_setup",
        resource_type="user",
        resource_id=user.id,
        facility_id=user.facility_id,
        result="success",
    )
    db.commit()
    payload = MfaSetupResponse(
        secret=secret,
        provisioning_uri=totp_provisioning_uri(secret, user_id=user.id),
    )
    return JSONResponse(
        content=payload.model_dump(mode="json"),
        headers={"Cache-Control": "no-store"},
    )


@router.post("/mfa/enable", response_model=MfaStatusResponse)
def enable_mfa(
    payload: MfaEnableRequest,
    request: Request,
    user: User = Depends(require_role(UserRole.doctor, UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> MfaStatusResponse:
    """Verify a live TOTP code and enable mandatory MFA on the account."""
    enforce_sensitive_rate_limit(request, "mfa_enable", limit=10)
    if user.totp_enabled:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="MFA is already enabled")
    if not user.totp_secret_encrypted:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Run MFA setup first")
    secret = decrypt_totp_secret(user.totp_secret_encrypted)
    if not verify_totp(secret, payload.totp_code):
        record_audit(
            db,
            actor_id=user.id,
            action="auth.mfa_enable_failed",
            resource_type="user",
            resource_id=user.id,
            facility_id=user.facility_id,
            result="failure",
            metadata={"reason": "invalid_mfa"},
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid MFA code")
    user.totp_enabled = True
    record_audit(
        db,
        actor_id=user.id,
        action="auth.mfa_enabled",
        resource_type="user",
        resource_id=user.id,
        facility_id=user.facility_id,
        result="success",
    )
    db.commit()
    return MfaStatusResponse(totp_enabled=True)


@router.post("/refresh", response_model=TokenResponse)
def refresh(payload: RefreshRequest, request: Request, db: Session = Depends(get_db)) -> TokenResponse:
    enforce_sensitive_rate_limit(request, "auth_refresh")
    current = db.scalar(
        select(RefreshToken)
        .where(RefreshToken.token_hash == hash_refresh_token(payload.refresh_token))
        .with_for_update()
    )
    now = datetime.now(timezone.utc)
    if current is None or current.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")
    expires_at = current.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        current.revoked_at = now
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    user = db.get(User, current.user_id)
    if user is None or not user.is_active:
        current.revoked_at = now
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    result = _token_response(db, user.id)
    current.revoked_at = now
    current.replaced_by_id = db.scalar(
        select(RefreshToken.id).where(
            RefreshToken.user_id == user.id,
            RefreshToken.token_hash == hash_refresh_token(result.refresh_token),
        )
    )
    db.commit()
    return result


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    payload: LogoutRequest,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
) -> Response:
    token_row = db.scalar(
        select(RefreshToken).where(
            RefreshToken.token_hash == hash_refresh_token(payload.refresh_token),
            RefreshToken.user_id == user.id,
        )
    )
    token_revoked = token_row is not None and token_row.revoked_at is None
    if token_revoked:
        token_row.revoked_at = datetime.now(timezone.utc)
    record_audit(
        db,
        actor_id=user.id,
        action="auth.logout",
        resource_type="refresh_token",
        resource_id=token_row.id if token_row is not None else None,
        facility_id=user.facility_id,
        result="success",
        metadata={"token_revoked": token_revoked},
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
