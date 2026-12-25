import enum
from datetime import date
from uuid import UUID

from sqlalchemy import Date, Enum, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base
from app.models.base import UUIDTimestampMixin


class PersonEventType(str, enum.Enum):
    new_member = "new_member"
    birth = "birth"
    death = "death"
    moved = "moved"


class PersonEvent(UUIDTimestampMixin, Base):
    __tablename__ = "person_events"

    person_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("people.id", ondelete="RESTRICT"), nullable=False
    )
    visit_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("visits.id", ondelete="RESTRICT"), nullable=False
    )
    event_type: Mapped[PersonEventType] = mapped_column(
        Enum(PersonEventType, name="person_event_type"), nullable=False
    )
    event_date: Mapped[date] = mapped_column(Date, nullable=False)
