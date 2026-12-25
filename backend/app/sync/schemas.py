from datetime import date, datetime, timezone
from typing import Annotated, Literal, Union
from uuid import UUID

from decimal import Decimal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StrictBool, field_validator

from app.households.schemas import PersonCreate
from app.models.observation import GlucoseContext, ObservationSource, ObservationType
from app.models.person_event import PersonEventType


class SyncSchema(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class HouseholdData(SyncSchema):
    house_name: str = Field(min_length=1, max_length=200)
    building_number: str = Field(min_length=1, max_length=100)
    village_or_ward: str = Field(min_length=1, max_length=200)


class SyncPersonData(PersonCreate):
    pass


class SyncPersonEvent(SyncSchema):
    person_client_id: UUID
    event_type: PersonEventType
    event_date: date


class SyncVisitData(SyncSchema):
    household_client_id: UUID
    visited_at: datetime
    notes: str | None = None
    people_present_client_ids: list[UUID] = Field(default_factory=list, max_length=100)
    events: list[SyncPersonEvent] = Field(default_factory=list, max_length=100)

    @field_validator("visited_at")
    @classmethod
    def normalize_visited_at(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("visited_at must include a timezone")
        return value.astimezone(timezone.utc)


class SyncEncounterData(SyncSchema):
    visit_client_id: UUID
    person_client_id: UUID
    symptoms_text: str | None = None
    medicine_changes: str | None = None
    referral_flag: StrictBool = False
    follow_up_date: date | None = None


def _sync_decimal(value):
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise ValueError("Observation values must be JSON numbers")
    result = Decimal(str(value))
    if not result.is_finite():
        raise ValueError("Observation values must be finite")
    return result


SyncDecimal = Annotated[Decimal, BeforeValidator(_sync_decimal)]


class SyncObservationBase(SyncSchema):
    unit: str = Field(min_length=1, max_length=32)
    measured_at: datetime
    source: ObservationSource
    device_id: UUID | None = None
    client_id: UUID

    @field_validator("measured_at")
    @classmethod
    def measured_at_aware(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("measured_at must include a timezone")
        return value.astimezone(timezone.utc)


class SyncPulse(SyncObservationBase):
    type: Literal["pulse"]
    value: SyncDecimal


class SyncSpo2(SyncObservationBase):
    type: Literal["spo2"]
    value: SyncDecimal


class SyncTemperature(SyncObservationBase):
    type: Literal["temperature"]
    value: SyncDecimal


class SyncGlucose(SyncObservationBase):
    type: Literal["glucose"]
    value: SyncDecimal
    glucose_context: GlucoseContext


class SyncMuac(SyncObservationBase):
    type: Literal["muac"]
    value: SyncDecimal


class SyncBloodPressure(SyncObservationBase):
    type: Literal["blood_pressure"]
    systolic: SyncDecimal
    diastolic: SyncDecimal


SyncObservation = Annotated[Union[SyncPulse, SyncSpo2, SyncTemperature, SyncGlucose,
                                  SyncMuac, SyncBloodPressure], Field(discriminator="type")]


class SyncObservationData(SyncSchema):
    encounter_client_id: UUID
    observation: SyncObservation


class SyncItemBase(SyncSchema):
    client_id: UUID
    client_timestamp: datetime
    operation: Literal["create", "update"] = "create"
    target_id: UUID | None = None
    base_updated_at: datetime | None = None

    @field_validator("client_timestamp", "base_updated_at")
    @classmethod
    def normalize_timestamp(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("timestamps must include a timezone")
        return value.astimezone(timezone.utc)


class HouseholdItem(SyncItemBase):
    kind: Literal["household"]
    data: HouseholdData


class PersonItem(SyncItemBase):
    kind: Literal["person"]
    household_client_id: UUID
    data: SyncPersonData


class VisitItem(SyncItemBase):
    kind: Literal["visit"]
    data: SyncVisitData


class EncounterItem(SyncItemBase):
    kind: Literal["encounter"]
    data: SyncEncounterData


class ObservationItem(SyncItemBase):
    kind: Literal["observation"]
    data: SyncObservationData


SyncItem = Annotated[
    Union[HouseholdItem, PersonItem, VisitItem, EncounterItem, ObservationItem],
    Field(discriminator="kind"),
]


class SyncBatch(SyncSchema):
    items: list[SyncItem] = Field(min_length=1, max_length=100)


class SyncItemResult(BaseModel):
    client_id: UUID
    status: Literal["created", "duplicate", "rejected", "conflict"]
    server_id: UUID | None = None
    reason: str | None = None
    server_received_at: datetime | None = None
    clock_skew_seconds: int | None = None


class SyncBatchResult(BaseModel):
    results: list[SyncItemResult]
