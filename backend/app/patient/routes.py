from dataclasses import dataclass
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db.session import get_db
from app.models.encounter import Encounter
from app.models.household import Household
from app.models.observation import Observation
from app.models.person import Person, PersonStatus
from app.models.review import Review, ReviewStatus
from app.models.visit import Visit
from app.patient.schemas import (
    EmailLinkAck,
    EmailLinkRequest,
    EmailLinkVerifyRequest,
    GoogleSignInRequest,
    PatientFamilyResponse,
    PatientMemberSummary,
    PatientReading,
    PatientTokenResponse,
    PatientVisitSummary,
)
from app.patient.tokens import (
    consume_email_link_token,
    create_email_link_token,
    create_patient_access_token,
    decode_patient_access_token,
)
from app.security import enforce_sensitive_rate_limit
from app.services.audit import record_audit
from app.services.email import EmailSender, get_email_sender

router = APIRouter(prefix="/api/v1/patient", tags=["patient portal"])
_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class PatientPrincipal:
    head_person_id: UUID
    household_id: UUID


def verify_google_id_token(id_token: str) -> str:
    """Verify a Google ID token and return its verified lowercase email address."""
    expected_aud = settings.google_oauth_client_id
    if not expected_aud:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is not configured",
        )
    try:
        response = httpx.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": id_token},
            timeout=5.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in verification unavailable",
        ) from exc

    if response.status_code != 200:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Google sign-in token")
    data = response.json()
    if data.get("aud") != expected_aud or str(data.get("email_verified")).lower() != "true":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Google sign-in token")
    email = data.get("email")
    if not isinstance(email, str) or "@" not in email:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Google sign-in token")
    return email.strip().casefold()


def get_google_email_verifier():
    return verify_google_id_token


