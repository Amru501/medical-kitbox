from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from app.auth.tokens import create_access_token
from app.config import settings
from app.db.session import get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.encounter import Encounter
from app.models.household import Household
from app.models.observation import GlucoseContext, Observation, ObservationSource, ObservationType
from app.models.person import Person, PersonStatus
from app.models.review import Review, ReviewStatus
from app.models.visit import Visit
from app.patient.routes import get_google_email_verifier
from app.services.email import get_email_sender


SYNTHETIC_SECRET = "synthetic-patient-test-secret-0123456789abcdef"


@pytest.fixture(autouse=True)
def _preserve_overrides(monkeypatch):
    monkeypatch.setattr(settings, "auth_signing_secret", SYNTHETIC_SECRET)
    monkeypatch.setattr(settings, "patient_web_url", "http://patient.example.test")
    monkeypatch.setattr(settings, "login_rate_limit_per_minute", 50)
    previous = app.dependency_overrides.copy()
    try:
        yield
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


class _Result:
    def __init__(self, rows):
        self._rows = rows

    def first(self):
        return self._rows[0] if self._rows else None

    def all(self):
        return list(self._rows)


class _FakeDB:
    def __init__(self, *, objects: dict, head: Person, household: Household,
                 people: list[Person], visit_rows: list, observations: list[Observation]):
        self.objects = dict(objects)
        self.head = head
        self.household = household
        self.people = list(people)
        self.visit_rows = list(visit_rows)
        self.observations = list(observations)
        self.audits: list[AuditLog] = []

    def get(self, model, ident):
        return self.objects.get((model, ident))

    def execute(self, stmt):
        sql = str(stmt)
        if "FROM people JOIN households" in sql:
            return _Result([(self.head, self.household)])
        return _Result(self.visit_rows)

    def scalars(self, stmt):
        sql = str(stmt)
        if "FROM observations" in sql:
            return _Result(self.observations)
        return _Result(self.people)

    def add(self, obj):
        if isinstance(obj, AuditLog):
            self.audits.append(obj)

    def flush(self):
        pass

    def commit(self):
        pass


class _RecordingEmailSender:
    def __init__(self):
        self.links: list[tuple[str, str]] = []

    def send_verification_code(self, *, recipient: str, code: str) -> None:
        del recipient, code

    def send_report(self, *, recipient: str, subject: str, body: str, filename: str, pdf_bytes: bytes) -> None:
        del recipient, subject, body, filename, pdf_bytes

    def send_patient_login_link(self, *, recipient: str, link: str) -> None:
        self.links.append((recipient, link))


