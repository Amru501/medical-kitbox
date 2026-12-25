from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool

from app.models.observation import ObservationType
from app.models.review import ReviewStatus


class ReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: ReviewStatus
    note: str | None = Field(default=None, max_length=10000)
    follow_up_date: date | None = None
    referral_flag: StrictBool = False


class ReviewRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    visit_id: UUID
    doctor_id: UUID
    status: ReviewStatus
    note: str | None
    follow_up_date: date | None
    referral_flag: bool
    reviewed_at: datetime | None


class HospitalVisitItem(BaseModel):
    id: UUID
    household_id: UUID
    worker_id: UUID
    visited_at: datetime
    review_status: ReviewStatus
    review_follow_up_date: date | None
    review_referral_flag: bool


class HospitalVisitPage(BaseModel):
    items: list[HospitalVisitItem]
    total: int
    offset: int
    limit: int


class DashboardCounts(BaseModel):
    pending: int
    reviewed: int
    needs_follow_up: int


class TrendPoint(BaseModel):
    observation_id: UUID
    measured_at: datetime
    value: Decimal
    value_secondary: Decimal | None
    unit: str


class WorkerFollowUpItem(BaseModel):
    visit_id: UUID
    person_id: UUID
    due_date: date
    referral_flag: bool
