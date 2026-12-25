from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class AuditLogItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    actor_id: UUID | None
    action: str
    resource_type: str
    resource_id: UUID | None
    facility_id: UUID | None
    timestamp: datetime
    result: str
    metadata: dict[str, Any] | None = Field(validation_alias="event_metadata")


class AuditLogPage(BaseModel):
    items: list[AuditLogItem]
    total: int
    offset: int
    limit: int
