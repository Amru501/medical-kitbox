from datetime import date as Date, datetime, timezone
from decimal import Decimal
from typing import Annotated, Literal, Union
from uuid import UUID

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.clinical_rules import (
    BLOOD_PRESSURE_ENABLED,
    OBSERVATION_UNITS,
    OBSERVATION_VALUE_RANGES,
)
from app.models.observation import GlucoseContext, ObservationSource
from app.models.observation import ObservationType
from app.models.person_event import PersonEventType
from app.households.schemas import PersonRead


class StrictClinicalSchema(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def _json_decimal(value):
    # JSON has number primitives, not Decimal instances. Accept numeric primitives
    # while keeping strings and booleans out of clinical measurement fields.
    if isinstance(value, bool) or not isinstance(value, (int, float, Decimal)):
        raise ValueError("Observation values must be JSON numbers")
    return Decimal(str(value))


NumericValue = Annotated[Decimal, BeforeValidator(_json_decimal), Field(strict=True, allow_inf_nan=False)]


def validate_configured_range(
    observation_type: str, value: Decimal, *, component: str | None = None
) -> Decimal:
    if not value.is_finite():
        raise ValueError("Observation value must be finite")
    configured = OBSERVATION_VALUE_RANGES[observation_type]
    prefix = f"{component}_" if component is not None else ""
    minimum = configured.get(f"{prefix}minimum")
    maximum = configured.get(f"{prefix}maximum")
    if minimum is None or maximum is None:
        raise ValueError("Doctor-approved plausible range is not configured")
    if value < Decimal(str(minimum)):
        raise ValueError("Observation value is below the configured range")
    if value > Decimal(str(maximum)):
        raise ValueError("Observation value is above the configured range")
    return value


def validate_configured_unit(observation_type: str, unit: str) -> str:
    approved_units = OBSERVATION_UNITS[observation_type]
    if approved_units is None:
        raise ValueError("Doctor-approved unit is not configured")
    if unit not in approved_units:
        raise ValueError("Unit is not approved for this observation type")
    return unit


class ObservationInputBase(StrictClinicalSchema):
    unit: str = Field(min_length=1, max_length=32)
    measured_at: datetime
    source: ObservationSource
    device_id: UUID | None = None
    client_id: UUID

    @field_validator("measured_at")
    @classmethod
    def normalize_measured_at(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("measured_at must include a timezone")
        return value.astimezone(timezone.utc)

    @model_validator(mode="after")
    def validate_source_device_pair(self):
        validate_configured_unit(self.type, self.unit)
        if self.source == ObservationSource.device and self.device_id is None:
            raise ValueError("device_id is required for device observations")
        if self.source == ObservationSource.manual and self.device_id is not None:
            raise ValueError("manual observations cannot specify device_id")
        return self


class PulseObservationInput(ObservationInputBase):
    type: Literal["pulse"]
    value: NumericValue

    @field_validator("value")
    @classmethod
    def validate_value(cls, value: Decimal) -> Decimal:
        return validate_configured_range("pulse", value)


class Spo2ObservationInput(ObservationInputBase):
    type: Literal["spo2"]
    value: NumericValue

    @field_validator("value")
    @classmethod
    def validate_value(cls, value: Decimal) -> Decimal:
        return validate_configured_range("spo2", value)


class TemperatureObservationInput(ObservationInputBase):
    type: Literal["temperature"]
    value: NumericValue

    @field_validator("value")
    @classmethod
    def validate_value(cls, value: Decimal) -> Decimal:
        return validate_configured_range("temperature", value)


class GlucoseObservationInput(ObservationInputBase):
    type: Literal["glucose"]
    value: NumericValue
    glucose_context: GlucoseContext

    @field_validator("value")
    @classmethod
    def validate_value(cls, value: Decimal) -> Decimal:
        return validate_configured_range("glucose", value)


class MuacObservationInput(ObservationInputBase):
    type: Literal["muac"]
    value: NumericValue

    @field_validator("value")
    @classmethod
    def validate_value(cls, value: Decimal) -> Decimal:
        # Eligibility depends on doctor-configured age and pregnancy rules; these are unset.
        return validate_configured_range("muac", value)


class BloodPressureObservationInput(ObservationInputBase):
    type: Literal["blood_pressure"]
    systolic: NumericValue
    diastolic: NumericValue

    @model_validator(mode="after")
    def validate_values(self):
        if BLOOD_PRESSURE_ENABLED is not True:
            raise ValueError("Blood pressure is not enabled by doctor-reviewed configuration")
        validate_configured_range("blood_pressure", self.systolic, component="systolic")
        validate_configured_range("blood_pressure", self.diastolic, component="diastolic")
        return self


ObservationInput = Annotated[
    Union[
        PulseObservationInput,
        Spo2ObservationInput,
        TemperatureObservationInput,
        GlucoseObservationInput,
        MuacObservationInput,
        BloodPressureObservationInput,
    ],
    Field(discriminator="type"),
]


class PersonEventInput(StrictClinicalSchema):
    person_id: UUID
    event_type: PersonEventType
    event_date: Date


class VisitCreateInput(StrictClinicalSchema):
    household_id: UUID
    visited_at: datetime
    notes: str | None = None
    people_present: list[UUID] = Field(default_factory=list, max_length=100)
    changes_since_last_time: list[PersonEventInput] = Field(default_factory=list, max_length=100)

    @field_validator("visited_at")
    @classmethod
    def normalize_visited_at(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("visited_at must include a timezone")
        return value.astimezone(timezone.utc)

    @model_validator(mode="after")
    def unique_people_present(self):
        if len(self.people_present) != len(set(self.people_present)):
            raise ValueError("people_present cannot contain duplicate IDs")
        return self


class EncounterCreateInput(StrictClinicalSchema):
    person_id: UUID
    symptoms_text: str | None = None
    medicine_changes: str | None = None
    referral_flag: StrictBool = False
    follow_up_date: Date | None = None
    observations: list[ObservationInput] = Field(default_factory=list, max_length=100)


class ObservationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    encounter_id: UUID
    type: ObservationType
    value: Decimal
    value_secondary: Decimal | None
    unit: str
    glucose_context: GlucoseContext | None
    measured_at: datetime
    source: ObservationSource
    device_id: UUID | None
    client_id: UUID
    amends_id: UUID | None
    created_at: datetime


class EncounterRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    visit_id: UUID
    person_id: UUID
    symptoms_text: str | None
    medicine_changes: str | None
    referral_flag: bool
    follow_up_date: Date | None
    observations: list[ObservationRead] = Field(default_factory=list)


class PersonEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    person_id: UUID
    visit_id: UUID
    event_type: PersonEventType
    event_date: Date


class VisitRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    household_id: UUID
    worker_id: UUID
    facility_id: UUID
    visited_at: datetime
    notes: str | None
    people_present: list[PersonRead]
    changes_since_last_time: list[PersonEventRead]
    encounters: list[EncounterRead]


class VisitHistoryItem(BaseModel):
    visit: VisitRead
    encounter: EncounterRead | None


class MedicineEntry(StrictClinicalSchema):
    name: str = Field(min_length=1, max_length=200)
    dose_as_told: str = Field(min_length=1, max_length=200)
    start_date: Date


class PastCareEntry(StrictClinicalSchema):
    kind: Literal["surgery", "hospital_stay"]
    details: str = Field(min_length=1, max_length=1000)
    date: Date | None = None


class FamilyHistoryEntry(StrictClinicalSchema):
    condition: str = Field(min_length=1, max_length=200)
    relationship: str = Field(min_length=1, max_length=100)


class HealthProfileInput(StrictClinicalSchema):
    conditions: list[str] = Field(default_factory=list, max_length=100)
    medicines: list[MedicineEntry] = Field(default_factory=list, max_length=100)
    allergies: list[str] = Field(default_factory=list, max_length=100)
    past_surgeries_or_hospital_stays: list[PastCareEntry] = Field(default_factory=list, max_length=100)
    family_history: list[FamilyHistoryEntry] = Field(default_factory=list, max_length=100)
    tobacco_habits: str | None = Field(default=None, max_length=2000)
    alcohol_habits: str | None = Field(default=None, max_length=2000)
    disability: str | None = Field(default=None, max_length=2000)
    notes_for_doctor: str | None = Field(default=None, max_length=10000)


class HealthProfileSnapshot(HealthProfileInput):
    model_config = ConfigDict(from_attributes=True)

    person_id: UUID
    version: int = Field(gt=0)
    created_at: datetime


class VisitSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    household_id: UUID
    worker_id: UUID
    facility_id: UUID
    visited_at: datetime
    notes: str | None


class VisitDetail(VisitSummary):
    people_present: list[PersonRead]
    changes_since_last_time: list[PersonEventRead]
    encounters: list[EncounterRead]


class PersonVisitItem(BaseModel):
    visit: VisitSummary
    encounter: EncounterRead | None
