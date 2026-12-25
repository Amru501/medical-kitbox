from datetime import datetime, timedelta, timezone
import secrets
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.dependencies import require_role, require_user
from app.db.session import get_db
from app.households.access import require_assigned_worker, require_household_scope
from app.households.schemas import (
    EmailVerificationCodeInput,
    HouseholdConsent,
    HouseholdCreate,
    HouseholdDetail,
    HouseholdPage,
    HouseholdSummary,
    MessageResponse,
    PersonCreate,
    PersonPatch,
    PersonRead,
    PersonStatusChange,
    SetHouseholdHead,
)
from app.models.email_verification import EmailVerificationCode
from app.models.household import Household
from app.models.household_assignment import HouseholdAssignment
from app.models.person import Person, PersonStatus
from app.models.user import User, UserRole
from app.services.audit import record_audit
from app.services.email import EmailSender, get_email_sender, hash_verification_code


router = APIRouter(tags=["households and people"])
EMAIL_REQUEST_COOLDOWN = timedelta(seconds=60)
EMAIL_CODE_TTL = timedelta(minutes=10)
EMAIL_CODE_MAX_ATTEMPTS = 5


def _person_for_worker(db: Session, person_id: UUID, user: User) -> tuple[Person, Household]:
    person = db.scalar(select(Person).where(Person.id == person_id).with_for_update())
    if person is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found")
    household = require_assigned_worker(db, person.household_id, user)
    return person, household


