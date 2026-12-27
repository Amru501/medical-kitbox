import base64
import binascii
import hashlib
import hmac
import json
import secrets
import threading
import time
from uuid import UUID

from app.config import settings

MAGIC_LINK_TTL_SECONDS = 600
_consumed_nonces: dict[str, int] = {}
_nonce_lock = threading.Lock()


def _secret() -> bytes:
    secret = settings.auth_signing_secret.encode("utf-8")
    if len(secret) < 32 or settings.auth_signing_secret.startswith("replace-with-"):
        raise RuntimeError("AUTH_SIGNING_SECRET must be set to at least 32 characters")
    return secret


def _encode(value: dict) -> str:
    raw = json.dumps(value, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _sign_jwt(payload: dict) -> str:
    header = _encode({"alg": "HS256", "typ": "JWT"})
    body = _encode(payload)
    sig = hmac.new(_secret(), f"{header}.{body}".encode("ascii"), hashlib.sha256).digest()
    return f"{header}.{body}.{base64.urlsafe_b64encode(sig).rstrip(b'=').decode('ascii')}"


def _decode_jwt(token: str) -> dict:
    try:
        header_part, payload_part, sig_part = token.split(".")
        supplied = base64.urlsafe_b64decode(sig_part + "=" * (-len(sig_part) % 4))
        expected = hmac.new(_secret(), f"{header_part}.{payload_part}".encode("ascii"), hashlib.sha256).digest()
        if not hmac.compare_digest(supplied, expected):
            raise ValueError("Invalid token signature")
        header = json.loads(base64.urlsafe_b64decode(header_part + "=" * (-len(header_part) % 4)))
        if header != {"alg": "HS256", "typ": "JWT"}:
            raise ValueError("Unsupported token algorithm")
        payload = json.loads(base64.urlsafe_b64decode(payload_part + "=" * (-len(payload_part) % 4)))
        if not isinstance(payload.get("exp"), int) or payload["exp"] <= int(time.time()):
            raise ValueError("Expired token")
        return payload
    except (ValueError, TypeError, KeyError, AttributeError, binascii.Error, json.JSONDecodeError, UnicodeError) as exc:
        raise ValueError("Invalid token") from exc


def create_patient_access_token(head_person_id: UUID, household_id: UUID) -> str:
    now = int(time.time())
    return _sign_jwt({
        "typ": "patient_access",
        "role": "patient",
        "sub": str(head_person_id),
        "hh": str(household_id),
        "iat": now,
        "exp": now + settings.patient_session_ttl_seconds,
    })


def decode_patient_access_token(token: str) -> tuple[UUID, UUID]:
    payload = _decode_jwt(token)
    if payload.get("typ") != "patient_access" or payload.get("role") != "patient":
        raise ValueError("Invalid patient token")
    return UUID(payload["sub"]), UUID(payload["hh"])


def create_email_link_token(head_person_id: UUID, household_id: UUID) -> str:
    now = int(time.time())
    return _sign_jwt({
        "typ": "patient_email_link",
        "sub": str(head_person_id),
        "hh": str(household_id),
        "jti": secrets.token_urlsafe(16),
        "iat": now,
        "exp": now + MAGIC_LINK_TTL_SECONDS,
    })


def consume_email_link_token(token: str) -> tuple[UUID, UUID]:
    """Verify and mark an email-link token single-use.

    Note: for multi-instance production deployments, persist consumed JTIs in PostgreSQL or Redis.
    """
    payload = _decode_jwt(token)
    if payload.get("typ") != "patient_email_link":
        raise ValueError("Invalid email link token")
    jti = payload.get("jti")
    exp = payload.get("exp")
    if not isinstance(jti, str) or not isinstance(exp, int):
        raise ValueError("Invalid email link token")
    now = int(time.time())
    with _nonce_lock:
        expired = [key for key, value in _consumed_nonces.items() if value <= now]
        for key in expired:
            del _consumed_nonces[key]
        if jti in _consumed_nonces:
            raise ValueError("Email link already used")
        _consumed_nonces[jti] = exp
    return UUID(payload["sub"]), UUID(payload["hh"])