def require_patient(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> PatientPrincipal:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Please sign in again",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise unauthorized
    try:
        head_id, household_id = decode_patient_access_token(credentials.credentials)
    except (ValueError, RuntimeError):
        raise unauthorized
    return PatientPrincipal(head_person_id=head_id, household_id=household_id)


def _find_verified_head_by_email(db: Session, email: str) -> tuple[Person, Household] | None:
    normalized = email.strip().casefold()
    row = db.execute(
        select(Person, Household)
        .join(Household, Household.head_person_id == Person.id)
        .where(
            Person.email == normalized,
            Person.email_verified_at.is_not(None),
            Person.status == PersonStatus.active,
        )
        .limit(1)
    ).first()
    if row is None:
        return None
    return row[0], row[1]


def _issue_patient_token(db: Session, head: Person, household: Household, action: str) -> PatientTokenResponse:
    token = create_patient_access_token(head.id, household.id)
    record_audit(
        db,
        actor_id=None,
        action=action,
        resource_type="household",
        resource_id=household.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()
    return PatientTokenResponse(
        access_token=token,
        expires_in=settings.patient_session_ttl_seconds,
    )


@router.post("/auth/google", response_model=PatientTokenResponse)
def patient_google_login(
    payload: GoogleSignInRequest,
    request: Request,
    db: Session = Depends(get_db),
    verifier=Depends(get_google_email_verifier),
) -> PatientTokenResponse:
    enforce_sensitive_rate_limit(request, "patient_google_login", limit=settings.login_rate_limit_per_minute)
    email = verifier(payload.id_token)
    found = _find_verified_head_by_email(db, email)
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="No verified household head matches this email address",
        )
    head, household = found
    return _issue_patient_token(db, head, household, "patient.login_google")


@router.post("/auth/email-link", response_model=EmailLinkAck)
def request_patient_email_link(
    payload: EmailLinkRequest,
    request: Request,
    db: Session = Depends(get_db),
    sender: EmailSender = Depends(get_email_sender),
) -> EmailLinkAck:
    enforce_sensitive_rate_limit(request, "patient_email_link", limit=5)
    found = _find_verified_head_by_email(db, payload.email)
    if found is not None:
        head, household = found
        token = create_email_link_token(head.id, household.id)
        base_url = settings.patient_web_url.rstrip("/")
        # Fragment keeps the one-time token out of HTTP referers and server logs.
        link = f"{base_url}/#token={token}"
        sender.send_patient_login_link(recipient=head.email, link=link)
        record_audit(
            db,
            actor_id=None,
            action="patient.email_link_requested",
            resource_type="household",
            resource_id=household.id,
            facility_id=household.primary_facility_id,
            result="success",
        )
        db.commit()
    return EmailLinkAck()


@router.post("/auth/email-link/verify", response_model=PatientTokenResponse)
def verify_patient_email_link(
    payload: EmailLinkVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> PatientTokenResponse:
    enforce_sensitive_rate_limit(request, "patient_email_link_verify", limit=settings.login_rate_limit_per_minute)
    try:
        head_id, household_id = consume_email_link_token(payload.token)
    except (ValueError, RuntimeError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="This sign-in link is invalid or expired")

    household = db.get(Household, household_id)
    head = db.get(Person, head_id)
    if (
        household is None
        or head is None
        or household.head_person_id != head.id
        or head.email_verified_at is None
        or head.status != PersonStatus.active
    ):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="This sign-in link is invalid or expired")

    return _issue_patient_token(db, head, household, "patient.login_email_link")


@router.get("/family", response_model=PatientFamilyResponse)
def get_patient_family(
    principal: PatientPrincipal = Depends(require_patient),
    db: Session = Depends(get_db),
) -> PatientFamilyResponse:
    household = db.get(Household, principal.household_id)
    if household is None or household.head_person_id != principal.head_person_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please sign in again")

    people = db.scalars(
        select(Person)
        .where(Person.household_id == household.id)
        .order_by(Person.created_at.asc(), Person.id.asc())
    ).all()
    visible = [
        PatientMemberSummary(
            id=person.id,
            full_name=person.full_name,
            relationship_to_head=person.relationship_to_head,
            status=person.status,
            is_head=person.id == household.head_person_id,
        )
        for person in people
        if person.id == household.head_person_id or person.visible_to_head
    ]
    record_audit(
        db,
        actor_id=None,
        action="patient.family_read",
        resource_type="household",
        resource_id=household.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()
    return PatientFamilyResponse(
        house_name=household.house_name,
        village_or_ward=household.village_or_ward,
        members=visible,
    )


@router.get("/people/{person_id}/visits", response_model=list[PatientVisitSummary])
def get_patient_person_visits(
    person_id: UUID,
    principal: PatientPrincipal = Depends(require_patient),
    db: Session = Depends(get_db),
) -> list[PatientVisitSummary]:
    household = db.get(Household, principal.household_id)
    if household is None or household.head_person_id != principal.head_person_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Please sign in again")

    person = db.get(Person, person_id)
    if person is None or person.household_id != household.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Family member not found")
    if person.id != household.head_person_id and not person.visible_to_head:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have permission to view this member")

    rows = db.execute(
        select(Visit, Encounter, Review)
        .join(Encounter, Encounter.visit_id == Visit.id)
        .outerjoin(Review, Review.visit_id == Visit.id)
        .where(Encounter.person_id == person.id, Visit.household_id == household.id)
        .order_by(Visit.visited_at.desc(), Visit.id.desc())
    ).all()

    results: list[PatientVisitSummary] = []
    for visit, encounter, review in rows:
        observations = db.scalars(
            select(Observation)
            .where(Observation.encounter_id == encounter.id)
            .order_by(Observation.measured_at.asc(), Observation.created_at.asc(), Observation.id.asc())
        ).all()
        results.append(
            PatientVisitSummary(
                visit_id=visit.id,
                visited_at=visit.visited_at,
                review_status=review.status if review else ReviewStatus.pending,
                doctor_note=review.note if review else None,
                follow_up_date=review.follow_up_date if review else None,
                readings=[
                    PatientReading(
                        type=obs.type,
                        value=obs.value,
                        value_secondary=obs.value_secondary,
                        unit=obs.unit,
                        glucose_context=obs.glucose_context,
                        measured_at=obs.measured_at,
                    )
                    for obs in observations
                ],
            )
        )

    record_audit(
        db,
        actor_id=None,
        action="patient.visits_read",
        resource_type="person",
        resource_id=person.id,
        facility_id=household.primary_facility_id,
        result="success",
    )
    db.commit()
    return results