@router.post("/api/v1/households", response_model=HouseholdSummary, status_code=status.HTTP_201_CREATED)
def create_household(
    payload: HouseholdCreate,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> HouseholdSummary:
    if user.facility_id is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Worker has no facility")
    household = Household(
        house_name=payload.house_name,
        building_number=payload.building_number,
        village_or_ward=payload.village_or_ward,
        primary_facility_id=user.facility_id,
    )
    db.add(household)
    db.flush()
    db.add(HouseholdAssignment(household_id=household.id, worker_id=user.id, active=True))
    record_audit(
        db,
        actor_id=user.id,
        action="household.create",
        resource_type="household",
        resource_id=household.id,
        facility_id=user.facility_id,
        result="success",
    )
    db.commit()
    db.refresh(household)
    return HouseholdSummary.model_validate(household)


@router.get("/api/v1/households", response_model=HouseholdPage)
def list_households(
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
) -> HouseholdPage:
    query = select(Household)
    if user.role == UserRole.worker:
        query = query.join(
            HouseholdAssignment,
            (HouseholdAssignment.household_id == Household.id)
            & (HouseholdAssignment.worker_id == user.id)
            & HouseholdAssignment.active.is_(True),
        )
        if user.facility_id is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Worker has no facility")
        query = query.where(Household.primary_facility_id == user.facility_id)
    elif user.role in {UserRole.doctor, UserRole.hospital_admin}:
        if user.facility_id is None:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Facility access denied")
        query = query.where(Household.primary_facility_id == user.facility_id)
    else:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Household access denied")

    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(
        query.order_by(Household.created_at.desc(), Household.id.desc()).offset(offset).limit(limit)
    ).all()
    return HouseholdPage(
        items=[HouseholdSummary.model_validate(row) for row in rows],
        total=total,
        offset=offset,
        limit=limit,
    )


@router.get("/api/v1/households/{household_id}", response_model=HouseholdDetail)
def get_household(
    household_id: UUID,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
) -> HouseholdDetail:
    household = require_household_scope(db, household_id, user)
    people = db.scalars(
        select(Person)
        .where(Person.household_id == household.id)
        .order_by(Person.created_at.asc(), Person.id.asc())
    ).all()
    for person in people:
        record_audit(
            db,
            actor_id=user.id,
            action="person.view",
            resource_type="person",
            resource_id=person.id,
            facility_id=household.primary_facility_id,
            result="success",
        )
    if people:
        db.commit()
    return HouseholdDetail(
        **HouseholdSummary.model_validate(household).model_dump(),
        people=[PersonRead.model_validate(person) for person in people],
    )


@router.post(
    "/api/v1/households/{household_id}/people",
    response_model=PersonRead,
    status_code=status.HTTP_201_CREATED,
)
def create_person(
    household_id: UUID,
    payload: PersonCreate,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> PersonRead:
    household = require_assigned_worker(db, household_id, user)
    person = Person(household_id=household.id, **payload.model_dump())
    db.add(person)
    db.flush()
    record_audit(
        db,
        actor_id=user.id,
        action="person.create",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()
    db.refresh(person)
    return PersonRead.model_validate(person)


@router.patch("/api/v1/people/{person_id}", response_model=PersonRead)
def update_person(
    person_id: UUID,
    payload: PersonPatch,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> PersonRead:
    person, household = _person_for_worker(db, person_id, user)
    updates = payload.model_dump(exclude_unset=True)
    email_changed = "email" in updates and updates["email"] != person.email
    for field, value in updates.items():
        setattr(person, field, value)
    if email_changed:
        person.email_verified_at = None
        if household.head_person_id == person.id:
            household.head_person_id = None
            record_audit(
                db,
                actor_id=user.id,
                action="household.head_changed",
                resource_type="household",
                resource_id=household.id,
                facility_id=household.primary_facility_id,
                result="cleared_unverified_email",
            )
        pending_codes = db.scalars(
            select(EmailVerificationCode).where(
                EmailVerificationCode.person_id == person.id,
                EmailVerificationCode.consumed_at.is_(None),
            )
        ).all()
        for code in pending_codes:
            code.consumed_at = datetime.now(timezone.utc)
    record_audit(
        db,
        actor_id=user.id,
        action="person.update",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()
    db.refresh(person)
    return PersonRead.model_validate(person)


@router.post("/api/v1/people/{person_id}/status", response_model=PersonRead)
def change_person_status(
    person_id: UUID,
    payload: PersonStatusChange,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> PersonRead:
    person, household = _person_for_worker(db, person_id, user)
    person.status = PersonStatus(payload.status)
    person.status_date = payload.status_date
    record_audit(
        db,
        actor_id=user.id,
        action="person.status_changed",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result=payload.status,
    )
    db.commit()
    db.refresh(person)
    return PersonRead.model_validate(person)


@router.post("/api/v1/households/{household_id}/head", response_model=HouseholdSummary)
def set_household_head(
    household_id: UUID,
    payload: SetHouseholdHead,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> HouseholdSummary:
    household = require_assigned_worker(db, household_id, user)
    person = db.get(Person, payload.person_id)
    if person is None or person.household_id != household.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found in household")
    if person.email is None or person.email_verified_at is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Head email must be verified first")
    if person.status != PersonStatus.active:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Only an active person can be head")

    household.head_person_id = person.id
    record_audit(
        db,
        actor_id=user.id,
        action="person.view",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    record_audit(
        db,
        actor_id=user.id,
        action="household.head_changed",
        resource_type="household",
        resource_id=household.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()
    db.refresh(household)
    return HouseholdSummary.model_validate(household)


@router.post("/api/v1/households/{household_id}/consent", response_model=HouseholdSummary)
def record_household_consent(
    household_id: UUID,
    payload: HouseholdConsent,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> HouseholdSummary:
    household = require_assigned_worker(db, household_id, user)
    person_ids = [item.person_id for item in payload.adult_visibility]
    if len(person_ids) != len(set(person_ids)):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Duplicate person IDs")
    people = db.scalars(select(Person).where(Person.id.in_(person_ids))).all() if person_ids else []
    person_by_id = {person.id: person for person in people}
    if any(person_id not in person_by_id or person_by_id[person_id].household_id != household.id for person_id in person_ids):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found in household")

    household.consent_recorded_at = datetime.now(timezone.utc) if payload.consent_given else None
    for item in payload.adult_visibility:
        person = person_by_id[item.person_id]
        person.visible_to_head = item.visible_to_head if payload.consent_given else False
        record_audit(
            db,
            actor_id=user.id,
            action="person.visibility_consent_updated",
            resource_type="person",
            resource_id=person.id,
            facility_id=household.primary_facility_id,
            result="visible_to_head" if person.visible_to_head else "hidden_from_head",
        )
    record_audit(
        db,
        actor_id=user.id,
        action="household.consent_recorded",
        resource_type="household",
        resource_id=household.id,
        facility_id=household.primary_facility_id,
        result="granted" if payload.consent_given else "withdrawn",
    )
    db.commit()
    db.refresh(household)
    return HouseholdSummary.model_validate(household)


@router.post(
    "/api/v1/people/{person_id}/email/request-verification",
    response_model=MessageResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def request_email_verification(
    person_id: UUID,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
    email_sender: EmailSender = Depends(get_email_sender),
) -> MessageResponse:
    person, household = _person_for_worker(db, person_id, user)
    if person.email is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Person has no email address")
    now = datetime.now(timezone.utc)
    latest = db.scalar(
        select(EmailVerificationCode)
        .where(EmailVerificationCode.person_id == person.id)
        .order_by(EmailVerificationCode.created_at.desc())
        .limit(1)
        .with_for_update()
    )
    if latest is not None:
        created_at = latest.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        if now - created_at < EMAIL_REQUEST_COOLDOWN:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Please wait before requesting another code")

    pending_codes = db.scalars(
        select(EmailVerificationCode).where(
            EmailVerificationCode.person_id == person.id,
            EmailVerificationCode.consumed_at.is_(None),
        )
    ).all()
    for pending in pending_codes:
        pending.consumed_at = now

    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(
        EmailVerificationCode(
            person_id=person.id,
            code_hash=hash_verification_code(person.id, code),
            expires_at=now + EMAIL_CODE_TTL,
        )
    )
    record_audit(
        db,
        actor_id=user.id,
        action="person.email_verification_requested",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result="requested",
    )
    db.commit()
    email_sender.send_verification_code(recipient=person.email, code=code)
    return MessageResponse(status="sent")


@router.post("/api/v1/people/{person_id}/email/verify", response_model=MessageResponse)
def verify_person_email(
    person_id: UUID,
    payload: EmailVerificationCodeInput,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> MessageResponse:
    person, household = _person_for_worker(db, person_id, user)
    if person.email is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Person has no email address")
    code_row = db.scalar(
        select(EmailVerificationCode)
        .where(
            EmailVerificationCode.person_id == person.id,
            EmailVerificationCode.consumed_at.is_(None),
        )
        .order_by(EmailVerificationCode.created_at.desc())
        .limit(1)
        .with_for_update()
    )
    now = datetime.now(timezone.utc)
    if code_row is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired verification code")
    expires_at = code_row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        code_row.consumed_at = now
        record_audit(
            db,
            actor_id=user.id,
            action="person.email_verification_failed",
            resource_type="person",
            resource_id=person.id,
            facility_id=household.primary_facility_id,
            result="expired",
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired verification code")

    if not secrets.compare_digest(code_row.code_hash, hash_verification_code(person.id, payload.code)):
        code_row.failed_attempts += 1
        if code_row.failed_attempts >= EMAIL_CODE_MAX_ATTEMPTS:
            code_row.consumed_at = now
        record_audit(
            db,
            actor_id=user.id,
            action="person.email_verification_failed",
            resource_type="person",
            resource_id=person.id,
            facility_id=household.primary_facility_id,
            result="failure",
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired verification code")

    code_row.consumed_at = now
    person.email_verified_at = now
    record_audit(
        db,
        actor_id=user.id,
        action="person.update",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    record_audit(
        db,
        actor_id=user.id,
        action="person.email_verified",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()
    return MessageResponse(status="verified")
