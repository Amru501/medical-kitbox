from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.audit.schemas import AuditLogItem, AuditLogPage
from app.auth.dependencies import require_role
from app.db.session import get_db
from app.models.audit_log import AuditLog
from app.models.user import User, UserRole
from app.services.audit import record_audit


router = APIRouter(tags=["audit"])


@router.get("/api/v1/audit-logs", response_model=AuditLogPage)
def list_audit_logs(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(require_role(UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> AuditLogPage:
    if user.facility_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Facility access denied")

    record_audit(
        db,
        actor_id=user.id,
        action="audit.read",
        resource_type="audit_log",
        resource_id=None,
        facility_id=user.facility_id,
        result="success",
    )
    db.commit()
    facility_filter = AuditLog.facility_id == user.facility_id
    total = db.scalar(select(func.count()).select_from(AuditLog).where(facility_filter)) or 0
    rows = db.scalars(
        select(AuditLog)
        .where(facility_filter)
        .order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    return AuditLogPage(
        items=[AuditLogItem.model_validate(row) for row in rows],
        total=total,
        offset=offset,
        limit=limit,
    )
