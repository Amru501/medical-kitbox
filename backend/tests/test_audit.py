from uuid import uuid4

import pytest
from argon2 import PasswordHasher, Type
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import routes as auth_routes
from app.db.session import Base, get_db
from app.main import app
from app.models import AuditLog, Facility, User, UserRole


TEST_PASSWORD = "synthetic-audit-password-42"


@pytest.fixture
def audit_context(test_engine):
    Base.metadata.create_all(test_engine)
    with auth_routes._login_attempts_lock:
        auth_routes._login_attempts.clear()

    with test_engine.connect() as connection:
        transaction = connection.begin()
        previous_overrides = app.dependency_overrides.copy()

        def override_get_db():
            with Session(bind=connection, join_transaction_mode="create_savepoint") as session:
                yield session

        app.dependency_overrides[get_db] = override_get_db
        client = TestClient(app)
        suffix = uuid4().hex
        hasher = PasswordHasher(type=Type.ID)
        with Session(bind=connection, join_transaction_mode="create_savepoint") as session:
            facility_a = Facility(
                name="Synthetic Audit Facility A",
                code=f"AUD-A-{suffix}",
                facility_type="clinic",
                address="Synthetic address A",
            )
            facility_b = Facility(
                name="Synthetic Audit Facility B",
                code=f"AUD-B-{suffix}",
                facility_type="clinic",
                address="Synthetic address B",
            )
            session.add_all([facility_a, facility_b])
            session.flush()
            users = {
                "admin_a": User(
                    facility_id=facility_a.id,
                    full_name="Synthetic Audit Admin A",
                    email=f"audit-admin-a-{suffix}@example.test",
                    password_hash=hasher.hash(TEST_PASSWORD),
                    role=UserRole.hospital_admin,
                ),
                "admin_b": User(
                    facility_id=facility_b.id,
                    full_name="Synthetic Audit Admin B",
                    email=f"audit-admin-b-{suffix}@example.test",
                    password_hash=hasher.hash(TEST_PASSWORD),
                    role=UserRole.hospital_admin,
                ),
                "worker": User(
                    facility_id=facility_a.id,
                    full_name="Synthetic Audit Worker",
                    email=f"audit-worker-{suffix}@example.test",
                    password_hash=hasher.hash(TEST_PASSWORD),
                    role=UserRole.worker,
                ),
            }
            session.add_all(users.values())
            session.commit()
            facility_ids = {"a": facility_a.id, "b": facility_b.id}
            emails = {key: user.email for key, user in users.items()}

        def session_factory() -> Session:
            return Session(bind=connection, join_transaction_mode="create_savepoint")

        try:
            yield client, emails, facility_ids, session_factory
        finally:
            client.close()
            app.dependency_overrides.clear()
            app.dependency_overrides.update(previous_overrides)
            transaction.rollback()


def _login(client: TestClient, email: str) -> dict:
    response = client.post(
        "/api/v1/auth/login", json={"email": email, "password": TEST_PASSWORD}
    )
    assert response.status_code == 200
    return response.json()


def test_auth_events_appear_without_personal_data(audit_context):
    client, emails, _, session_factory = audit_context
    admin_tokens = _login(client, emails["admin_a"])

    failure = client.post(
        "/api/v1/auth/login", json={"email": emails["admin_a"], "password": "synthetic-wrong"}
    )
    assert failure.status_code == 401

    for attempt in range(5):
        locked = client.post(
            "/api/v1/auth/login",
            json={"email": emails["worker"], "password": f"synthetic-wrong-{attempt}"},
        )
    assert locked.status_code == 423

    logout_response = client.post(
        "/api/v1/auth/logout",
        json={"refresh_token": admin_tokens["refresh_token"]},
        headers={"Authorization": f"Bearer {admin_tokens['access_token']}"},
    )
    assert logout_response.status_code == 204

    with session_factory() as session:
        rows = session.scalars(select(AuditLog).order_by(AuditLog.timestamp)).all()
        actions = {row.action for row in rows}
        assert {
            "auth.login_success",
            "auth.login_failure",
            "auth.lockout",
            "auth.logout",
        }.issubset(actions)
        for row in rows:
            assert row.event_metadata is None or set(row.event_metadata).issubset(
                {"reason", "lockout_minutes", "token_revoked"}
            )


def test_non_admin_cannot_read_audit_logs(audit_context):
    client, emails, _, _ = audit_context
    worker_tokens = _login(client, emails["worker"])
    response = client.get(
        "/api/v1/audit-logs",
        headers={"Authorization": f"Bearer {worker_tokens['access_token']}"},
    )
    assert response.status_code == 403


def test_admin_sees_only_own_facility_and_rows_have_no_personal_data(audit_context):
    client, emails, facility_ids, _ = audit_context
    admin_a_tokens = _login(client, emails["admin_a"])
    _login(client, emails["admin_b"])

    response = client.get(
        "/api/v1/audit-logs?limit=100",
        headers={"Authorization": f"Bearer {admin_a_tokens['access_token']}"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["items"]
    assert all(item["facility_id"] == str(facility_ids["a"]) for item in body["items"])
    assert emails["admin_a"] not in response.text
    assert emails["admin_b"] not in response.text
    assert all(
        set(item["metadata"] or {}).issubset({"reason", "lockout_minutes", "token_revoked"})
        for item in body["items"]
    )
