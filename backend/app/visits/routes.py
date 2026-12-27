from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import require_role, require_user
from app.db.session import get_db
from app.households.access import require_assigned_worker, require_household_scope, require_person_scope
from app.models.encounter import Encounter
from app.models.health_profile import HealthProfile
from app.models.household import Household
from app.models.observation import Observation
from app.models.person import Person, PersonStatus
from app.models.person_event import PersonEvent
from app.models.user import User, UserRole
from app.models.visit import Visit
from app.models.visit_member import VisitMember
from app.schemas.clinical import (
    EncounterCreateInput, EncounterRead, HealthProfileInput, HealthProfileSnapshot,
    ObservationInput, ObservationRead, PersonEventRead, PersonVisitItem,
    VisitCreateInput, VisitDetail, VisitSummary,
)
from app.services.audit import record_audit

router = APIRouter(tags=["visits and clinical records"])


def _visit_scope(db: Session, visit_id: UUID, user: User, *, worker_only: bool = False) -> tuple[Visit, Household]:
    visit = db.get(Visit, visit_id)
    if visit is None:
        raise HTTPException(status_code=404, detail="Visit not found")
    household = (require_assigned_worker if worker_only else require_household_scope)(db, visit.household_id, user)
    return visit, household


def _person_scope(db: Session, person_id: UUID, user: User, *, worker_only: bool = False,
                  scope: str = "people") -> tuple[Person, Household]:
    person = db.get(Person, person_id)
    if person is None:
        raise HTTPException(status_code=404, detail="Person not found")
    if worker_only:
        household = require_assigned_worker(db, person.household_id, user)
        return person, household
    return require_person_scope(db, person_id, user, scope)


def _audit_person(db: Session, user: User, household: Household, person_id: UUID, action: str) -> None:
    record_audit(db, actor_id=user.id, action=action, resource_type="person", resource_id=person_id,
                 facility_id=household.primary_facility_id, result="success")


def _detail(db: Session, visit: Visit) -> VisitDetail:
    people = db.scalars(select(Person).join(VisitMember, VisitMember.person_id == Person.id)
                        .where(VisitMember.visit_id == visit.id).order_by(Person.id)).all()
    events = db.scalars(select(PersonEvent).where(PersonEvent.visit_id == visit.id).order_by(PersonEvent.id)).all()
    encounters = db.scalars(select(Encounter).where(Encounter.visit_id == visit.id).order_by(Encounter.id)).all()
    result_encounters = []
    for encounter in encounters:
        observations = db.scalars(select(Observation).where(Observation.encounter_id == encounter.id)
                                  .order_by(Observation.created_at, Observation.id)).all()
        result_encounters.append(EncounterRead.model_validate({
            "id": encounter.id, "visit_id": encounter.visit_id, "person_id": encounter.person_id,
            "symptoms_text": encounter.symptoms_text, "medicine_changes": encounter.medicine_changes,
            "referral_flag": encounter.referral_flag, "follow_up_date": encounter.follow_up_date,
            "observations": observations,
        }))
    return VisitDetail(**VisitSummary.model_validate(visit).model_dump(),
                       people_present=people, changes_since_last_time=events, encounters=result_encounters)


@router.post("/api/v1/visits", response_model=VisitSummary, status_code=status.HTTP_201_CREATED)
def create_visit(payload: VisitCreateInput, user: User = Depends(require_role(UserRole.worker)),
                 db: Session = Depends(get_db)) -> VisitSummary:
    household = require_assigned_worker(db, payload.household_id, user)
    ids = set(payload.people_present) | {item.person_id for item in payload.changes_since_last_time}
    people = db.scalars(select(Person).where(Person.id.in_(ids)).with_for_update()).all() if ids else []
    person_map = {p.id: p for p in people}
    if any(pid not in person_map or person_map[pid].household_id != household.id for pid in ids):
        raise HTTPException(status_code=404, detail="Person not found in household")
    if any(person_map[pid].status != PersonStatus.active for pid in payload.people_present):
        raise HTTPException(status_code=409, detail="Only active people can be recorded as present")
    visit = Visit(household_id=household.id, worker_id=user.id, facility_id=household.primary_facility_id,
                  visited_at=payload.visited_at, notes=payload.notes)
    db.add(visit)
    db.flush()
    for person_id in payload.people_present:
        db.add(VisitMember(visit_id=visit.id, person_id=person_id))
        _audit_person(db, user, household, person_id, "person.view")
    for item in payload.changes_since_last_time:
        db.add(PersonEvent(visit_id=visit.id, person_id=item.person_id,
                           event_type=item.event_type, event_date=item.event_date))
        person = person_map[item.person_id]
        if item.event_type in {"death", "moved"}:
            person.status = PersonStatus(item.event_type.value)
            person.status_date = item.event_date
            _audit_person(db, user, household, item.person_id, "person.status_changed")
        else:
            _audit_person(db, user, household, item.person_id, "person.update")
    record_audit(db, actor_id=user.id, action="visit.create", resource_type="visit", resource_id=visit.id,
                 facility_id=household.primary_facility_id, result="success")
    db.commit()
    db.refresh(visit)
    return VisitSummary.model_validate(visit)


