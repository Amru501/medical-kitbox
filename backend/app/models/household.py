from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, String
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base
from app.models.base import UUIDTimestampMixin


class Household(UUIDTimestampMixin, Base):
    __tablename__ = "households"
    __table_args__ = (Index("ix_households_primary_facility_id", "primary_facility_id"),)

    house_name: Mapped[str] = mapped_column(String(200), nullable=False)
    building_number: Mapped[str] = mapped_column(String(100), nullable=False)
    village_or_ward: Mapped[str] = mapped_column(String(200), nullable=False)
    primary_facility_id: Mapped[UUID] = mapped_column(
        ForeignKey("facilities.id", ondelete="RESTRICT"), nullable=False
    )
    consent_recorded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    head_person_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey(
            "people.id",
            ondelete="RESTRICT",
            use_alter=True,
            name="fk_households_head_person_id_people",
        ),
        nullable=True,
    )
