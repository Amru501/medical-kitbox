from typing import Protocol
import hashlib
import hmac
from uuid import UUID

from app.config import settings


class EmailSender(Protocol):
    def send_verification_code(self, *, recipient: str, code: str) -> None: ...


class ConsoleEmailSender:
    """Development sender that prints the code but never the recipient address."""

    def send_verification_code(self, *, recipient: str, code: str) -> None:
        del recipient
        print(f"[development email] Verification code: {code}")


def get_email_sender() -> EmailSender:
    if settings.environment.casefold() != "development":
        raise RuntimeError("No non-development EmailSender is configured")
    return ConsoleEmailSender()


def hash_verification_code(person_id: UUID, code: str) -> str:
    secret = settings.auth_signing_secret.encode("utf-8")
    if len(secret) < 32 or settings.auth_signing_secret.startswith("replace-with-"):
        raise RuntimeError("AUTH_SIGNING_SECRET must be set to a random value of at least 32 characters")
    message = f"email-verification:{person_id}:{code}".encode("utf-8")
    return hmac.new(secret, message, hashlib.sha256).hexdigest()
