from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from pydantic import ValidationError

from app.auth.dependencies import require_role
from app.db.session import get_db
from app.households.access import require_assigned_worker
from app.models.encounter import Encounter
from app.models.household import Household
from app.models.household_assignment import HouseholdAssignment
from app.models.observation import Observation
from app.models.person import Person, PersonStatus
from app.models.person_event import PersonEvent, PersonEventType
from app.models.sync_receipt import SyncConflict, SyncReceipt
from app.models.user import User, UserRole
from app.models.visit import Visit
from app.models.visit_member import VisitMember
from app.schemas.clinical import ObservationInput
from app.services.audit import record_audit
from app.sync.schemas import (
    EncounterItem, HouseholdItem, ObservationItem, PersonItem, SyncBatch,
    SyncBatchResult, SyncItem, SyncItemResult, VisitItem,
)

router = APIRouter(tags=["offline sync"])
MAX_BATCH_BYTES = 1_048_576


class ItemRejected(Exception):
    def __init__(self, reason: str):
        self.reason = reason


def _receipt(db: Session, client_id: UUID, user: User) -> SyncReceipt:
    receipt = db.get(SyncReceipt, client_id)
    if receipt is None or receipt.actor_id != user.id:
        raise ItemRejected("parent_not_synced")
    return receipt


def _scope_household(db: Session, household_id: UUID, user: User) -> Household:
    try:
        return require_assigned_worker(db, household_id, user)
    except HTTPException as exc:
        if exc.status_code == 404:
            raise ItemRejected("parent_not_found") from exc
        raise ItemRejected("not_authorized") from exc


def _record_receipt(db: Session, item: SyncItem, user: User, server_id: UUID) -> datetime:
    received = datetime.now(timezone.utc)
    db.add(SyncReceipt(client_id=item.client_id, actor_id=user.id, item_type=item.kind,
                       server_id=server_id, client_timestamp=item.client_timestamp,
                       server_received_at=received))
    return received


