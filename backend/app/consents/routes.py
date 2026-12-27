from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.auth.dependencies import require_role, require_user
from app.consents.schemas import ConsentRead, ConsentRequest
from app.db.session import get_db
from app.models.consent import AccessGrant, Consent, ConsentStatus
from app.models.household import Household
from app.models.person import Person
from app.models.user import User, UserRole
from app.services.audit import record_audit


router = APIRouter(tags=["prototype consent workflow"])
FACILITY_STAFF = (UserRole.doctor, UserRole.hospital_admin)


def _facility(user: User) -> UUID:
    if user.facility_id is None:
        raise HTTPException(status_code=403, detail="Facility access denied")
    return user.facility_id


def _get_consent(db: Session, consent_id: UUID) -> Consent:
    consent = db.scalar(select(Consent).where(Consent.id == consent_id).with_for_update())
    if consent is None:
        raise HTTPException(status_code=404, detail="Consent request not found")
    return consent


@router.get("/api/v1/consents", response_model=list[ConsentRead])
def list_consents(
    direction: str = Query(default="all", pattern="^(incoming|outgoing|all)$"),
    status_filter: ConsentStatus | None = Query(default=None, alias="status"),
    user: User = Depends(require_role(*FACILITY_STAFF)),
    db: Session = Depends(get_db),
) -> list[ConsentRead]:
    """List cross-facility consent requests visible to the caller's facility."""
    facility_id = _facility(user)
    query = select(Consent)
    if direction == "incoming":
        query = query.where(Consent.source_facility_id == facility_id)
    elif direction == "outgoing":
        query = query.where(Consent.recipient_facility_id == facility_id)
    else:
        query = query.where(
            or_(
                Consent.source_facility_id == facility_id,
                Consent.recipient_facility_id == facility_id,
            )
        )
    if status_filter is not None:
        query = query.where(Consent.status == status_filter)
    rows = db.scalars(query.order_by(Consent.requested_at.desc(), Consent.id.desc())).all()
    return [ConsentRead.model_validate(row) for row in rows]


@router.post("/api/v1/consents", response_model=ConsentRead, status_code=status.HTTP_201_CREATED)
def request_consent(payload: ConsentRequest,
                    user: User = Depends(require_role(*FACILITY_STAFF)),
                    db: Session = Depends(get_db)) -> ConsentRead:
    recipient_id = _facility(user)
    person = db.get(Person, payload.person_id)
    if person is None:
        raise HTTPException(status_code=404, detail="Person not found")
    household = db.get(Household, person.household_id)
    source_id = household.primary_facility_id
    if recipient_id == source_id:
        raise HTTPException(status_code=409, detail="Consent is only needed for another facility")
    consent = Consent(
        person_id=person.id, source_facility_id=source_id, recipient_facility_id=recipient_id,
        requested_by_id=user.id, purpose=payload.purpose,
        data_scope=sorted({scope.value for scope in payload.data_scope}), duration_days=payload.duration_days,
        consent_text_version=payload.consent_text_version, method=payload.method,
        status=ConsentStatus.requested,
    )
    db.add(consent)
    db.flush()
    record_audit(db, actor_id=user.id, action="consent.requested", resource_type="consent", resource_id=consent.id,
                 facility_id=recipient_id, result="requested")
    db.commit()
    db.refresh(consent)
    return ConsentRead.model_validate(consent)


@router.post("/api/v1/consents/{consent_id}/approve", response_model=ConsentRead)
def approve_consent(consent_id: UUID, user: User = Depends(require_role(*FACILITY_STAFF)),
                    db: Session = Depends(get_db)) -> ConsentRead:
    consent = _get_consent(db, consent_id)
    if _facility(user) != consent.source_facility_id:
        raise HTTPException(status_code=403, detail="Only the source facility can approve this request")
    if consent.status != ConsentStatus.requested:
        raise HTTPException(status_code=409, detail="Consent request is no longer pending")
    now = datetime.now(timezone.utc)
    consent.status = ConsentStatus.approved
    consent.decided_by_id = user.id
    consent.decided_at = now
    db.add(AccessGrant(
        consent_id=consent.id, person_id=consent.person_id,
        source_facility_id=consent.source_facility_id, recipient_facility_id=consent.recipient_facility_id,
        data_scope=consent.data_scope, starts_at=now,
        expires_at=now + timedelta(days=consent.duration_days),
    ))
    record_audit(db, actor_id=user.id, action="consent.approved", resource_type="consent", resource_id=consent.id,
                 facility_id=consent.source_facility_id, result="approved")
    db.commit()
    db.refresh(consent)
    return ConsentRead.model_validate(consent)


@router.post("/api/v1/consents/{consent_id}/reject", response_model=ConsentRead)
def reject_consent(consent_id: UUID,
                   user: User = Depends(require_role(*FACILITY_STAFF)),
                   db: Session = Depends(get_db)) -> ConsentRead:
    consent = _get_consent(db, consent_id)
    if _facility(user) != consent.source_facility_id:
        raise HTTPException(status_code=403, detail="Only the source facility can reject this request")
    if consent.status != ConsentStatus.requested:
        raise HTTPException(status_code=409, detail="Consent request is no longer pending")
    consent.status = ConsentStatus.rejected
    consent.decided_by_id = user.id
    consent.decided_at = datetime.now(timezone.utc)
    record_audit(db, actor_id=user.id, action="consent.rejected", resource_type="consent", resource_id=consent.id,
                 facility_id=consent.source_facility_id, result="rejected")
    db.commit()
    db.refresh(consent)
    return ConsentRead.model_validate(consent)


@router.post("/api/v1/consents/{consent_id}/revoke", response_model=ConsentRead)
def revoke_consent(consent_id: UUID,
                   user: User = Depends(require_role(*FACILITY_STAFF)),
                   db: Session = Depends(get_db)) -> ConsentRead:
    consent = _get_consent(db, consent_id)
    if _facility(user) not in {consent.source_facility_id, consent.recipient_facility_id}:
        raise HTTPException(status_code=403, detail="Facility access denied")
    if consent.status != ConsentStatus.approved:
        raise HTTPException(status_code=409, detail="Only an approved consent can be revoked")
    now = datetime.now(timezone.utc)
    consent.status = ConsentStatus.revoked
    consent.decided_by_id = user.id
    consent.decided_at = now
    grant = db.scalar(select(AccessGrant).where(AccessGrant.consent_id == consent.id).with_for_update())
    if grant is not None:
        grant.revoked_at = now
    record_audit(db, actor_id=user.id, action="consent.revoked", resource_type="consent", resource_id=consent.id,
                 facility_id=user.facility_id, result="revoked")
    db.commit()
    db.refresh(consent)
    return ConsentRead.model_validate(consent)
