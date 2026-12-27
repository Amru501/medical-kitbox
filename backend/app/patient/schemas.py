from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.observation import GlucoseContext, ObservationType
from app.models.person import PersonStatus
from app.models.review import ReviewStatus


class GoogleSignInRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id_token: str = Field(min_length=20, max_length=4096)


class EmailLinkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    email: str = Field(min_length=3, max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class EmailLinkVerifyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=20, max_length=2048)


class EmailLinkAck(BaseModel):
    status: str = "if_eligible_link_sent"


class PatientTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class PatientMemberSummary(BaseModel):
    id: UUID
    full_name: str
    relationship_to_head: str
    status: PersonStatus
    is_head: bool


class PatientFamilyResponse(BaseModel):
    house_name: str
    village_or_ward: str
    members: list[PatientMemberSummary]


class PatientReading(BaseModel):
    type: ObservationType
    value: Decimal
    value_secondary: Decimal | None = None
    unit: str
    glucose_context: GlucoseContext | None = None
    measured_at: datetime


class PatientVisitSummary(BaseModel):
    visit_id: UUID
    visited_at: datetime
    review_status: ReviewStatus
    doctor_note: str | None = None
    follow_up_date: date | None = None
    readings: list[PatientReading] = Field(default_factory=list)
