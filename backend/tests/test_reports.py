import base64
from datetime import datetime, timezone
from decimal import Decimal
import io
import re
from types import SimpleNamespace
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
import pymupdf  # test inspection only
import pikepdf
import pytest

from app.auth.dependencies import require_user
from app.db.session import get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.encounter import Encounter
from app.models.facility import Facility
from app.models.household import Household
from app.models.household_assignment import HouseholdAssignment
from app.models.observation import GlucoseContext, Observation, ObservationSource, ObservationType
from app.models.person import Person, PersonStatus
from app.models.report import VisitReport
from app.models.user import User, UserRole
from app.models.visit import Visit
from app.models.visit_member import VisitMember
from app.reports.pdf import (
    REPORT_DISCLAIMER,
    REPORT_EMAIL_BODY,
    REPORT_EMAIL_SUBJECT,
    REPORT_FILENAME_PATTERN,
    UNAMBIGUOUS_PASSWORD_ALPHABET,
    ReadingRow,
    VisitReportData,
    build_blank_visit_form_pdf,
    build_visit_report_pdf,
    encrypt_pdf_aes256,
    generate_report_password,
    hash_report_password,
    report_filename,
    verify_report_password_hash,
)
from app.services.email import ConsoleEmailSender, SESEmailSender, get_email_sender, send_report_with_retry


SYNTHETIC_NAME = "Aarav Synthetic Example"
SYNTHETIC_PHONE = "9876543210"
SYNTHETIC_EMAIL = "head.synthetic@example.test"


def _extract_text(pdf_bytes: bytes) -> tuple[int, tuple[float, float], str]:
    with pymupdf.open(stream=pdf_bytes, filetype="pdf") as doc:
        rect = doc[0].rect
        return len(doc), (rect.width, rect.height), "\n".join(page.get_text() for page in doc)


class _FakeScalarResult:
    def __init__(self, items):
        self._items = items

    def all(self):
        return list(self._items)


class _FakeDB:
    """Minimal in-memory SQLAlchemy Session double for route tests without PostgreSQL."""

    def __init__(self, *, objects: dict, observations: list[Observation], assignments: list[HouseholdAssignment],
                 visit_members: list[VisitMember], encounters: list[Encounter]):
        self.objects = dict(objects)
        self.observations = list(observations)
        self.assignments = list(assignments)
        self.visit_members = list(visit_members)
        self.encounters = list(encounters)
        self.reports: list[VisitReport] = []
        self.audits: list[AuditLog] = []
        self.committed = 0

    def get(self, model, ident):
        return self.objects.get((model, ident))

    def add(self, obj):
        if isinstance(obj, VisitReport):
            self.reports.append(obj)
            self.objects[(VisitReport, obj.id)] = obj
        elif isinstance(obj, AuditLog):
            self.audits.append(obj)

    def flush(self):
        pass

    def commit(self):
        self.committed += 1

    def scalar(self, stmt):
        sql = str(stmt)
        if "FROM household_assignments" in sql:
            return self.assignments[0].id if self.assignments else None
        if "FROM visit_members" in sql:
            return self.visit_members[0].id if self.visit_members else None
        if "FROM encounters" in sql:
            return self.encounters[0] if self.encounters else None
        if "FROM visit_reports" in sql:
            return self.reports[0] if self.reports else None
        return None

    def scalars(self, stmt):
        sql = str(stmt)
        if "FROM observations" in sql:
            return _FakeScalarResult(self.observations)
        return _FakeScalarResult([])