@router.post("/api/v1/visits/{visit_id}/encounters", response_model=list[EncounterRead], status_code=201)
def create_encounters(visit_id: UUID, payload: list[EncounterCreateInput],
                      user: User = Depends(require_role(UserRole.worker)), db: Session = Depends(get_db)) -> list[EncounterRead]:
    visit, household = _visit_scope(db, visit_id, user, worker_only=True)
    if len({item.person_id for item in payload}) != len(payload):
        raise HTTPException(status_code=422, detail="Each person may have one encounter per visit")
    present = set(db.scalars(select(VisitMember.person_id).where(VisitMember.visit_id == visit.id)).all())
    if any(item.person_id not in present for item in payload):
        raise HTTPException(status_code=422, detail="Encounter person must be present at the visit")
    existing = set(db.scalars(select(Encounter.person_id).where(
        Encounter.visit_id == visit.id, Encounter.person_id.in_([i.person_id for i in payload])
    )).all()) if payload else set()
    if existing:
        raise HTTPException(status_code=409, detail="Encounter already exists for this person and visit")
    created = []
    for item in payload:
        person = db.get(Person, item.person_id)
        encounter = Encounter(visit_id=visit.id, person_id=person.id, symptoms_text=item.symptoms_text,
                              medicine_changes=item.medicine_changes, referral_flag=item.referral_flag,
                              follow_up_date=item.follow_up_date)
        db.add(encounter)
        db.flush()
        for obs in item.observations:
            if obs.type.value == "muac":
                raise HTTPException(status_code=422, detail="MUAC eligibility configuration is not available")
            if obs.source.value == "device":
                from app.models.device import Device
                device = db.get(Device, obs.device_id)
                if device is None or not device.active:
                    raise HTTPException(status_code=422, detail="Active device not found")
            values = obs.model_dump()
            kind = values.pop("type")
            glucose_context = values.pop("glucose_context", None)
            secondary = values.pop("diastolic", None)
            if "systolic" in values:
                values["value"] = values.pop("systolic")
            db.add(Observation(encounter_id=encounter.id, type=kind, glucose_context=glucose_context,
                               value_secondary=secondary, **values))
        _audit_person(db, user, household, person.id, "person.update")
        created.append(encounter)
    record_audit(db, actor_id=user.id, action="visit.encounters_created", resource_type="visit", resource_id=visit.id,
                 facility_id=household.primary_facility_id, result="success")
    db.commit()
    result = []
    for encounter in created:
        db.refresh(encounter)
        obs = db.scalars(select(Observation).where(Observation.encounter_id == encounter.id)).all()
        result.append(EncounterRead.model_validate({
            "id": encounter.id, "visit_id": encounter.visit_id, "person_id": encounter.person_id,
            "symptoms_text": encounter.symptoms_text, "medicine_changes": encounter.medicine_changes,
            "referral_flag": encounter.referral_flag, "follow_up_date": encounter.follow_up_date,
            "observations": obs,
        }))
    return result


@router.get("/api/v1/visits/{visit_id}", response_model=VisitDetail)
def get_visit(visit_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)) -> VisitDetail:
    visit, household = _visit_scope(db, visit_id, user)
    detail = _detail(db, visit)
    for person in detail.people_present:
        _audit_person(db, user, household, person.id, "person.view")
    record_audit(db, actor_id=user.id, action="visit.read", resource_type="visit", resource_id=visit.id,
                 facility_id=household.primary_facility_id, result="success")
    db.commit()
    return detail


@router.get("/api/v1/people/{person_id}/visits", response_model=list[PersonVisitItem])
def person_visits(person_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)) -> list[PersonVisitItem]:
    person, household = _person_scope(db, person_id, user, scope="visits")
    visits = db.scalars(select(Visit).join(Encounter, Encounter.visit_id == Visit.id)
                        .where(Encounter.person_id == person.id).order_by(Visit.visited_at.desc())).unique().all()
    result = []
    for visit in visits:
        encounters = db.scalars(select(Encounter).where(Encounter.visit_id == visit.id,
                                                        Encounter.person_id == person.id)).all()
        result.append(PersonVisitItem(visit=VisitSummary.model_validate(visit),
                                      encounter=EncounterRead.model_validate(encounters[0]) if encounters else None))
        record_audit(db, actor_id=user.id, action="visit.read", resource_type="visit", resource_id=visit.id,
                     facility_id=household.primary_facility_id, result="success")
    _audit_person(db, user, household, person.id, "person.view")
    db.commit()
    return result