def _fixture():
    facility_id = uuid4()
    household_id = uuid4()
    head_id = uuid4()
    hidden_id = uuid4()
    visit_id = uuid4()
    encounter_id = uuid4()

    head = Person(
        id=head_id,
        household_id=household_id,
        full_name="Head Synthetic",
        date_of_birth=datetime(1985, 1, 1).date(),
        sex="female",
        relationship_to_head="self",
        blood_group="unknown",
        email="head@example.test",
        email_verified_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        status=PersonStatus.active,
        visible_to_head=True,
        notes_for_doctor="SECRET_DOCTOR_ONLY_NOTE",
    )
    hidden = Person(
        id=hidden_id,
        household_id=household_id,
        full_name="Hidden Adult Synthetic",
        date_of_birth=datetime(1998, 1, 1).date(),
        sex="male",
        relationship_to_head="son",
        blood_group="unknown",
        status=PersonStatus.active,
        visible_to_head=False,
        notes_for_doctor="HIDDEN_NOTE",
    )
    household = Household(
        id=household_id,
        house_name="Mango House",
        building_number="7",
        village_or_ward="East Ward",
        primary_facility_id=facility_id,
        head_person_id=head_id,
    )
    visit = Visit(
        id=visit_id,
        household_id=household_id,
        worker_id=uuid4(),
        facility_id=facility_id,
        visited_at=datetime(2026, 5, 10, 9, 0, tzinfo=timezone.utc),
        notes="INTERNAL_VISIT_NOTE",
    )
    encounter = Encounter(
        id=encounter_id,
        visit_id=visit_id,
        person_id=head_id,
        symptoms_text="DOCTOR_ONLY_SYMPTOM",
        medicine_changes="DOCTOR_ONLY_MED",
        referral_flag=True,
    )
    review = Review(
        id=uuid4(),
        visit_id=visit_id,
        doctor_id=uuid4(),
        status=ReviewStatus.reviewed,
        note="Drink water and visit the clinic next week.",
        follow_up_date=datetime(2026, 6, 1).date(),
        referral_flag=True,
    )
    obs = Observation(
        id=uuid4(),
        encounter_id=encounter_id,
        type=ObservationType.glucose,
        value=Decimal("104"),
        unit="test-unit",
        glucose_context=GlucoseContext.fasting,
        measured_at=datetime(2026, 5, 10, 9, 5, tzinfo=timezone.utc),
        source=ObservationSource.manual,
        client_id=uuid4(),
    )
    db = _FakeDB(
        objects={
            (Household, household_id): household,
            (Person, head_id): head,
            (Person, hidden_id): hidden,
        },
        head=head,
        household=household,
        people=[head, hidden],
        visit_rows=[(visit, encounter, review)],
        observations=[obs],
    )
    return db, head, hidden


def test_patient_google_login_visibility_and_no_doctor_only_fields():
    db, head, hidden = _fixture()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_google_email_verifier] = lambda: (lambda _t: "head@example.test")
    client = TestClient(app)

    # Staff token cannot access patient endpoints.
    staff_token = create_access_token(uuid4(), uuid4())
    assert client.get("/api/v1/patient/family", headers={"Authorization": f"Bearer {staff_token}"}).status_code == 401

    login = client.post("/api/v1/patient/auth/google", json={"id_token": "x" * 30})
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    family = client.get("/api/v1/patient/family", headers=headers)
    assert family.status_code == 200
    body = family.json()
    assert body["house_name"] == "Mango House"
    assert [m["id"] for m in body["members"]] == [str(head.id)]
    assert "SECRET_DOCTOR_ONLY_NOTE" not in family.text
    assert "Hidden Adult Synthetic" not in family.text

    # Hidden adult returns 403.
    assert client.get(f"/api/v1/patient/people/{hidden.id}/visits", headers=headers).status_code == 403

    visits = client.get(f"/api/v1/patient/people/{head.id}/visits", headers=headers)
    assert visits.status_code == 200
    text = visits.text
    assert "104" in text and "test-unit" in text
    assert "Drink water and visit the clinic next week." in text
    for forbidden in (
        "DOCTOR_ONLY_SYMPTOM",
        "DOCTOR_ONLY_MED",
        "INTERNAL_VISIT_NOTE",
        "SECRET_DOCTOR_ONLY_NOTE",
        "referral_flag",
        "worker_id",
        "device_id",
        "client_id",
        "amends_id",
    ):
        assert forbidden not in text


def test_patient_email_link_is_fragment_based_and_single_use():
    db, _head, _hidden = _fixture()
    sender = _RecordingEmailSender()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_email_sender] = lambda: sender
    client = TestClient(app)

    req = client.post("/api/v1/patient/auth/email-link", json={"email": "head@example.test"})
    assert req.status_code == 200
    assert req.json() == {"status": "if_eligible_link_sent"}
    assert len(sender.links) == 1
    _recipient, link = sender.links[0]
    assert "/#token=" in link
    token = link.split("#token=", 1)[1]

    # First verify succeeds.
    first = client.post("/api/v1/patient/auth/email-link/verify", json={"token": token})
    assert first.status_code == 200
    assert "access_token" in first.json()

    # Replay fails.
    second = client.post("/api/v1/patient/auth/email-link/verify", json={"token": token})
    assert second.status_code == 401