def _build_fixture(*, head_verified: bool = True, include_head: bool = True):
    facility_id = uuid4()
    worker_id = uuid4()
    doctor_id = uuid4()
    household_id = uuid4()
    person_id = uuid4()
    visit_id = uuid4()
    encounter_id = uuid4()
    obs_id = uuid4()

    facility = Facility(id=facility_id, name="Synthetic PHC", code="PHC-01", facility_type="phc", address="Test")
    worker = User(
        id=worker_id, full_name="Worker Synthetic", email="worker@example.test",
        password_hash="x", role=UserRole.worker, facility_id=facility_id, is_active=True,
    )
    doctor = User(
        id=doctor_id, full_name="Doctor Synthetic", email="doctor@example.test",
        password_hash="x", role=UserRole.doctor, facility_id=facility_id, is_active=True,
    )
    head = Person(
        id=person_id,
        household_id=household_id,
        full_name=SYNTHETIC_NAME,
        date_of_birth=datetime(1990, 1, 1).date(),
        sex="unspecified",
        relationship_to_head="self",
        blood_group="unknown",
        phone=SYNTHETIC_PHONE,
        email=SYNTHETIC_EMAIL if include_head else None,
        email_verified_at=datetime(2026, 1, 1, tzinfo=timezone.utc) if (include_head and head_verified) else None,
        status=PersonStatus.active,
        visible_to_head=True,
    )
    household = Household(
        id=household_id,
        house_name="Synthetic House",
        building_number="12",
        village_or_ward="Ward 0",
        primary_facility_id=facility_id,
        head_person_id=person_id if include_head else None,
    )
    assignment = HouseholdAssignment(id=uuid4(), household_id=household_id, worker_id=worker_id, active=True)
    visit = Visit(
        id=visit_id,
        household_id=household_id,
        worker_id=worker_id,
        facility_id=facility_id,
        visited_at=datetime(2026, 5, 10, 9, 30, tzinfo=timezone.utc),
    )
    member = VisitMember(id=uuid4(), visit_id=visit_id, person_id=person_id)
    encounter = Encounter(id=encounter_id, visit_id=visit_id, person_id=person_id, referral_flag=False)
    obs = Observation(
        id=obs_id,
        encounter_id=encounter_id,
        type=ObservationType.glucose,
        value=Decimal("105"),
        unit="mg/dL",
        glucose_context=GlucoseContext.fasting,
        measured_at=datetime(2026, 5, 10, 9, 32, tzinfo=timezone.utc),
        source=ObservationSource.manual,
        client_id=uuid4(),
    )
    db = _FakeDB(
        objects={
            (Facility, facility_id): facility,
            (Household, household_id): household,
            (Person, person_id): head,
            (Visit, visit_id): visit,
        },
        observations=[obs],
        assignments=[assignment],
        visit_members=[member],
        encounters=[encounter],
    )
    return db, worker, doctor, visit, head


class _RecordingEmailSender:
    def __init__(self, fail_times: int = 0):
        self.fail_times = fail_times
        self.calls: list[dict] = []

    def send_verification_code(self, *, recipient: str, code: str) -> None:
        del recipient, code

    def send_report(self, *, recipient: str, subject: str, body: str, filename: str, pdf_bytes: bytes) -> None:
        self.calls.append(
            {"recipient": recipient, "subject": subject, "body": body, "filename": filename, "pdf_bytes": pdf_bytes}
        )
        if len(self.calls) <= self.fail_times:
            raise RuntimeError("transient_ses_error")


def test_password_uses_unambiguous_8_char_alphabet_and_argon2id_hash():
    ambiguous = set("0Oo1lIi")
    for _ in range(50):
        pwd = generate_report_password()
        assert len(pwd) == 8
        assert set(pwd).issubset(set(UNAMBIGUOUS_PASSWORD_ALPHABET))
        assert set(pwd).isdisjoint(ambiguous)

    sample = generate_report_password()
    hashed = hash_report_password(sample)
    assert hashed.startswith("$argon2id$")
    assert sample not in hashed
    assert verify_report_password_hash(hashed, sample)
    assert not verify_report_password_hash(hashed, "WRONGB23")


def test_visit_report_pdf_is_one_page_a4_and_aes256_encrypted():
    report_id = uuid4()
    worker_id = uuid4()
    data = VisitReportData(
        report_id=report_id,
        facility_name="Synthetic Clinic",
        facility_code="SC-01",
        worker_id=worker_id,
        visited_at_utc=datetime(2026, 5, 10, 9, 30, tzinfo=timezone.utc),
        readings=(
            ReadingRow(
                label="pulse",
                value_text="72",
                unit="test-unit",
                source="manual",
                measured_at_utc=datetime(2026, 5, 10, 9, 31, tzinfo=timezone.utc),
            ),
            ReadingRow(
                label="glucose (fasting)",
                value_text="105",
                unit="test-unit",
                source="device",
                measured_at_utc=datetime(2026, 5, 10, 9, 32, tzinfo=timezone.utc),
                amended=True,
            ),
        ),
    )

    raw_pdf = build_visit_report_pdf(data)
    password = generate_report_password()
    encrypted_pdf = encrypt_pdf_aes256(raw_pdf, password)

    # Opening without a password must fail.
    with pytest.raises(pikepdf.PasswordError):
        pikepdf.open(io.BytesIO(encrypted_pdf))

    # Opening with the wrong password must fail.
    with pytest.raises(pikepdf.PasswordError):
        pikepdf.open(io.BytesIO(encrypted_pdf), password="WrongPwd")

    # Opening with the issued password succeeds and confirms AES-256 (R=6).
    with pikepdf.open(io.BytesIO(encrypted_pdf), password=password) as doc:
        assert doc.is_encrypted
        assert doc.encryption.R == 6
        assert len(doc.pages) == 1

    pages, (w, h), text = _extract_text(raw_pdf)
    assert pages == 1
    assert abs(w - 595.28) < 2 and abs(h - 841.89) < 2
    assert "Synthetic Clinic (SC-01)" in text
    assert "2026-05-10 09:30 UTC" in text
    assert str(worker_id) in text
    assert "72" in text and "test-unit" in text and "manual" in text
    assert "glucose (fasting)" in text and "(amended)" in text and "device" in text
    assert REPORT_DISCLAIMER in text

    # No diagnostic labels or personal data.
    lower = text.lower()
    for forbidden in ("high", "low", "normal", "abnormal", "borderline", "urgent", SYNTHETIC_NAME.lower(), SYNTHETIC_PHONE, SYNTHETIC_EMAIL):
        assert not re.search(rf"\b{re.escape(forbidden)}\b", lower) if " " not in forbidden and "@" not in forbidden else forbidden not in lower


