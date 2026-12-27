from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base
from app.models.base import UUIDTimestampMixin


class VisitReport(UUIDTimestampMixin, Base):
    """Per-person, per-visit PDF report metadata. Never stores plaintext passwords."""

    __tablename__ = "visit_reports"
    __table_args__ = (
        UniqueConstraint("visit_id", "person_id", name="uq_visit_reports_visit_person"),
        Index("ix_visit_reports_facility_id", "facility_id"),
    )

    visit_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("visits.id", ondelete="RESTRICT"), nullable=False
    )
    person_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("people.id", ondelete="RESTRICT"), nullable=False
    )
    facility_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("facilities.id", ondelete="RESTRICT"), nullable=False
    )
    generated_by_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    filename: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    # Argon2id hash of the most recently issued one-time PDF password.
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    password_rotated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    emailed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    email_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
