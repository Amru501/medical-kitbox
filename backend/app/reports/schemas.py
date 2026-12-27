from datetime import datetime
from uuid import UUID

from pydantic import BaseModel


class ReportPasswordResponse(BaseModel):
    report_id: UUID
    filename: str
    password: str
    password_rotated_at: datetime
    emailed_at: datetime | None = None
    email_attempts: int = 0
    pdf_base64: str | None = None
