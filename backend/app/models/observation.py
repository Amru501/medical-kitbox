import enum
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, Enum, ForeignKey, Numeric, String, func, text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base


class ObservationType(str, enum.Enum):
    pulse = "pulse"
    spo2 = "spo2"
    temperature = "temperature"
    glucose = "glucose"
    muac = "muac"
    blood_pressure = "blood_pressure"


class GlucoseContext(str, enum.Enum):
    fasting = "fasting"
    random = "random"
    post_meal = "post_meal"


class ObservationSource(str, enum.Enum):
    device = "device"
    manual = "manual"


class Observation(Base):
    """Append-only clinical measurement. Corrections link through amends_id."""

    __tablename__ = "observations"
    __table_args__ = (
        CheckConstraint(
            "(type = 'glucose' AND glucose_context IS NOT NULL) OR "
            "(type <> 'glucose' AND glucose_context IS NULL)",
            name="glucose_context_matches_type",
        ),
        CheckConstraint(
            "(type = 'blood_pressure' AND value_secondary IS NOT NULL) OR "
            "(type <> 'blood_pressure' AND value_secondary IS NULL)",
            name="secondary_value_matches_type",
        ),
        CheckConstraint(
            "(source = 'device' AND device_id IS NOT NULL) OR "
            "(source = 'manual' AND device_id IS NULL)",
            name="device_source_matches_device_id",
        ),
    )

    id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    encounter_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("encounters.id", ondelete="RESTRICT"), nullable=False
    )
    type: Mapped[ObservationType] = mapped_column(
        Enum(ObservationType, name="observation_type"), nullable=False
    )
    value: Mapped[Decimal] = mapped_column(Numeric, nullable=False)
    value_secondary: Mapped[Decimal | None] = mapped_column(Numeric)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    glucose_context: Mapped[GlucoseContext | None] = mapped_column(
        Enum(GlucoseContext, name="glucose_context"), nullable=True
    )
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    source: Mapped[ObservationSource] = mapped_column(
        Enum(ObservationSource, name="observation_source"), nullable=False
    )
    device_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("devices.id", ondelete="RESTRICT"), nullable=True
    )
    client_id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), nullable=False, unique=True)
    amends_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("observations.id", ondelete="RESTRICT"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
