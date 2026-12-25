from sqlalchemy import Boolean, String
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.db.session import Base
from app.models.base import UUIDTimestampMixin


class Device(UUIDTimestampMixin, Base):
    __tablename__ = "devices"

    code: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    device_type: Mapped[str] = mapped_column(String(100), nullable=False)
    firmware_version: Mapped[str | None] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
