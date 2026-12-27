import base64
from datetime import datetime, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.dependencies import require_role
from app.db.session import get_db
from app.households.access import require_assigned_worker
from app.models.encounter import Encounter
from app.models.facility import Facility
from app.models.household import Household
from app.models.observation import Observation
from app.models.person import Person
from app.models.report import VisitReport
from app.models.user import User, UserRole
from app.models.visit import Visit
from app.models.visit_member import VisitMember
from app.reports.pdf import (
    REPORT_EMAIL_BODY,
    REPORT_EMAIL_SUBJECT,
    VisitReportData,
    build_blank_visit_form_pdf,
    build_visit_report_pdf,
    encrypt_pdf_aes256,
    format_reading_row,
    generate_report_password,
    hash_report_password,
    report_filename,
)
from app.reports.schemas import ReportPasswordResponse
from app.security import enforce_sensitive_rate_limit
from app.services.audit import record_audit
from app.services.email import EmailSender, get_email_sender, send_report_with_retry

router = APIRouter(tags=["reports"])


def _load_report_context(
    db: Session,
    visit_id: UUID,
    person_id: UUID,
    user: User,
) -> tuple[Visit, Household, Facility, Person, list[Observation]]:
    visit = db.get(Visit, visit_id)
    if visit is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Visit not found")
    household = require_assigned_worker(db, visit.household_id, user)
    person = db.get(Person, person_id)
    if person is None or person.household_id != household.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person not found in household")

    present = db.scalar(
        select(VisitMember.id).where(
            VisitMember.visit_id == visit.id,
            VisitMember.person_id == person.id,
        )
    )
    encounter = db.scalar(
        select(Encounter).where(
            Encounter.visit_id == visit.id,
            Encounter.person_id == person.id,
        )
    )
    if present is None and encounter is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Person was not recorded on this visit")

    facility = db.get(Facility, visit.facility_id)
    if facility is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Facility not found")

    observations: list[Observation] = []
    if encounter is not None:
        observations = list(
            db.scalars(
                select(Observation)
                .where(Observation.encounter_id == encounter.id)
                .order_by(Observation.measured_at, Observation.created_at, Observation.id)
            ).all()
        )
    return visit, household, facility, person, observations


def _upsert_report_with_new_password(
    db: Session,
    *,
    visit: Visit,
    person: Person,
    user: User,
    now: datetime,
) -> tuple[VisitReport, str, bool]:
    password = generate_report_password()
    password_hash = hash_report_password(password)
    existing = db.scalar(
        select(VisitReport)
        .where(VisitReport.visit_id == visit.id, VisitReport.person_id == person.id)
        .with_for_update()
    )
    if existing is None:
        report_id = uuid4()
        report = VisitReport(
            id=report_id,
            visit_id=visit.id,
            person_id=person.id,
            facility_id=visit.facility_id,
            generated_by_id=user.id,
            filename=report_filename(report_id),
            password_hash=password_hash,
            password_rotated_at=now,
            email_attempts=0,
        )
        db.add(report)
        db.flush()
        return report, password, False

    existing.generated_by_id = user.id
    existing.password_hash = password_hash
    existing.password_rotated_at = now
    db.flush()
    return existing, password, True


def _build_encrypted_report(
    *,
    report: VisitReport,
    visit: Visit,
    facility: Facility,
    observations: list[Observation],
    password: str,
) -> bytes:
    data = VisitReportData(
        report_id=report.id,
        facility_name=facility.name,
        facility_code=facility.code,
        worker_id=visit.worker_id,
        visited_at_utc=visit.visited_at,
        readings=tuple(format_reading_row(obs) for obs in observations),
    )
    raw_pdf = build_visit_report_pdf(data)
    return encrypt_pdf_aes256(raw_pdf, password)


