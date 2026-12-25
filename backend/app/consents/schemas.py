from datetime import datetime
from enum import Enum
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.consent import ConsentStatus


class ConsentScope(str, Enum):
    visits = "visits"
    health_profile = "health_profile"
    observations = "observations"


class ConsentRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    person_id: UUID
    purpose: str = Field(min_length=1, max_length=2000)
    data_scope: list[ConsentScope] = Field(min_length=1, max_length=3)
    duration_days: int = Field(ge=1, le=365)
    consent_text_version: str = Field(min_length=1, max_length=80)
    method: str = Field(min_length=1, max_length=80)


class ConsentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    person_id: UUID
    source_facility_id: UUID
    recipient_facility_id: UUID
    purpose: str
    data_scope: list[str]
    duration_days: int
    consent_text_version: str
    method: str
    status: ConsentStatus
    requested_at: datetime
    decided_at: datetime | None

