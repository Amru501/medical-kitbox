from datetime import date
from uuid import UUID

from sqlalchemy import Boolean, Date, ForeignKey, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base
from app.models.base import UUIDTimestampMixin


class Encounter(UUIDTimestampMixin, Base):
    __tablename__ = "encounters"
    __table_args__ = (UniqueConstraint("visit_id", "person_id"),)

    visit_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("visits.id", ondelete="RESTRICT"), nullable=False
    )
    person_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("people.id", ondelete="RESTRICT"), nullable=False
    )
    symptoms_text: Mapped[str | None] = mapped_column(Text)
    medicine_changes: Mapped[str | None] = mapped_column(Text)
    referral_flag: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    follow_up_date: Mapped[date | None] = mapped_column(Date)
