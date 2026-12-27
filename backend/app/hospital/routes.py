from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth.dependencies import require_role, require_user
from app.db.session import get_db
from app.households.access import require_assigned_worker, require_person_scope
from app.models.encounter import Encounter
from app.models.household import Household
from app.models.household_assignment import HouseholdAssignment
from app.models.observation import Observation, ObservationType
from app.models.person import Person
from app.models.review import Review, ReviewStatus
from app.models.user import User, UserRole
from app.models.visit import Visit
from app.models.visit_member import VisitMember
from app.services.audit import record_audit
from app.hospital.schemas import (
    DashboardCounts, HospitalVisitItem, HospitalVisitPage, ReviewInput, ReviewRead,
    TrendPoint, WorkerFollowUpItem,
)


router = APIRouter(tags=["hospital reviews and views"])


def _facility_id(user: User) -> UUID:
    if user.facility_id is None:
        raise HTTPException(status_code=403, detail="Facility access denied")
    return user.facility_id


def _audit_people_for_visit(db: Session, visit: Visit, user: User) -> None:
    person_ids = set(db.scalars(select(VisitMember.person_id).where(VisitMember.visit_id == visit.id)).all())
    person_ids.update(db.scalars(select(Encounter.person_id).where(Encounter.visit_id == visit.id)).all())
    for person_id in person_ids:
        record_audit(db, actor_id=user.id, action="person.view", resource_type="person", resource_id=person_id,
                     facility_id=visit.facility_id, result="success")


@router.post("/api/v1/visits/{visit_id}/review", response_model=ReviewRead)
def review_visit(visit_id: UUID, payload: ReviewInput,
                 user: User = Depends(require_role(UserRole.doctor)),
                 db: Session = Depends(get_db)) -> ReviewRead:
    visit = db.get(Visit, visit_id)
    if visit is None:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.facility_id != _facility_id(user):
        raise HTTPException(status_code=403, detail="Facility access denied")
    review = db.scalar(select(Review).where(Review.visit_id == visit.id).with_for_update())
    if review is None:
        review = Review(visit_id=visit.id, doctor_id=user.id)
        db.add(review)
    review.doctor_id = user.id
    review.status = payload.status
    review.note = payload.note
    review.follow_up_date = payload.follow_up_date
    review.referral_flag = payload.referral_flag
    review.reviewed_at = None if payload.status == ReviewStatus.pending else datetime.now(timezone.utc)
    db.flush()
    _audit_people_for_visit(db, visit, user)
    record_audit(db, actor_id=user.id, action="visit.reviewed", resource_type="visit", resource_id=visit.id,
                 facility_id=visit.facility_id, result=payload.status.value)
    db.commit()
    db.refresh(review)
    return ReviewRead.model_validate(review)


