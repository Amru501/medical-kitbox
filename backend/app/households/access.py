from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.household import Household
from app.models.household_assignment import HouseholdAssignment
from app.models.consent import AccessGrant, Consent, ConsentStatus
from app.models.person import Person
from app.models.user import User, UserRole


def require_household_scope(db: Session, household_id: UUID, user: User) -> Household:
    household = db.get(Household, household_id)
    if household is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Household not found")
    if user.role == UserRole.worker:
        assigned = db.scalar(
            select(HouseholdAssignment.id).where(
                HouseholdAssignment.household_id == household.id,
                HouseholdAssignment.worker_id == user.id,
                HouseholdAssignment.active.is_(True),
            )
        )
        if assigned is None or user.facility_id != household.primary_facility_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Household access denied")
    elif user.role in {UserRole.doctor, UserRole.hospital_admin}:
        if user.facility_id is None or user.facility_id != household.primary_facility_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Household access denied")
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Household access denied")
    return household


def require_assigned_worker(db: Session, household_id: UUID, user: User) -> Household:
    if user.role != UserRole.worker:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Worker role required")
    return require_household_scope(db, household_id, user)


def require_person_scope(db: Session, person_id: UUID, user: User, scope: str) -> tuple[Person, Household]:
    """Resolve a person only within local assignment/facility or a matching live grant."""
    person = db.get(Person, person_id)
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    household = db.get(Household, person.household_id)
    if user.role == UserRole.worker:
        return person, require_assigned_worker(db, household.id, user)
    if user.role not in {UserRole.doctor, UserRole.hospital_admin} or user.facility_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Person access denied")
    if user.facility_id == household.primary_facility_id:
        return person, household

    now = datetime.now(timezone.utc)
    grant = db.scalar(
        select(AccessGrant.id)
        .join(Consent, Consent.id == AccessGrant.consent_id)
        .where(
            AccessGrant.person_id == person.id,
            AccessGrant.source_facility_id == household.primary_facility_id,
            AccessGrant.recipient_facility_id == user.facility_id,
            AccessGrant.revoked_at.is_(None),
            AccessGrant.starts_at <= now,
            AccessGrant.expires_at > now,
            AccessGrant.data_scope.contains([scope]),
            Consent.status == ConsentStatus.approved,
        )
        .limit(1)
    )
    if grant is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No active consent grant for this scope")
    return person, household
