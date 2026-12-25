import base64
import binascii
import hashlib
import hmac
import json
import secrets
import time
from uuid import UUID

from app.config import settings


def _secret() -> bytes:
    secret = settings.auth_signing_secret.encode("utf-8")
    if len(secret) < 32 or settings.auth_signing_secret.startswith("replace-with-"):
        raise RuntimeError("AUTH_SIGNING_SECRET must be set to at least 32 characters")
    return secret


def _encode_part(value: dict) -> str:
    raw = json.dumps(value, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def create_access_token(
    user_id: UUID, session_id: UUID, *, expires_in: int | None = None
) -> str:
    now = int(time.time())
    lifetime = settings.access_token_ttl_seconds if expires_in is None else expires_in
    header = _encode_part({"alg": "HS256", "typ": "JWT"})
    payload = _encode_part(
        {"sub": str(user_id), "sid": str(session_id), "iat": now, "exp": now + lifetime}
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    signature = hmac.new(_secret(), signing_input, hashlib.sha256).digest()
    encoded_signature = base64.urlsafe_b64encode(signature).rstrip(b"=").decode("ascii")
    return f"{header}.{payload}.{encoded_signature}"


def decode_access_token(token: str) -> tuple[UUID, UUID]:
    try:
        header_part, payload_part, signature_part = token.split(".")
        signing_input = f"{header_part}.{payload_part}".encode("ascii")
        supplied_signature = base64.urlsafe_b64decode(signature_part + "=" * (-len(signature_part) % 4))
        expected_signature = hmac.new(_secret(), signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(supplied_signature, expected_signature):
            raise ValueError("Invalid token signature")
        header = json.loads(base64.urlsafe_b64decode(header_part + "=" * (-len(header_part) % 4)))
        payload = json.loads(base64.urlsafe_b64decode(payload_part + "=" * (-len(payload_part) % 4)))
        if header != {"alg": "HS256", "typ": "JWT"}:
            raise ValueError("Unsupported token algorithm")
        if not isinstance(payload.get("exp"), int) or payload["exp"] <= int(time.time()):
            raise ValueError("Expired token")
        if not isinstance(payload.get("sub"), str) or not isinstance(payload.get("sid"), str):
            raise ValueError("Invalid token subject or session")
        return UUID(payload["sub"]), UUID(payload["sid"])
    except (ValueError, TypeError, KeyError, AttributeError, binascii.Error, json.JSONDecodeError, UnicodeError) as exc:
        raise ValueError("Invalid access token") from exc


def create_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