@router.post("/api/v1/observations/{observation_id}/amend", response_model=ObservationRead, status_code=201)
def amend_observation(observation_id: UUID, payload: ObservationInput,
                      user: User = Depends(require_role(UserRole.worker, UserRole.doctor)),
                      db: Session = Depends(get_db)) -> ObservationRead:
    original = db.get(Observation, observation_id)
    if original is None:
        raise HTTPException(status_code=404, detail="Observation not found")
    encounter = db.get(Encounter, original.encounter_id)
    visit, household = _visit_scope(db, encounter.visit_id, user, worker_only=False)
    if payload.type != original.type:
        raise HTTPException(status_code=422, detail="Amendment must keep the original observation type")
    values = payload.model_dump()
    kind = values.pop("type")
    glucose_context = values.pop("glucose_context", None)
    secondary = values.pop("diastolic", None)
    if "systolic" in values:
        values["value"] = values.pop("systolic")
    amendment = Observation(encounter_id=original.encounter_id, type=kind, amends_id=original.id,
                            glucose_context=glucose_context, value_secondary=secondary, **values)
    db.add(amendment)
    _audit_person(db, user, household, encounter.person_id, "person.update")
    record_audit(db, actor_id=user.id, action="observation.amended", resource_type="observation",
                 resource_id=original.id, facility_id=household.primary_facility_id, result="success")
    db.commit()
    db.refresh(amendment)
    return ObservationRead.model_validate(amendment)


@router.get("/api/v1/people/{person_id}/health-profile", response_model=HealthProfileSnapshot)
def get_health_profile(person_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)) -> HealthProfileSnapshot:
    person, household = _person_scope(db, person_id, user, scope="health_profile")
    profile = db.scalar(select(HealthProfile).where(HealthProfile.person_id == person.id)
                        .order_by(HealthProfile.version.desc()).limit(1))
    if profile is None:
        raise HTTPException(status_code=404, detail="Health profile not found")
    _audit_person(db, user, household, person.id, "person.view")
    record_audit(db, actor_id=user.id, action="health_profile.read", resource_type="health_profile",
                 resource_id=profile.id, facility_id=household.primary_facility_id, result="success")
    db.commit()
    return HealthProfileSnapshot.model_validate(profile)


@router.get("/api/v1/people/{person_id}/health-profile/history", response_model=list[HealthProfileSnapshot])
def get_health_profile_history(
    person_id: UUID,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
) -> list[HealthProfileSnapshot]:
    """Return all versioned health profile snapshots for a person, newest first."""
    person, household = _person_scope(db, person_id, user, scope="health_profile")
    profiles = db.scalars(
        select(HealthProfile)
        .where(HealthProfile.person_id == person.id)
        .order_by(HealthProfile.version.desc())
    ).all()
    _audit_person(db, user, household, person.id, "person.view")
    for profile in profiles:
        record_audit(
            db,
            actor_id=user.id,
            action="health_profile.read",
            resource_type="health_profile",
            resource_id=profile.id,
            facility_id=household.primary_facility_id,
            result="success",
        )
    db.commit()
    return [HealthProfileSnapshot.model_validate(profile) for profile in profiles]


@router.put("/api/v1/people/{person_id}/health-profile", response_model=HealthProfileSnapshot, status_code=201)
def put_health_profile(person_id: UUID, payload: HealthProfileInput,
                       user: User = Depends(require_role(UserRole.worker)), db: Session = Depends(get_db)) -> HealthProfileSnapshot:
    person, household = _person_scope(db, person_id, user, worker_only=True)
    db.scalar(select(Person).where(Person.id == person.id).with_for_update())
    latest = db.scalar(select(HealthProfile.version).where(HealthProfile.person_id == person.id)
                       .order_by(HealthProfile.version.desc()).limit(1))
    profile = HealthProfile(person_id=person.id, version=(latest or 0) + 1, **payload.model_dump(mode="json"))
    db.add(profile)
    _audit_person(db, user, household, person.id, "person.update")
    record_audit(db, actor_id=user.id, action="health_profile.version_created", resource_type="health_profile",
                 resource_id=profile.id, facility_id=household.primary_facility_id, result="success")
    db.commit()
    db.refresh(profile)
    return HealthProfileSnapshot.model_validate(profile)
