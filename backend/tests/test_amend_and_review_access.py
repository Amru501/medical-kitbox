from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from app import clinical_rules
from app.auth.dependencies import require_user
from app.db.session import get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.encounter import Encounter
from app.models.household import Household
from app.models.observation import Observation, ObservationSource, ObservationType
from app.models.review import Review, ReviewStatus
from app.models.user import User, UserRole
from app.models.visit import Visit


@pytest.fixture(autouse=True)
def _preserve_overrides():
    previous = app.dependency_overrides.copy()
    try:
        yield
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


class _FakeDB:
    def __init__(self, objects: dict, review: Review | None = None):
        self.objects = dict(objects)
        self.review = review
        self.added = []
        self.audits: list[AuditLog] = []

    def get(self, model, ident):
        return self.objects.get((model, ident))

    def scalar(self, stmt):
        if "FROM reviews" in str(stmt):
            return self.review
        return None

    def add(self, obj):
        self.added.append(obj)
        if isinstance(obj, AuditLog):
            self.audits.append(obj)
        elif isinstance(obj, Observation):
            if obj.id is None:
                obj.id = uuid4()
            if obj.created_at is None:
                obj.created_at = datetime.now(timezone.utc)

    def flush(self):
        pass

    def commit(self):
        pass

    def refresh(self, _obj):
        pass


def test_doctor_can_amend_observation_in_same_facility_and_keep_original(monkeypatch):
    monkeypatch.setitem(clinical_rules.OBSERVATION_UNITS, "pulse", ("bpm-test",))
    monkeypatch.setitem(
        clinical_rules.OBSERVATION_VALUE_RANGES,
        "pulse",
        {"minimum": 20.0, "maximum": 250.0},
    )
    facility_id = uuid4()
    other_facility_id = uuid4()
    household_id = uuid4()
    visit_id = uuid4()
    encounter_id = uuid4()
    obs_id = uuid4()
    person_id = uuid4()

    doctor = User(
        id=uuid4(), facility_id=facility_id, full_name="Dr. A",
        email="a@example.test", password_hash="x", role=UserRole.doctor, is_active=True,
    )
    outsider = User(
        id=uuid4(), facility_id=other_facility_id, full_name="Dr. B",
        email="b@example.test", password_hash="x", role=UserRole.doctor, is_active=True,
    )
    household = Household(
        id=household_id, house_name="House", building_number="1",
        village_or_ward="Ward 1", primary_facility_id=facility_id,
    )
    visit = Visit(
        id=visit_id, household_id=household_id, worker_id=uuid4(),
        facility_id=facility_id, visited_at=datetime.now(timezone.utc),
    )
    encounter = Encounter(id=encounter_id, visit_id=visit_id, person_id=person_id, referral_flag=False)
    original = Observation(
        id=obs_id, encounter_id=encounter_id, type=ObservationType.pulse,
        value=Decimal("70"), unit="bpm-test", measured_at=datetime.now(timezone.utc),
        source=ObservationSource.manual, client_id=uuid4(),
    )
    db = _FakeDB({
        (Household, household_id): household,
        (Visit, visit_id): visit,
        (Encounter, encounter_id): encounter,
        (Observation, obs_id): original,
    })

    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: doctor
    client = TestClient(app)

    res = client.post(
        f"/api/v1/observations/{obs_id}/amend",
        json={
            "type": "pulse",
            "value": 74,
            "unit": "bpm-test",
            "measured_at": "2026-05-01T10:00:00Z",
            "source": "manual",
            "client_id": str(uuid4()),
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["amends_id"] == str(obs_id)
    assert original.value == Decimal("70")
    assert any(a.action == "observation.amended" for a in db.audits)

    # Doctor from another facility is denied.
    app.dependency_overrides[require_user] = lambda: outsider
    denied = client.post(
        f"/api/v1/observations/{obs_id}/amend",
        json={
            "type": "pulse",
            "value": 76,
            "unit": "bpm-test",
            "measured_at": "2026-05-01T10:00:00Z",
            "source": "manual",
            "client_id": str(uuid4()),
        },
    )
    assert denied.status_code == 403


def test_get_visit_review_returns_saved_review_or_404():
    facility_id = uuid4()
    visit_id = uuid4()
    doctor = User(
        id=uuid4(), facility_id=facility_id, full_name="Dr. A",
        email="a@example.test", password_hash="x", role=UserRole.doctor, is_active=True,
    )
    visit = Visit(
        id=visit_id, household_id=uuid4(), worker_id=uuid4(),
        facility_id=facility_id, visited_at=datetime.now(timezone.utc),
    )
    db = _FakeDB({(Visit, visit_id): visit}, review=None)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: doctor
    client = TestClient(app)

    assert client.get(f"/api/v1/visits/{visit_id}/review").status_code == 404

    db.review = Review(
        id=uuid4(),
        visit_id=visit_id,
        doctor_id=doctor.id,
        status=ReviewStatus.needs_follow_up,
        note="Synthetic advice note",
        follow_up_date=datetime(2026, 6, 15).date(),
        referral_flag=True,
        reviewed_at=datetime(2026, 5, 2, tzinfo=timezone.utc),
    )
    res = client.get(f"/api/v1/visits/{visit_id}/review")
    assert res.status_code == 200
    assert res.json()["status"] == "needs_follow_up"
    assert res.json()["note"] == "Synthetic advice note"
    assert res.json()["referral_flag"] is True
