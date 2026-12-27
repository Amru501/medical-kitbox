from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
import io
import re
import secrets
from uuid import UUID

from argon2 import PasswordHasher, Type
import pikepdf
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

UNAMBIGUOUS_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"
REPORT_PASSWORD_LENGTH = 8
REPORT_FILENAME_PATTERN = re.compile(r"^report-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$")

REPORT_DISCLAIMER = "These are measurements only and not a diagnosis."
REPORT_DISCLAIMER_DETAIL = (
    "No clinical interpretation, range label, or treatment advice is included in this document."
)
REPORT_EMAIL_SUBJECT = "Your visit summary PDF"
REPORT_EMAIL_BODY = (
    "A password-protected visit summary PDF is attached. "
    "Ask your health worker for the password to open it. "
    "This document contains measurements only and is not a diagnosis."
)

_password_hasher = PasswordHasher(type=Type.ID)


@dataclass(frozen=True)
class ReadingRow:
    label: str
    value_text: str
    unit: str
    source: str
    measured_at_utc: datetime
    amended: bool = False


@dataclass(frozen=True)
class VisitReportData:
    report_id: UUID
    facility_name: str
    facility_code: str
    worker_id: UUID
    visited_at_utc: datetime
    readings: tuple[ReadingRow, ...]


def generate_report_password() -> str:
    """Return a random 8-character password using an unambiguous alphabet."""
    return "".join(secrets.choice(UNAMBIGUOUS_PASSWORD_ALPHABET) for _ in range(REPORT_PASSWORD_LENGTH))


def hash_report_password(password: str) -> str:
    """Hash a report password with Argon2id; never store plaintext passwords."""
    return _password_hasher.hash(password)


def verify_report_password_hash(password_hash: str, password: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, password)
    except Exception:
        return False


def report_filename(report_id: UUID) -> str:
    """Return a non-identifying filename derived only from the random report UUID."""
    return f"report-{report_id}.pdf"


