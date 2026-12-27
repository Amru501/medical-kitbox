import json
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.audit_log import AuditLog


_SAFE_REASONS = {
    "invalid_credentials",
    "account_inactive",
    "account_locked",
    "rate_limited",
    "email_unverified",
    "email_delivery_failed",
    "no_head_email",
    "mfa_required",
    "mfa_enrollment_required",
    "invalid_mfa",
}
_SAFE_METADATA_KEYS = {"reason", "lockout_minutes", "token_revoked"}


def _validated_metadata(metadata: dict | None) -> dict | None:
    if metadata is None:
        return None
    if not isinstance(metadata, dict) or set(metadata) - _SAFE_METADATA_KEYS:
        raise ValueError("Audit metadata contains unsupported fields")
    if "reason" in metadata and metadata["reason"] not in _SAFE_REASONS:
        raise ValueError("Audit metadata reason is not allowed")
    if "lockout_minutes" in metadata and metadata["lockout_minutes"] != 15:
        raise ValueError("Audit lockout duration is not allowed")
    if "token_revoked" in metadata and not isinstance(metadata["token_revoked"], bool):
        raise ValueError("Audit token status must be boolean")
    if len(json.dumps(metadata, separators=(",", ":")).encode("utf-8")) > 256:
        raise ValueError("Audit metadata is too large")
    return metadata


def record_audit(
    db: Session,
    *,
    actor_id: UUID | None,
    action: str,
    resource_type: str,
    resource_id: UUID | None,
    facility_id: UUID | None,
    result: str,
    metadata: dict | None = None,
) -> AuditLog:
    """Append an audit event containing only explicitly approved metadata."""
    entry = AuditLog(
        actor_id=actor_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        facility_id=facility_id,
        result=result,
        event_metadata=_validated_metadata(metadata),
    )
    db.add(entry)
    db.flush()
    return entry
