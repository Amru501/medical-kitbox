from datetime import datetime, timezone
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest

from app.auth.dependencies import require_user
from app.db.session import get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.consent import Consent, ConsentStatus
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
    def __init__(self, users: list[User] | None = None, consents: list[Consent] | None = None):
        self.users = {u.id: u for u in (users or [])}
        self.consents = list(consents or [])
        self.audits: list[AuditLog] = []
        self.executed = []

    def scalar(self, stmt):
        sql = str(stmt)
        if "WHERE users.email" in sql:
            return None
        if "FROM users" in sql:
            return next(iter(self.users.values()), None)
        return None

    def scalars(self, stmt):
        sql = str(stmt)
        if "FROM consents" in sql:
            return _ScalarList(self.consents)
        return _ScalarList(list(self.users.values()))

    def add(self, obj):
        if isinstance(obj, User):
            if obj.id is None:
                obj.id = uuid4()
            now = datetime.now(timezone.utc)
            if obj.created_at is None:
                obj.created_at = now
            if obj.updated_at is None:
                obj.updated_at = now
            self.users[obj.id] = obj
        elif isinstance(obj, AuditLog):
            self.audits.append(obj)

    def execute(self, stmt):
        self.executed.append(str(stmt))

    def flush(self):
        pass

    def commit(self):
        pass

    def refresh(self, _obj):
        pass


def test_admin_user_management_is_restricted_and_never_exposes_secrets():
    facility_a = uuid4()
    facility_b = uuid4()
    admin = User(
        id=uuid4(), facility_id=facility_a, full_name="Admin Synthetic",
        email="admin@example.test", password_hash="argon2-secret", role=UserRole.hospital_admin,
        is_active=True, totp_enabled=True,
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        updated_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    doctor = User(
        id=uuid4(), facility_id=facility_a, full_name="Doctor Synthetic",
        email="doctor@example.test", password_hash="argon2-secret", role=UserRole.doctor,
        is_active=True, totp_enabled=False,
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        updated_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )
    other_admin = User(
        id=uuid4(), facility_id=facility_b, full_name="Other Admin",
        email="other@example.test", password_hash="argon2-secret", role=UserRole.hospital_admin,
        is_active=True, totp_enabled=False,
        created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        updated_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
    )

    db = _FakeDB(users=[admin])
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: doctor
    client = TestClient(app)

    # Doctors cannot list or create users.
    assert client.get("/api/v1/admin/users").status_code == 403

    app.dependency_overrides[require_user] = lambda: admin
    listed = client.get("/api/v1/admin/users")
    assert listed.status_code == 200
    assert "password_hash" not in listed.text
    assert "totp_secret_encrypted" not in listed.text

    # Cannot create system_operator.
    forbidden_role = client.post(
        "/api/v1/admin/users",
        json={
            "full_name": "Ops",
            "email": "ops@example.test",
            "role": "system_operator",
            "password": "synthetic-long-password-123",
        },
    )
    assert forbidden_role.status_code == 422

    created = client.post(
        "/api/v1/admin/users",
        json={
            "full_name": "New Worker",
            "email": "NEW@example.test",
            "role": "worker",
            "password": "synthetic-long-password-123",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["email"] == "new@example.test"
    assert created.json()["facility_id"] == str(facility_a)
    assert "password_hash" not in created.json()

    # Cannot deactivate self.
    assert client.patch(f"/api/v1/admin/users/{admin.id}", json={"is_active": False}).status_code == 409

    # Cross-facility admin cannot modify facility_a user.
    app.dependency_overrides[require_user] = lambda: other_admin
    assert client.patch(f"/api/v1/admin/users/{admin.id}", json={"role": "doctor"}).status_code == 403


def test_list_consents_endpoint_returns_facility_requests():
    facility_a = uuid4()
    facility_b = uuid4()
    doctor = User(
        id=uuid4(), facility_id=facility_a, full_name="Doctor Synthetic",
        email="doctor@example.test", password_hash="x", role=UserRole.doctor, is_active=True,
    )
    consent = Consent(
        id=uuid4(),
        person_id=uuid4(),
        source_facility_id=facility_a,
        recipient_facility_id=facility_b,
        requested_by_id=uuid4(),
        purpose="Referral consultation",
        data_scope=["visits", "observations"],
        duration_days=30,
        consent_text_version="v1",
        method="verbal_recorded",
        status=ConsentStatus.requested,
        requested_at=datetime(2026, 5, 1, tzinfo=timezone.utc),
    )
    db = _FakeDB(consents=[consent])
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_user] = lambda: doctor
    client = TestClient(app)

    res = client.get("/api/v1/consents", params={"direction": "incoming"})
    assert res.status_code == 200
    assert len(res.json()) == 1
    assert res.json()[0]["status"] == "requested"