@router.get("/api/v1/visits/{visit_id}/review", response_model=ReviewRead)
def get_visit_review(
    visit_id: UUID,
    user: User = Depends(require_role(UserRole.doctor, UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> ReviewRead:
    visit = db.get(Visit, visit_id)
    if visit is None:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.facility_id != _facility_id(user):
        raise HTTPException(status_code=403, detail="Facility access denied")
    review = db.scalar(select(Review).where(Review.visit_id == visit.id))
    if review is None:
        raise HTTPException(status_code=404, detail="Review not found")
    return ReviewRead.model_validate(review)


@router.get("/api/v1/hospital/dashboard", response_model=DashboardCounts)
def hospital_dashboard(user: User = Depends(require_role(UserRole.doctor, UserRole.hospital_admin)),
                       db: Session = Depends(get_db)) -> DashboardCounts:
    facility_id = _facility_id(user)
    statement = (
        select(func.coalesce(Review.status, ReviewStatus.pending), func.count(Visit.id))
        .outerjoin(Review, Review.visit_id == Visit.id)
        .where(Visit.facility_id == facility_id)
        .group_by(Review.status)
    )
    counts = {status_: count for status_, count in db.execute(statement).all()}
    return DashboardCounts(
        pending=counts.get(ReviewStatus.pending, 0),
        reviewed=counts.get(ReviewStatus.reviewed, 0),
        needs_follow_up=counts.get(ReviewStatus.needs_follow_up, 0),
    )


@router.get("/api/v1/hospital/visits", response_model=HospitalVisitPage)
def hospital_visits(
    status_filter: ReviewStatus | None = Query(default=None, alias="status"),
    worker_id: UUID | None = None,
    from_date: datetime | None = None,
    to_date: datetime | None = None,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    user: User = Depends(require_role(UserRole.doctor, UserRole.hospital_admin)),
    db: Session = Depends(get_db),
) -> HospitalVisitPage:
    facility_id = _facility_id(user)
    status_value = func.coalesce(Review.status, ReviewStatus.pending)
    query = select(Visit, Review).outerjoin(Review, Review.visit_id == Visit.id).where(Visit.facility_id == facility_id)
    if status_filter is not None:
        query = query.where(status_value == status_filter)
    if worker_id is not None:
        query = query.where(Visit.worker_id == worker_id)
    if from_date is not None:
        query = query.where(Visit.visited_at >= from_date)
    if to_date is not None:
        query = query.where(Visit.visited_at <= to_date)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.execute(query.order_by(Visit.visited_at.desc(), Visit.id.desc()).offset(offset).limit(limit)).all()
    return HospitalVisitPage(
        items=[HospitalVisitItem(
            id=visit.id, household_id=visit.household_id, worker_id=visit.worker_id,
            visited_at=visit.visited_at, review_status=review.status if review else ReviewStatus.pending,
            review_follow_up_date=review.follow_up_date if review else None,
            review_referral_flag=review.referral_flag if review else False,
        ) for visit, review in rows],
        total=total, offset=offset, limit=limit,
    )


@router.get("/api/v1/people/{person_id}/trends", response_model=list[TrendPoint])
def person_trends(person_id: UUID, type: ObservationType = Query(...),
                  user: User = Depends(require_user), db: Session = Depends(get_db)) -> list[TrendPoint]:
    person, household = require_person_scope(db, person_id, user, "observations")
    facility_id = household.primary_facility_id
    observations = db.scalars(
        select(Observation).join(Encounter, Encounter.id == Observation.encounter_id)
        .join(Visit, Visit.id == Encounter.visit_id)
        .where(Encounter.person_id == person.id, Observation.type == type, Visit.facility_id == facility_id)
        .order_by(Observation.measured_at, Observation.id)
    ).all()
    record_audit(db, actor_id=user.id, action="person.view", resource_type="person", resource_id=person.id,
                 facility_id=facility_id, result="success")
    db.commit()
    return [TrendPoint(observation_id=row.id, measured_at=row.measured_at, value=row.value,
                       value_secondary=row.value_secondary, unit=row.unit) for row in observations]


@router.get("/api/v1/worker/follow-ups", response_model=list[WorkerFollowUpItem])
def worker_follow_ups(user: User = Depends(require_role(UserRole.worker)),
                      db: Session = Depends(get_db)) -> list[WorkerFollowUpItem]:
    today = datetime.now(timezone.utc).date()
    rows = db.execute(
        select(Visit, Review, Person)
        .join(HouseholdAssignment, HouseholdAssignment.household_id == Visit.household_id)
        .join(Review, Review.visit_id == Visit.id)
        .join(Encounter, Encounter.visit_id == Visit.id)
        .join(Person, Person.id == Encounter.person_id)
        .where(HouseholdAssignment.worker_id == user.id, HouseholdAssignment.active.is_(True),
               Visit.facility_id == user.facility_id, Review.follow_up_date.is_not(None),
               Review.follow_up_date >= today, Review.status == ReviewStatus.needs_follow_up)
        .order_by(Review.follow_up_date, Visit.id, Person.id)
    ).all()
    result = []
    seen: set[tuple[UUID, UUID]] = set()
    for visit, review, person in rows:
        key = (visit.id, person.id)
        if key in seen:
            continue
        seen.add(key)
        result.append(WorkerFollowUpItem(visit_id=visit.id, person_id=person.id,
                                         due_date=review.follow_up_date, referral_flag=review.referral_flag))
        record_audit(db, actor_id=user.id, action="person.view", resource_type="person", resource_id=person.id,
                     facility_id=visit.facility_id, result="success")
    if result:
        db.commit()
    return result
