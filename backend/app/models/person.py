import enum
from datetime import date, datetime
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, Enum, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base
from app.models.base import UUIDTimestampMixin


class PersonStatus(str, enum.Enum):
    active = "active"
    deceased = "deceased"
    moved = "moved"


class Person(UUIDTimestampMixin, Base):
    __tablename__ = "people"
    __table_args__ = (Index("ix_people_household_id", "household_id"),)

    household_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("households.id", ondelete="RESTRICT"), nullable=False
    )
    # Identity data requiring field-level encryption later: full_name, date_of_birth, phone, and email.
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    date_of_birth: Mapped[date] = mapped_column(Date, nullable=False)
    sex: Mapped[str] = mapped_column(String(50), nullable=False)
    relationship_to_head: Mapped[str] = mapped_column(String(100), nullable=False)
    blood_group: Mapped[str] = mapped_column(String(20), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(50))
    email: Mapped[str | None] = mapped_column(String(320))
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_pregnant: Mapped[bool | None] = mapped_column(Boolean)
    status: Mapped[PersonStatus] = mapped_column(
        Enum(PersonStatus, name="person_status"), nullable=False, default=PersonStatus.active,
        server_default="active",
    )
    status_date: Mapped[date | None] = mapped_column(Date)
    visible_to_head: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    notes_for_doctor: Mapped[str | None] = mapped_column(Text)
