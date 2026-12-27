from datetime import datetime, timezone
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from app.auth.dependencies import require_user
from app.db.session import get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.health_profile import HealthProfile
from app.models.household import Household
from app.models.person import Person, PersonStatus
from app.models.user import User, UserRole


@pytest.fixture(autouse=True)
def _preserve_overrides():
    previous = app.dependency_overrides.copy()
    try:
        yield
    finally:
        app.dependency_overrides.clear()
        app.dependency_overrides.update(previous)


class _ScalarList:
    def __init__(self, items):
        self._items = items

    def all(self):
        return list(self._items)


class _FakeDB:
    def __init__(self, objects: dict, profiles: list[HealthProfile]):
        self.objects = dict(objects)
        self.profiles = list(profiles)
        self.audits: list[AuditLog] = []

    def get(self, model, ident):
        return self.objects.get((model, ident))

    def scalars(self, _stmt):
        return _ScalarList(sorted(self.profiles, key=lambda p: p.version, reverse=True))

    def add(self, obj):
        if isinstance(obj, AuditLog):
            self.audits.append(obj)

    def flush(self):
        pass

    def commit(self):
        pass


def test_health_profile_history_returns_versions_newest_first_and_audits():
    facility_id = uuid4()
    household_id = uuid4()
    person_id = uuid4()
    doctor = User(
        id=uuid4(),
        facility_id=facility_id,
        full_name="Dr. Synthetic",
        email="doctor@example.test",
        password_hash="x",
        role=UserRole.doctor,
        is_active=True,
    )
    household = Household(
        id=household_id,
        house_name="House A",
        building_number="1",
        village_or_ward="Ward 1",
        primary_facility_id=facility_id,
    )
    person = Person(
        id=person_id,
        household_id=household_id,
        full_name="Synthetic Member",
        date_of_birth=datetime(1992, 1, 1).date(),
        sex="female",
        relationship_to_head="self",
        blood_group="unknown",
        status=PersonStatus.active,
        visible_to_head=True,
    )
    v1 = HealthProfile(
        id=uuid4(),
        person_id=person_id,
        version=1,
        conditions=["Asthma"],
        medicines=[],
        allergies=[],
        past_surgeries_or_hospital_stays=[],
        family_history=[],
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    v2 = HealthProfile(
        id=uuid4(),
        person_id=person_id,
        version=2,
        conditions=["Asthma", "Anemia"],
        medicines=[{"name": "Iron", "dose_as_told": "Once daily", "start_date": "2026-02-01"}],
        allergies=["Penicillin"],
        past_surgeries_or_hospital_stays=[],
        family_history=[],
        created_at=datetime(2026, 2, 1, tzinfo=timezone.utc),
    )
    db = _FakeDB({(Household, household_id): household, (Person, person_id): person}, [v1, v2])

    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: doctor
    client = TestClient(app)

    res = client.get(f"/api/v1/people/{person_id}/health-profile/history")
    assert res.status_code == 200
    body = res.json()
    assert [item["version"] for item in body] == [2, 1]
    assert body[0]["allergies"] == ["Penicillin"]
    assert [a.action for a in db.audits] == ["person.view", "health_profile.read", "health_profile.read"]


def test_health_profile_history_denies_other_facility():
    facility_a = uuid4()
    facility_b = uuid4()
    household_id = uuid4()
    person_id = uuid4()
    outsider = User(
        id=uuid4(),
        facility_id=facility_b,
        full_name="Dr. Other",
        email="other@example.test",
        password_hash="x",
        role=UserRole.doctor,
        is_active=True,
    )
    household = Household(
        id=household_id,
        house_name="House A",
        building_number="1",
        village_or_ward="Ward 1",
        primary_facility_id=facility_a,
    )
    person = Person(
        id=person_id,
        household_id=household_id,
        full_name="Synthetic Member",
        date_of_birth=datetime(1992, 1, 1).date(),
        sex="female",
        relationship_to_head="self",
        blood_group="unknown",
        status=PersonStatus.active,
        visible_to_head=True,
    )

    class _NoGrantDB(_FakeDB):
        def scalar(self, _stmt):
            return None

    db = _NoGrantDB({(Household, household_id): household, (Person, person_id): person}, [])
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: outsider
    client = TestClient(app)

    assert client.get(f"/api/v1/people/{person_id}/health-profile/history").status_code == 403
