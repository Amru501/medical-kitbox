from collections.abc import Callable
from email.message import EmailMessage
import hashlib
import hmac
import time
from typing import Protocol
from uuid import UUID

from app.config import settings


class EmailSender(Protocol):
    def send_verification_code(self, *, recipient: str, code: str) -> None: ...
    def send_report(
        self,
        *,
        recipient: str,
        subject: str,
        body: str,
        filename: str,
        pdf_bytes: bytes,
    ) -> None: ...
    def send_patient_login_link(self, *, recipient: str, link: str) -> None: ...


class ConsoleEmailSender:
    """Development sender that never prints recipient addresses, names, or passwords."""

    def send_verification_code(self, *, recipient: str, code: str) -> None:
        del recipient
        print(f"[development email] Verification code: {code}")

    def send_report(
        self,
        *,
        recipient: str,
        subject: str,
        body: str,
        filename: str,
        pdf_bytes: bytes,
    ) -> None:
        del recipient, subject, body
        print(f"[development email] Sent report attachment {filename} ({len(pdf_bytes)} bytes)")

    def send_patient_login_link(self, *, recipient: str, link: str) -> None:
        del recipient
        print(f"[development email] Patient sign-in link: {link}")


class SESEmailSender:
    """Amazon SES sender configured via EMAIL_BACKEND=ses, AWS_REGION, and SES_SENDER_EMAIL."""

    def __init__(self, *, sender_email: str, region_name: str, client=None) -> None:
        self._sender_email = sender_email
        self._region_name = region_name
        self._client = client

    def _ses_client(self):
        if self._client is None:
            import boto3  # Lazy import so development/tests do not require boto3.

            self._client = boto3.client("ses", region_name=self._region_name)
        return self._client

    def send_verification_code(self, *, recipient: str, code: str) -> None:
        message = EmailMessage()
        message["From"] = self._sender_email
        message["To"] = recipient
        message["Subject"] = "Verification code"
        message.set_content(f"Your verification code is: {code}")
        self._ses_client().send_raw_email(
            Source=self._sender_email,
            Destinations=[recipient],
            RawMessage={"Data": message.as_bytes()},
        )

    def send_report(
        self,
        *,
        recipient: str,
        subject: str,
        body: str,
        filename: str,
        pdf_bytes: bytes,
    ) -> None:
        message = EmailMessage()
        message["From"] = self._sender_email
        message["To"] = recipient
        message["Subject"] = subject
        message.set_content(body)
        message.add_attachment(
            pdf_bytes,
            maintype="application",
            subtype="pdf",
            filename=filename,
        )
        self._ses_client().send_raw_email(
            Source=self._sender_email,
            Destinations=[recipient],
            RawMessage={"Data": message.as_bytes()},
        )

    def send_patient_login_link(self, *, recipient: str, link: str) -> None:
        message = EmailMessage()
        message["From"] = self._sender_email
        message["To"] = recipient
        message["Subject"] = "Your sign-in link"
        message.set_content(
            "Use this one-time link to open your family health records. "
            "It expires in 10 minutes.\n\n"
            f"{link}\n\n"
            "If you did not ask for this link, you can ignore this email."
        )
        self._ses_client().send_raw_email(
            Source=self._sender_email,
            Destinations=[recipient],
            RawMessage={"Data": message.as_bytes()},
        )


def send_report_with_retry(
    sender: EmailSender,
    *,
    recipient: str,
    subject: str,
    body: str,
    filename: str,
    pdf_bytes: bytes,
    max_attempts: int = 3,
    backoff_seconds: float = 0.5,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> int:
    """Send an encrypted report PDF with bounded retry. Returns number of attempts used."""
    if max_attempts < 1:
        raise ValueError("max_attempts must be at least 1")
    last_error: Exception | None = None
    for attempt in range(1, max_attempts + 1):
        try:
            sender.send_report(
                recipient=recipient,
                subject=subject,
                body=body,
                filename=filename,
                pdf_bytes=pdf_bytes,
            )
            return attempt
        except Exception as exc:
            last_error = exc
            if attempt < max_attempts and backoff_seconds > 0:
                sleep_fn(backoff_seconds * (2 ** (attempt - 1)))
    assert last_error is not None
    raise last_error


def get_email_sender() -> EmailSender:
    backend = settings.email_backend.casefold()
    if backend == "ses":
        if not settings.ses_sender_email or not settings.aws_region:
            raise RuntimeError("SES_SENDER_EMAIL and AWS_REGION must be configured for EMAIL_BACKEND=ses")
        return SESEmailSender(
            sender_email=settings.ses_sender_email,
            region_name=settings.aws_region,
        )
    if backend == "console" and settings.environment.casefold() == "development":
        return ConsoleEmailSender()
    raise RuntimeError("No non-development EmailSender is configured")


def hash_verification_code(person_id: UUID, code: str) -> str:
    secret = settings.auth_signing_secret.encode("utf-8")
    if len(secret) < 32 or settings.auth_signing_secret.startswith("replace-with-"):
        raise RuntimeError("AUTH_SIGNING_SECRET must be set to a random value of at least 32 characters")
    message = f"email-verification:{person_id}:{code}".encode("utf-8")
    return hmac.new(secret, message, hashlib.sha256).hexdigest()