def _apply_item(db: Session, item: SyncItem, user: User) -> SyncItemResult:
    old = db.get(SyncReceipt, item.client_id)
    if old is not None:
        if old.actor_id != user.id:
            return SyncItemResult(client_id=item.client_id, status="rejected", reason="client_id_in_use")
        return SyncItemResult(client_id=item.client_id, status="duplicate", server_id=old.server_id,
                              server_received_at=old.server_received_at,
                              clock_skew_seconds=int((old.server_received_at - item.client_timestamp).total_seconds()))
    previous_conflict = db.scalar(select(SyncConflict).where(SyncConflict.client_id == item.client_id))
    if previous_conflict is not None:
        return SyncItemResult(client_id=item.client_id, status="conflict", server_id=previous_conflict.server_id,
                              reason="conflict_queued_for_review", server_received_at=previous_conflict.server_received_at)
    if item.operation == "update":
        if item.kind not in {"household", "person"}:
            raise ItemRejected("item_is_immutable")
        if item.target_id is None or item.base_updated_at is None:
            raise ItemRejected("update_base_required")
        target = db.get(Household if item.kind == "household" else Person, item.target_id)
        if target is None:
            raise ItemRejected("target_not_found")
        household_id = target.id if item.kind == "household" else target.household_id
        household = _scope_household(db, household_id, user)
        current_updated = target.updated_at
        if current_updated.tzinfo is None:
            current_updated = current_updated.replace(tzinfo=timezone.utc)
        if current_updated != item.base_updated_at:
            db.add(SyncConflict(client_id=item.client_id, actor_id=user.id, item_type=item.kind,
                                server_id=target.id, submitted_payload=item.data.model_dump(mode="json"),
                                client_timestamp=item.client_timestamp))
            db.flush()
            received = datetime.now(timezone.utc)
            record_audit(db, actor_id=user.id, action="sync.conflict", resource_type=item.kind,
                         resource_id=target.id, facility_id=household.primary_facility_id, result="review_pending")
            db.commit()
            return SyncItemResult(client_id=item.client_id, status="conflict", server_id=target.id,
                                  reason="conflict_queued_for_review", server_received_at=received)
        if item.kind == "household":
            target.house_name = item.data.house_name
            target.building_number = item.data.building_number
            target.village_or_ward = item.data.village_or_ward
        else:
            values = item.data.model_dump()
            for key, value in values.items():
                setattr(target, key, value)
        server_id = target.id
    elif isinstance(item, HouseholdItem):
        if user.facility_id is None:
            raise ItemRejected("facility_required")
        household = Household(primary_facility_id=user.facility_id, **item.data.model_dump())
        db.add(household)
        db.flush()
        db.add(HouseholdAssignment(household_id=household.id, worker_id=user.id, active=True))
        server_id = household.id
        household_id = household.id
    elif isinstance(item, PersonItem):
        parent = _receipt(db, item.household_client_id, user)
        if parent.item_type != "household":
            raise ItemRejected("parent_type_mismatch")
        household = _scope_household(db, parent.server_id, user)
        person = Person(household_id=household.id, **item.data.model_dump())
        db.add(person)
        db.flush()
        server_id = person.id
        household_id = household.id
    elif isinstance(item, VisitItem):
        data = item.data
        household_ref = _receipt(db, data.household_client_id, user)
        if household_ref.item_type != "household":
            raise ItemRejected("parent_type_mismatch")
        household = _scope_household(db, household_ref.server_id, user)
        people: dict[UUID, Person] = {}
        for client_id in data.people_present_client_ids + [event.person_client_id for event in data.events]:
            person_ref = _receipt(db, client_id, user)
            if person_ref.item_type != "person":
                raise ItemRejected("parent_type_mismatch")
            person = db.get(Person, person_ref.server_id)
            if person is None or person.household_id != household.id:
                raise ItemRejected("parent_not_found")
            people[client_id] = person
        visit = Visit(household_id=household.id, worker_id=user.id, facility_id=household.primary_facility_id,
                      visited_at=data.visited_at, notes=data.notes)
        db.add(visit)
        db.flush()
        for client_id in data.people_present_client_ids:
            person = people[client_id]
            if person.status != PersonStatus.active:
                raise ItemRejected("person_not_active")
            db.add(VisitMember(visit_id=visit.id, person_id=person.id))
        for event in data.events:
            event_person = people[event.person_client_id]
            db.add(PersonEvent(visit_id=visit.id, person_id=event_person.id,
                               event_type=event.event_type, event_date=event.event_date))
            if event.event_type in {PersonEventType.death, PersonEventType.moved}:
                event_person.status = PersonStatus(event.event_type.value)
                event_person.status_date = event.event_date
        server_id, household_id = visit.id, household.id
    elif isinstance(item, EncounterItem):
        data = item.data
        visit_ref = _receipt(db, data.visit_client_id, user)
        person_ref = _receipt(db, data.person_client_id, user)
        if visit_ref.item_type != "visit" or person_ref.item_type != "person":
            raise ItemRejected("parent_type_mismatch")
        visit = db.get(Visit, visit_ref.server_id)
        person = db.get(Person, person_ref.server_id)
        if visit is None or person is None or person.household_id != visit.household_id:
            raise ItemRejected("parent_not_found")
        household = _scope_household(db, visit.household_id, user)
        present = db.scalar(select(VisitMember.id).where(VisitMember.visit_id == visit.id,
                                                         VisitMember.person_id == person.id))
        if present is None:
            raise ItemRejected("person_not_present")
        encounter = Encounter(visit_id=visit.id, person_id=person.id, symptoms_text=data.symptoms_text,
                              medicine_changes=data.medicine_changes, referral_flag=data.referral_flag,
                              follow_up_date=data.follow_up_date)
        db.add(encounter)
        db.flush()
        server_id, household_id = encounter.id, household.id
    elif isinstance(item, ObservationItem):
        encounter_ref = _receipt(db, item.data.encounter_client_id, user)
        if encounter_ref.item_type != "encounter":
            raise ItemRejected("parent_type_mismatch")
        encounter = db.get(Encounter, encounter_ref.server_id)
        if encounter is None:
            raise ItemRejected("parent_not_found")
        visit = db.get(Visit, encounter.visit_id)
        household = _scope_household(db, visit.household_id, user)
        observation_data = item.data.observation.model_dump(mode="python")
        if observation_data["client_id"] != item.client_id:
            raise ItemRejected("client_id_mismatch")
        if observation_data["source"].value == "device" and observation_data["device_id"] is None:
            raise ItemRejected("invalid_observation")
        if observation_data["source"].value == "manual" and observation_data["device_id"] is not None:
            raise ItemRejected("invalid_observation")
        try:
            observation_input = ObservationInput.__pydantic_validator__.validate_python(observation_data)
        except ValidationError as exc:
            # Clinical policy is intentionally pending; do not reject neighboring items.
            if any("not configured" in str(error.get("msg", "")) or "not enabled" in str(error.get("msg", ""))
                   for error in exc.errors()):
                raise ItemRejected("clinical_policy_unconfigured") from exc
            raise ItemRejected("invalid_observation") from exc
        values = observation_input.model_dump()
        kind = values.pop("type")
        glucose_context = values.pop("glucose_context", None)
        secondary = values.pop("diastolic", None)
        if "systolic" in values:
            values["value"] = values.pop("systolic")
        observation = Observation(encounter_id=encounter.id, type=kind, glucose_context=glucose_context,
                                  value_secondary=secondary, **values)
        db.add(observation)
        db.flush()
        # Measurements retain their device timestamp in measured_at; receipt time is separate.
        server_id, household_id = observation.id, household.id
    else:
        raise ItemRejected("unsupported_item")

    received = _record_receipt(db, item, user, server_id)
    record_audit(db, actor_id=user.id, action="sync.item", resource_type=item.kind, resource_id=server_id,
                 facility_id=(household.primary_facility_id if item.kind != "household" else user.facility_id),
                 result="created" if item.operation == "create" else "updated")
    db.commit()
    return SyncItemResult(client_id=item.client_id, status="created", server_id=server_id,
                          server_received_at=received,
                          clock_skew_seconds=int((received - item.client_timestamp).total_seconds()))


@router.post("/api/v1/sync", response_model=SyncBatchResult)
async def sync_batch(payload: SyncBatch, request: Request,
                     user: User = Depends(require_role(UserRole.worker)),
                     db: Session = Depends(get_db)) -> SyncBatchResult:
    raw = await request.body()
    if len(raw) > MAX_BATCH_BYTES:
        raise HTTPException(status_code=413, detail="Sync batch exceeds maximum payload size")
    results: list[SyncItemResult] = []
    for item in payload.items:
        try:
            results.append(_apply_item(db, item, user))
        except ItemRejected as exc:
            db.rollback()
            results.append(SyncItemResult(client_id=item.client_id, status="rejected", reason=exc.reason))
        except IntegrityError:
            db.rollback()
            existing = db.get(SyncReceipt, item.client_id)
            if existing is not None and existing.actor_id == user.id:
                results.append(SyncItemResult(client_id=item.client_id, status="duplicate", server_id=existing.server_id,
                                              server_received_at=existing.server_received_at))
            else:
                results.append(SyncItemResult(client_id=item.client_id, status="rejected", reason="constraint_conflict"))
        except Exception:
            db.rollback()
            results.append(SyncItemResult(client_id=item.client_id, status="rejected", reason="item_processing_failed"))
    return SyncBatchResult(results=results)
