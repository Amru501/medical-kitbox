import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote
from uuid import UUID

from cryptography.fernet import Fernet

from app.config import settings
from app.models.user import UserRole

MFA_ROLES = {UserRole.doctor, UserRole.hospital_admin}
TOTP_STEP_SECONDS = 30
TOTP_DIGITS = 6
TOTP_ISSUER = "Smart Medical Kitbox"


def _fernet() -> Fernet:
    if settings.totp_encryption_key:
        raw_key = settings.totp_encryption_key.encode("utf-8")
        return Fernet(raw_key)
    secret = settings.auth_signing_secret.encode("utf-8")
    if len(secret) < 32 or settings.auth_signing_secret.startswith("replace-with-"):
        raise RuntimeError("AUTH_SIGNING_SECRET or TOTP_ENCRYPTION_KEY must be configured")
    derived = hashlib.sha256(b"totp-secret-encryption:" + secret).digest()
    return Fernet(base64.urlsafe_b64encode(derived))


def generate_totp_secret() -> str:
    """Return a 160-bit Base32 TOTP secret without padding."""
    return base64.b32encode(secrets.token_bytes(20)).rstrip(b"=").decode("ascii")


def encrypt_totp_secret(secret: str) -> str:
    return _fernet().encrypt(secret.encode("ascii")).decode("ascii")


def decrypt_totp_secret(encrypted: str) -> str:
    return _fernet().decrypt(encrypted.encode("ascii")).decode("ascii")


def totp_provisioning_uri(secret: str, *, user_id: UUID, issuer: str = TOTP_ISSUER) -> str:
    """Build an otpauth URI using the opaque user UUID (no email in URI)."""
    label = quote(f"{issuer}:{user_id}", safe=":")
    return (
        f"otpauth://totp/{label}?secret={secret}"
        f"&issuer={quote(issuer)}&algorithm=SHA1&digits={TOTP_DIGITS}&period={TOTP_STEP_SECONDS}"
    )


def compute_totp(
    secret: str,
    *,
    for_time: float | None = None,
    step: int = TOTP_STEP_SECONDS,
    digits: int = TOTP_DIGITS,
) -> str:
    """Compute an RFC 6238 TOTP code (HMAC-SHA1)."""
    timestamp = time.time() if for_time is None else for_time
    counter = int(timestamp // step)
    padded = secret.upper() + "=" * (-len(secret) % 8)
    key = base64.b32decode(padded, casefold=True)
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (10**digits)
    return str(code_int).zfill(digits)


def verify_totp(
    secret: str,
    code: str,
    *,
    for_time: float | None = None,
    window: int = 1,
) -> bool:
    if not code or len(code) != TOTP_DIGITS or not code.isdigit():
        return False
    timestamp = time.time() if for_time is None else for_time
    matched = False
    for delta in range(-window, window + 1):
        expected = compute_totp(secret, for_time=timestamp + delta * TOTP_STEP_SECONDS)
        if hmac.compare_digest(expected, code):
            matched = True
    return matched