def test_filename_email_and_console_sender_contain_no_personal_data(capsys):
    report_id = uuid4()
    fname = report_filename(report_id)
    assert REPORT_FILENAME_PATTERN.match(fname)
    for forbidden in (SYNTHETIC_NAME, "Aarav", SYNTHETIC_PHONE, SYNTHETIC_EMAIL):
        assert forbidden.lower() not in fname.lower()
        assert forbidden.lower() not in REPORT_EMAIL_SUBJECT.lower()
        assert forbidden.lower() not in REPORT_EMAIL_BODY.lower()

    ConsoleEmailSender().send_report(
        recipient=SYNTHETIC_EMAIL,
        subject=REPORT_EMAIL_SUBJECT,
        body=REPORT_EMAIL_BODY,
        filename=fname,
        pdf_bytes=b"%PDF-fake",
    )
    out = capsys.readouterr().out
    assert SYNTHETIC_EMAIL not in out
    assert SYNTHETIC_NAME not in out
    assert fname in out


def test_blank_visit_form_is_one_a4_page_with_two_forms():
    pdf_bytes = build_blank_visit_form_pdf()
    pages, (w, h), text = _extract_text(pdf_bytes)
    assert pages == 1
    assert abs(w - 595.28) < 2 and abs(h - 841.89) < 2
    assert text.count("Field Visit Form (Blank)") == 2
    assert "Cut along this line" in text
    assert text.count(REPORT_DISCLAIMER) == 2
    lower = text.lower()
    for forbidden in ("normal", "abnormal", "high", "low"):
        assert not re.search(rf"\b{forbidden}\b", lower)


@pytest.fixture(autouse=True)
def _preserve_dependency_overrides():
    previous = app.dependency_overrides.copy()
    try:
        yield
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


def test_generate_report_endpoint_regenerates_password_and_never_stores_plaintext():
    db, worker, doctor, visit, person = _build_fixture()
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: worker
    try:
        client = TestClient(app)
        url = f"/api/v1/visits/{visit.id}/people/{person.id}/report"

        res1 = client.post(url, params={"include_pdf": "true"})
        assert res1.status_code == 200
        assert res1.headers["cache-control"] == "no-store"
        body1 = res1.json()
        pwd1 = body1["password"]
        assert REPORT_FILENAME_PATTERN.match(body1["filename"])
        assert len(db.reports) == 1
        assert db.reports[0].password_hash != pwd1
        assert pwd1 not in db.reports[0].password_hash
        assert verify_report_password_hash(db.reports[0].password_hash, pwd1)

        pdf_bytes = base64.b64decode(body1["pdf_base64"])
        with pytest.raises(pikepdf.PasswordError):
            pikepdf.open(io.BytesIO(pdf_bytes))
        with pikepdf.open(io.BytesIO(pdf_bytes), password=pwd1) as doc:
            assert doc.encryption.R == 6
            assert len(doc.pages) == 1

        # Regenerating rotates password and invalidates the old hash.
        res2 = client.post(url)
        assert res2.status_code == 200
        pwd2 = res2.json()["password"]
        assert pwd2 != pwd1
        assert len(db.reports) == 1
        assert verify_report_password_hash(db.reports[0].password_hash, pwd2)
        assert not verify_report_password_hash(db.reports[0].password_hash, pwd1)
        assert [a.action for a in db.audits] == ["report.generate", "report.regenerate"]

        # Doctors cannot call worker-only report generation.
        app.dependency_overrides[require_user] = lambda: doctor
        assert client.post(url).status_code == 403
    finally:
        app.dependency_overrides.clear()