def _format_decimal(value: Decimal | int | float) -> str:
    text = format(Decimal(str(value)), "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def format_reading_row(obs) -> ReadingRow:
    label = obs.type.value if hasattr(obs.type, "value") else str(obs.type)
    if getattr(obs, "glucose_context", None) is not None:
        ctx = obs.glucose_context.value if hasattr(obs.glucose_context, "value") else str(obs.glucose_context)
        label = f"{label} ({ctx})"
    value_text = _format_decimal(obs.value)
    if getattr(obs, "value_secondary", None) is not None:
        value_text = f"{value_text}/{_format_decimal(obs.value_secondary)}"
    source = obs.source.value if hasattr(obs.source, "value") else str(obs.source)
    measured = obs.measured_at
    if measured.tzinfo is None:
        measured = measured.replace(tzinfo=timezone.utc)
    else:
        measured = measured.astimezone(timezone.utc)
    return ReadingRow(
        label=label,
        value_text=value_text,
        unit=str(obs.unit),
        source=source,
        measured_at_utc=measured,
        amended=getattr(obs, "amends_id", None) is not None,
    )


def build_visit_report_pdf(data: VisitReportData) -> bytes:
    """Render a strictly one-page A4 PDF with measurements only (no diagnosis or labels)."""
    buffer = io.BytesIO()
    width, height = A4
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setTitle("Visit Measurement Summary")
    pdf.setAuthor("Smart Medical Kitbox")
    pdf.setSubject("Measurements only")

    margin = 16 * mm
    y = height - margin

    # Header band
    pdf.setFillColor(colors.HexColor("#115e59"))
    pdf.rect(margin, y - 16 * mm, width - 2 * margin, 16 * mm, stroke=0, fill=1)
    pdf.setFillColor(colors.white)
    pdf.setFont("Helvetica-Bold", 15)
    pdf.drawString(margin + 5 * mm, y - 7 * mm, "Visit Measurement Summary")
    pdf.setFont("Helvetica", 9)
    pdf.drawString(margin + 5 * mm, y - 12.5 * mm, f"Report ID: {data.report_id}")

    y -= 24 * mm
    pdf.setFillColor(colors.black)

    # Metadata block (facility, visit date, worker id)
    visited = data.visited_at_utc
    if visited.tzinfo is None:
        visited = visited.replace(tzinfo=timezone.utc)
    else:
        visited = visited.astimezone(timezone.utc)

    meta_rows = [
        ("Facility", f"{data.facility_name} ({data.facility_code})"),
        ("Visit date", visited.strftime("%Y-%m-%d %H:%M UTC")),
        ("Worker ID", str(data.worker_id)),
    ]
    pdf.setStrokeColor(colors.HexColor("#cbd5e1"))
    pdf.rect(margin, y - 22 * mm, width - 2 * margin, 22 * mm, stroke=1, fill=0)
    row_y = y - 6.5 * mm
    for label, value in meta_rows:
        pdf.setFont("Helvetica-Bold", 10)
        pdf.drawString(margin + 4 * mm, row_y, f"{label}:")
        pdf.setFont("Helvetica", 10)
        pdf.drawString(margin + 32 * mm, row_y, value[:85])
        row_y -= 6.5 * mm

    y -= 31 * mm

    # Measurements table header
    pdf.setFont("Helvetica-Bold", 11)
    pdf.drawString(margin, y, "Recorded Measurements")
    y -= 6 * mm

    col_x = [margin, margin + 52 * mm, margin + 84 * mm, margin + 108 * mm, margin + 132 * mm]
    table_width = width - 2 * margin
    pdf.setFillColor(colors.HexColor("#f1f5f9"))
    pdf.rect(margin, y - 7 * mm, table_width, 7 * mm, stroke=1, fill=1)
    pdf.setFillColor(colors.black)
    pdf.setFont("Helvetica-Bold", 9)
    headers = ["Measurement", "Value", "Unit", "Source", "Measured (UTC)"]
    for x, text in zip(col_x, headers):
        pdf.drawString(x + 2 * mm, y - 5 * mm, text)
    y -= 7 * mm

    max_rows = 24
    pdf.setFont("Helvetica", 8.5)
    if not data.readings:
        pdf.rect(margin, y - 8 * mm, table_width, 8 * mm, stroke=1, fill=0)
        pdf.drawString(margin + 2 * mm, y - 5.5 * mm, "No measurements recorded for this visit.")
        y -= 8 * mm
    else:
        shown = data.readings[:max_rows]
        row_h = 6.5 * mm
        for reading in shown:
            label = f"{reading.label} (amended)" if reading.amended else reading.label
            pdf.rect(margin, y - row_h, table_width, row_h, stroke=1, fill=0)
            pdf.drawString(col_x[0] + 2 * mm, y - 4.5 * mm, label[:30])
            pdf.drawString(col_x[1] + 2 * mm, y - 4.5 * mm, reading.value_text[:18])
            pdf.drawString(col_x[2] + 2 * mm, y - 4.5 * mm, reading.unit[:14])
            pdf.drawString(col_x[3] + 2 * mm, y - 4.5 * mm, reading.source[:12])
            pdf.drawString(col_x[4] + 2 * mm, y - 4.5 * mm, reading.measured_at_utc.strftime("%Y-%m-%d %H:%M"))
            y -= row_h
        if len(data.readings) > max_rows:
            pdf.setFont("Helvetica-Oblique", 8)
            pdf.drawString(
                margin,
                y - 5 * mm,
                f"Showing first {max_rows} of {len(data.readings)} measurements. Full record is stored at the facility.",
            )

    # Disclaimer footer box
    box_h = 18 * mm
    box_y = margin + 4 * mm
    pdf.setFillColor(colors.HexColor("#f8fafc"))
    pdf.setStrokeColor(colors.HexColor("#475569"))
    pdf.rect(margin, box_y, table_width, box_h, stroke=1, fill=1)
    pdf.setFillColor(colors.black)
    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawString(margin + 4 * mm, box_y + 11 * mm, REPORT_DISCLAIMER)
    pdf.setFont("Helvetica", 8.5)
    pdf.drawString(margin + 4 * mm, box_y + 5 * mm, REPORT_DISCLAIMER_DETAIL)

    pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def encrypt_pdf_aes256(pdf_bytes: bytes, user_password: str) -> bytes:
    """Encrypt PDF bytes in memory using pikepdf AES-256 (PDF 2.0, R=6)."""
    if not user_password:
        raise ValueError("Report password must not be empty")
    owner_password = secrets.token_urlsafe(32)
    output = io.BytesIO()
    with pikepdf.open(io.BytesIO(pdf_bytes)) as doc:
        doc.save(
            output,
            encryption=pikepdf.Encryption(user=user_password, owner=owner_password, R=6),
        )
    return output.getvalue()


def _draw_single_blank_form(pdf: canvas.Canvas, *, left: float, bottom: float, width: float, height: float) -> None:
    top = bottom + height
    pad = 4 * mm

    pdf.setStrokeColor(colors.HexColor("#334155"))
    pdf.setLineWidth(0.8)
    pdf.rect(left, bottom, width, height, stroke=1, fill=0)

    # Title bar
    pdf.setFont("Helvetica-Bold", 11)
    pdf.drawString(left + pad, top - 6.5 * mm, "Field Visit Form (Blank)")
    pdf.setFont("Helvetica", 7.5)
    pdf.drawRightString(left + width - pad, top - 6.5 * mm, REPORT_DISCLAIMER)
    pdf.line(left, top - 9 * mm, left + width, top - 9 * mm)

    # Metadata blanks
    y = top - 14.5 * mm
    pdf.setFont("Helvetica", 8)
    pdf.drawString(left + pad, y, "Facility: ______________________________")
    pdf.drawString(left + width * 0.54, y, "Visit date: ____ / ____ / ________")
    y -= 6.5 * mm
    pdf.drawString(left + pad, y, "Worker ID: ____________________________")
    pdf.drawString(left + width * 0.54, y, "Household / Ward: ________________")
    y -= 6.5 * mm
    pdf.drawString(left + pad, y, "Member name: _________________________")
    pdf.drawString(left + width * 0.54, y, "DOB / Age: _________  Sex: _______")
    y -= 6.5 * mm
    pdf.drawString(left + pad, y, "Present: [ ] Yes  [ ] No    Change: [ ] New member  [ ] Birth  [ ] Death  [ ] Moved    Date: ________")

    # Measurements table
    y -= 5 * mm
    col_x = [left + pad, left + 56 * mm, left + 92 * mm, left + 120 * mm, left + 148 * mm]
    table_w = width - 2 * pad
    pdf.setFillColor(colors.HexColor("#f1f5f9"))
    pdf.rect(left + pad, y - 6 * mm, table_w, 6 * mm, stroke=1, fill=1)
    pdf.setFillColor(colors.black)
    pdf.setFont("Helvetica-Bold", 7.5)
    for x, heading in zip(col_x, ["Measurement", "Value", "Unit", "Source (D / M)", "Time"]):
        pdf.drawString(x + 1.5 * mm, y - 4.2 * mm, heading)
    y -= 6 * mm

    reading_labels = [
        "Pulse",
        "SpO2",
        "Temperature",
        "Glucose [ ]F [ ]R [ ]P",
        "MUAC (if eligible)",
        "Blood pressure (opt.)",
    ]
    row_h = 8 * mm
    pdf.setFont("Helvetica", 7.5)
    for label in reading_labels:
        pdf.rect(left + pad, y - row_h, table_w, row_h, stroke=1, fill=0)
        for cx in col_x[1:]:
            pdf.line(cx, y, cx, y - row_h)
        pdf.drawString(col_x[0] + 1.5 * mm, y - 5.2 * mm, label)
        y -= row_h

    # Clinical notes & referral
    y -= 6 * mm
    pdf.setFont("Helvetica", 8)
    pdf.drawString(left + pad, y, "Symptoms: __________________________________________________________________________")
    y -= 7 * mm
    pdf.drawString(left + pad, y, "Medicine changes: ___________________________________________________________________")
    y -= 7 * mm
    pdf.drawString(left + pad, y, "Referral needed:  [ ] Yes   [ ] No        Follow-up date: ____ / ____ / ________")
    y -= 7 * mm
    pdf.drawString(left + pad, y, "Consent on record: [ ] Yes  [ ] No        Signature / Initials: _____________________")


def build_blank_visit_form_pdf() -> bytes:
    """Render a blank printable one-page A4 sheet with two identical field visit forms."""
    buffer = io.BytesIO()
    width, height = A4
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setTitle("Blank Field Visit Form (2 per A4)")
    pdf.setAuthor("Smart Medical Kitbox")

    margin_x = 10 * mm
    margin_y = 8 * mm
    form_w = width - 2 * margin_x
    gap = 10 * mm
    form_h = (height - 2 * margin_y - gap) / 2

    # Top form
    _draw_single_blank_form(pdf, left=margin_x, bottom=margin_y + form_h + gap, width=form_w, height=form_h)

    # Dashed cut line
    cut_y = margin_y + form_h + gap / 2
    pdf.saveState()
    pdf.setDash(4, 3)
    pdf.setStrokeColor(colors.HexColor("#64748b"))
    pdf.line(margin_x, cut_y, width - margin_x, cut_y)
    pdf.restoreState()
    pdf.setFont("Helvetica", 7)
    pdf.setFillColor(colors.HexColor("#64748b"))
    pdf.drawCentredString(width / 2, cut_y + 1.2 * mm, "Cut along this line")
    pdf.setFillColor(colors.black)

    # Bottom form
    _draw_single_blank_form(pdf, left=margin_x, bottom=margin_y, width=form_w, height=form_h)

    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
