from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints, model_validator

from app.models.person import PersonStatus


class StrictSchema(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class HouseholdCreate(StrictSchema):
    house_name: str = Field(min_length=1, max_length=200)
    building_number: str = Field(min_length=1, max_length=100)
    village_or_ward: str = Field(min_length=1, max_length=200)


EmailAddress = Annotated[str, StringConstraints(min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")]


class PersonCreate(StrictSchema):
    full_name: str = Field(min_length=1, max_length=200)
    date_of_birth: date
    sex: str = Field(min_length=1, max_length=50)
    relationship_to_head: str = Field(min_length=1, max_length=100)
    blood_group: str = Field(min_length=1, max_length=20)
    phone: str | None = Field(default=None, max_length=50)
    email: EmailAddress | None = None
    is_pregnant: StrictBool | None = None
    notes_for_doctor: str | None = None


class PersonPatch(StrictSchema):
    full_name: str | None = Field(default=None, min_length=1, max_length=200)
    date_of_birth: date | None = None
    sex: str | None = Field(default=None, min_length=1, max_length=50)
    relationship_to_head: str | None = Field(default=None, min_length=1, max_length=100)
    blood_group: str | None = Field(default=None, min_length=1, max_length=20)
    phone: str | None = Field(default=None, max_length=50)
    email: EmailAddress | None = None
    is_pregnant: StrictBool | None = None
    notes_for_doctor: str | None = None

    @model_validator(mode="after")
    def validate_patch(self):
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided")
        non_nullable_fields = {
            "full_name", "date_of_birth", "sex", "relationship_to_head", "blood_group"
        }
        if any(getattr(self, field) is None for field in self.model_fields_set & non_nullable_fields):
            raise ValueError("Required person fields cannot be cleared")
        return self


class PersonStatusChange(StrictSchema):
    status: Literal["deceased", "moved"]
    status_date: date


class SetHouseholdHead(StrictSchema):
    person_id: UUID


class AdultVisibility(StrictSchema):
    # Caller identifies the consenting adult; the server validates household membership.
    # TODO: add an age check only after the project defines an applicable adulthood rule.
    person_id: UUID
    visible_to_head: StrictBool


class HouseholdConsent(StrictSchema):
    consent_given: StrictBool
    adult_visibility: list[AdultVisibility] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def no_visibility_when_withdrawn(self):
        if not self.consent_given and any(item.visible_to_head for item in self.adult_visibility):
            raise ValueError("Visibility cannot be enabled when household consent is withdrawn")
        return self


class EmailVerificationCodeInput(StrictSchema):
    code: str = Field(pattern=r"^\d{6}$")


class HouseholdSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    house_name: str
    building_number: str
    village_or_ward: str
    primary_facility_id: UUID
    consent_recorded_at: datetime | None
    head_person_id: UUID | None
    created_at: datetime
    updated_at: datetime


class PersonRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    household_id: UUID
    full_name: str
    date_of_birth: date
    sex: str
    relationship_to_head: str
    blood_group: str
    phone: str | None
    email: str | None
    email_verified_at: datetime | None
    is_pregnant: bool | None
    status: PersonStatus
    status_date: date | None
    visible_to_head: bool
    notes_for_doctor: str | None
    created_at: datetime
    updated_at: datetime


class HouseholdDetail(HouseholdSummary):
    people: list[PersonRead]


class HouseholdPage(BaseModel):
    items: list[HouseholdSummary]
    total: int
    offset: int
    limit: int


class MessageResponse(BaseModel):
    status: str
