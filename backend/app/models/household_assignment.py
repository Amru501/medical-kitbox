from datetime import datetime
from uuid import UUID

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base
from app.models.base import UUIDTimestampMixin


class HouseholdAssignment(UUIDTimestampMixin, Base):
    __tablename__ = "household_assignments"
    __table_args__ = (
        Index("ix_household_assignments_worker_id", "worker_id"),
        Index(
            "uq_household_assignments_active_pair",
            "household_id",
            "worker_id",
            unique=True,
            postgresql_where=text("active"),
        ),
    )

    household_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("households.id", ondelete="RESTRICT"), nullable=False
    )
    worker_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