def test_email_report_refuses_unverified_or_missing_head_email():
    for include_head, head_verified, expected_reason in (
        (False, False, "no_head_email"),
        (True, False, "email_unverified"),
    ):
        db, worker, _doctor, visit, person = _build_fixture(
            include_head=include_head, head_verified=head_verified
        )
        sender = _RecordingEmailSender()
        app.dependency_overrides[get_db] = (lambda d: (lambda: d))(db)
        app.dependency_overrides[require_user] = (lambda w: (lambda: w))(worker)
        app.dependency_overrides[get_email_sender] = (lambda s: (lambda: s))(sender)
        try:
            client = TestClient(app)
            res = client.post(f"/api/v1/visits/{visit.id}/people/{person.id}/report/email")
            assert res.status_code == 409, res.text
            assert sender.calls == []
            assert db.audits[-1].result == "denied"
            assert db.audits[-1].event_metadata == {"reason": expected_reason}
        finally:
            app.dependency_overrides.clear()


def test_email_report_sends_to_verified_head_with_retry_and_no_pii():
    db, worker, _doctor, visit, person = _build_fixture(head_verified=True)
    sender = _RecordingEmailSender(fail_times=2)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: worker
    app.dependency_overrides[get_email_sender] = lambda: sender
    try:
        client = TestClient(app)
        res = client.post(f"/api/v1/visits/{visit.id}/people/{person.id}/report/email")
        assert res.status_code == 200
        assert res.headers["cache-control"] == "no-store"
        body = res.json()
        assert body["email_attempts"] == 3
        assert body["emailed_at"] is not None
        assert len(sender.calls) == 3

        sent = sender.calls[-1]
        assert sent["recipient"] == SYNTHETIC_EMAIL
        assert REPORT_FILENAME_PATTERN.match(sent["filename"])
        assert body["password"] not in sent["subject"]
        assert body["password"] not in sent["body"]
        assert SYNTHETIC_NAME not in sent["body"]
        assert SYNTHETIC_PHONE not in sent["body"]
        assert "105" not in sent["body"]

        with pytest.raises(pikepdf.PasswordError):
            pikepdf.open(io.BytesIO(sent["pdf_bytes"]))
        with pikepdf.open(io.BytesIO(sent["pdf_bytes"]), password=body["password"]) as doc:
            assert doc.encryption.R == 6
    finally:
        app.dependency_overrides.clear()


def test_send_report_with_retry_raises_after_exhausting_attempts():
    sender = _RecordingEmailSender(fail_times=5)
    sleeps: list[float] = []
    with pytest.raises(RuntimeError, match="transient_ses_error"):
        send_report_with_retry(
            sender,
            recipient=SYNTHETIC_EMAIL,
            subject=REPORT_EMAIL_SUBJECT,
            body=REPORT_EMAIL_BODY,
            filename=report_filename(uuid4()),
            pdf_bytes=b"%PDF-fake",
            max_attempts=3,
            backoff_seconds=0.5,
            sleep_fn=sleeps.append,
        )
    assert len(sender.calls) == 3
    assert sleeps == [0.5, 1.0]


def test_ses_email_sender_builds_raw_mime_with_pdf_attachment():
    sent_args: list[dict] = []
    fake_client = SimpleNamespace(send_raw_email=lambda **kwargs: sent_args.append(kwargs))
    sender = SESEmailSender(sender_email="noreply@example.test", region_name="ap-south-1", client=fake_client)
    fname = report_filename(uuid4())
    sender.send_report(
        recipient=SYNTHETIC_EMAIL,
        subject=REPORT_EMAIL_SUBJECT,
        body=REPORT_EMAIL_BODY,
        filename=fname,
        pdf_bytes=b"%PDF-encrypted",
    )
    assert len(sent_args) == 1
    assert sent_args[0]["Source"] == "noreply@example.test"
    assert sent_args[0]["Destinations"] == [SYNTHETIC_EMAIL]
    raw = sent_args[0]["RawMessage"]["Data"]
    assert b"application/pdf" in raw
    assert fname.encode("ascii") in raw


def test_blank_form_endpoint_returns_pdf():
    _db, worker, _doctor, _visit, _person = _build_fixture()
    app.dependency_overrides[require_user] = lambda: worker
    try:
        client = TestClient(app)
        res = client.get("/api/v1/reports/blank-form")
        assert res.status_code == 200
        assert res.headers["content-type"] == "application/pdf"
        assert 'filename="blank-visit-form.pdf"' in res.headers["content-disposition"]
        pages, _, text = _extract_text(res.content)
        assert pages == 1
        assert text.count("Field Visit Form (Blank)") == 2
    finally:
        app.dependency_overrides.clear()