@router.post(
    "/api/v1/visits/{visit_id}/people/{person_id}/report",
    response_model=ReportPasswordResponse,
)
def generate_visit_report(
    visit_id: UUID,
    person_id: UUID,
    request: Request,
    include_pdf: bool = Query(default=False),
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """Create or regenerate a per-person, per-visit AES-256 PDF report and return its password once."""
    enforce_sensitive_rate_limit(request, "report_generate")
    visit, household, facility, person, observations = _load_report_context(db, visit_id, person_id, user)
    now = datetime.now(timezone.utc)
    report, password, regenerated = _upsert_report_with_new_password(
        db, visit=visit, person=person, user=user, now=now
    )
    encrypted_pdf = _build_encrypted_report(
        report=report, visit=visit, facility=facility, observations=observations, password=password
    )
    record_audit(
        db,
        actor_id=user.id,
        action="report.regenerate" if regenerated else "report.generate",
        resource_type="report",
        resource_id=report.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()

    payload = ReportPasswordResponse(
        report_id=report.id,
        filename=report.filename,
        password=password,
        password_rotated_at=report.password_rotated_at,
        emailed_at=report.emailed_at,
        email_attempts=report.email_attempts,
        pdf_base64=base64.b64encode(encrypted_pdf).decode("ascii") if include_pdf else None,
    )
    return JSONResponse(
        content=payload.model_dump(mode="json"),
        headers={"Cache-Control": "no-store"},
    )


@router.post(
    "/api/v1/visits/{visit_id}/people/{person_id}/report/email",
    response_model=ReportPasswordResponse,
)
def email_visit_report(
    visit_id: UUID,
    person_id: UUID,
    request: Request,
    user: User = Depends(require_role(UserRole.worker)),
    db: Session = Depends(get_db),
    sender: EmailSender = Depends(get_email_sender),
) -> JSONResponse:
    """Email the encrypted PDF only to a verified household head email; return the password once."""
    enforce_sensitive_rate_limit(request, "report_email")
    visit, household, facility, person, observations = _load_report_context(db, visit_id, person_id, user)

    head = db.get(Person, household.head_person_id) if household.head_person_id is not None else None
    if head is None or not head.email:
        record_audit(
            db,
            actor_id=user.id,
            action="report.email",
            resource_type="visit",
            resource_id=visit.id,
            facility_id=household.primary_facility_id,
            result="denied",
            metadata={"reason": "no_head_email"},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Verified household head email required",
        )
    if head.email_verified_at is None:
        record_audit(
            db,
            actor_id=user.id,
            action="report.email",
            resource_type="visit",
            resource_id=visit.id,
            facility_id=household.primary_facility_id,
            result="denied",
            metadata={"reason": "email_unverified"},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Household head email is not verified",
        )

    now = datetime.now(timezone.utc)
    report, password, _ = _upsert_report_with_new_password(
        db, visit=visit, person=person, user=user, now=now
    )
    encrypted_pdf = _build_encrypted_report(
        report=report, visit=visit, facility=facility, observations=observations, password=password
    )

    try:
        attempts = send_report_with_retry(
            sender,
            recipient=head.email,
            subject=REPORT_EMAIL_SUBJECT,
            body=REPORT_EMAIL_BODY,
            filename=report.filename,
            pdf_bytes=encrypted_pdf,
            max_attempts=3,
        )
    except Exception:
        report.email_attempts += 3
        record_audit(
            db,
            actor_id=user.id,
            action="report.email",
            resource_type="report",
            resource_id=report.id,
            facility_id=household.primary_facility_id,
            result="failure",
            metadata={"reason": "email_delivery_failed"},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Report email delivery failed",
        )

    report.email_attempts += attempts
    report.emailed_at = datetime.now(timezone.utc)
    record_audit(
        db,
        actor_id=user.id,
        action="report.email",
        resource_type="report",
        resource_id=report.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()

    payload = ReportPasswordResponse(
        report_id=report.id,
        filename=report.filename,
        password=password,
        password_rotated_at=report.password_rotated_at,
        emailed_at=report.emailed_at,
        email_attempts=report.email_attempts,
    )
    return JSONResponse(
        content=payload.model_dump(mode="json"),
        headers={"Cache-Control": "no-store"},
    )


@router.get("/api/v1/reports/blank-form")
def download_blank_visit_form(
    _user: User = Depends(require_role(UserRole.worker, UserRole.doctor, UserRole.hospital_admin)),
) -> Response:
    """Download a blank printable A4 sheet with two field visit forms per page."""
    pdf_bytes = build_blank_visit_form_pdf()
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="blank-visit-form.pdf"',
            "Cache-Control": "no-store",
        },
    )
