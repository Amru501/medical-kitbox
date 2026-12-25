from datetime import date
from uuid import uuid4

import pytest
from argon2 import PasswordHasher, Type
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import routes as auth_routes
from app.db.session import Base, get_db
from app.main import app
from app.models import AuditLog, Facility, Household, Person, User, UserRole
from app.services.email import get_email_sender


TEST_PASSWORD = "synthetic-household-password-42"


class FakeEmailSender:
    def __init__(self):
        self.codes: list[str] = []

    def send_verification_code(self, *, recipient: str, code: str) -> None:
        assert recipient.endswith("@example.test")
        self.codes.append(code)


@pytest.fixture
def household_context(test_engine):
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
        email_sender = FakeEmailSender()
        app.dependency_overrides[get_email_sender] = lambda: email_sender
        client = TestClient(app)
        suffix = uuid4().hex
        password_hash = PasswordHasher(type=Type.ID).hash(TEST_PASSWORD)
        with Session(bind=connection, join_transaction_mode="create_savepoint") as session:
            facility_a = Facility(
                name="Synthetic Household Facility A",
                code=f"HOME-A-{suffix}",
                facility_type="clinic",
                address="Synthetic address A",
            )
            facility_b = Facility(
                name="Synthetic Household Facility B",
                code=f"HOME-B-{suffix}",
                facility_type="clinic",
                address="Synthetic address B",
            )
            session.add_all([facility_a, facility_b])
            session.flush()
            users = {
                "worker": User(
                    facility_id=facility_a.id,
                    full_name="Synthetic Assigned Worker",
                    email=f"assigned-{suffix}@example.test",
                    password_hash=password_hash,
                    role=UserRole.worker,
                ),
                "unassigned_worker": User(
                    facility_id=facility_a.id,
                    full_name="Synthetic Unassigned Worker",
                    email=f"unassigned-{suffix}@example.test",
                    password_hash=password_hash,
                    role=UserRole.worker,
                ),
                "doctor_a": User(
                    facility_id=facility_a.id,
                    full_name="Synthetic Doctor A",
                    email=f"doctor-a-{suffix}@example.test",
                    password_hash=password_hash,
                    role=UserRole.doctor,
                ),
                "doctor_b": User(
                    facility_id=facility_b.id,
                    full_name="Synthetic Doctor B",
                    email=f"doctor-b-{suffix}@example.test",
                    password_hash=password_hash,
                    role=UserRole.doctor,
                ),
            }
            session.add_all(users.values())
            session.commit()
            facility_ids = {"a": facility_a.id, "b": facility_b.id}
            emails = {key: user.email for key, user in users.items()}

        def session_factory() -> Session:
            return Session(bind=connection, join_transaction_mode="create_savepoint")

        try:
            yield client, emails, facility_ids, email_sender, session_factory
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


def _create_household(client: TestClient, access_token: str, **extra_fields) -> dict:
    payload = {
        "house_name": "Synthetic House",
        "building_number": "S-101",
        "village_or_ward": "Synthetic Ward",
        **extra_fields,
    }
    return client.post(
        "/api/v1/households",
        json=payload,
        headers={"Authorization": f"Bearer {access_token}"},
    )


def _create_person(client: TestClient, access_token: str, household_id: str, email: str) -> dict:
    response = client.post(
        f"/api/v1/households/{household_id}/people",
        json={
            "full_name": "Synthetic Household Member",
            "date_of_birth": "1980-01-01",
            "sex": "unspecified",
            "relationship_to_head": "head",
            "blood_group": "unknown",
            "email": email,
        },
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_household_permission_matrix(household_context):
    client, emails, facility_ids, _, _ = household_context
    worker_tokens = _login(client, emails["worker"])
    other_worker_tokens = _login(client, emails["unassigned_worker"])
    doctor_a_tokens = _login(client, emails["doctor_a"])
    doctor_b_tokens = _login(client, emails["doctor_b"])

    created = _create_household(client, worker_tokens["access_token"])
    assert created.status_code == 201
    household = created.json()
    assert household["primary_facility_id"] == str(facility_ids["a"])

    route = f"/api/v1/households/{household['id']}"
    assert client.get(route, headers={"Authorization": f"Bearer {worker_tokens['access_token']}"}).status_code == 200
    assert client.get(route, headers={"Authorization": f"Bearer {other_worker_tokens['access_token']}"}).status_code == 403
    assert client.get(route, headers={"Authorization": f"Bearer {doctor_a_tokens['access_token']}"}).status_code == 200
    assert client.get(route, headers={"Authorization": f"Bearer {doctor_b_tokens['access_token']}"}).status_code == 403
    assert client.get(route).status_code == 401

    unassigned_list = client.get(
        "/api/v1/households", headers={"Authorization": f"Bearer {other_worker_tokens['access_token']}"}
    )
    assert unassigned_list.status_code == 200
    assert unassigned_list.json()["items"] == []


def test_create_rejects_client_ownership_fields(household_context):
    client, emails, facility_ids, _, _ = household_context
    worker_tokens = _login(client, emails["worker"])
    response = _create_household(
        client,
        worker_tokens["access_token"],
        primary_facility_id=str(facility_ids["b"]),
    )
    assert response.status_code == 422


def test_status_change_keeps_person_and_audits_it(household_context):
    client, emails, _, _, session_factory = household_context
    worker_tokens = _login(client, emails["worker"])
    household = _create_household(client, worker_tokens["access_token"]).json()
    person = _create_person(client, worker_tokens["access_token"], household["id"], "member@example.test")

    changed = client.post(
        f"/api/v1/people/{person['id']}/status",
        json={"status": "moved", "status_date": "2025-04-03"},
        headers={"Authorization": f"Bearer {worker_tokens['access_token']}"},
    )
    assert changed.status_code == 200
    assert changed.json()["id"] == person["id"]
    assert changed.json()["status"] == "moved"
    assert changed.json()["status_date"] == "2025-04-03"

    with session_factory() as session:
        stored_person = session.get(Person, person["id"])
        assert stored_person is not None
        assert stored_person.status == "moved"
        assert session.scalar(
            select(AuditLog.id).where(
                AuditLog.action == "person.status_changed", AuditLog.resource_id == stored_person.id
            )
        ) is not None


def test_email_verification_is_required_for_head_and_consent_is_recorded(household_context):
    client, emails, _, sender, _ = household_context
    worker_tokens = _login(client, emails["worker"])
    household = _create_household(client, worker_tokens["access_token"]).json()
    person = _create_person(client, worker_tokens["access_token"], household["id"], "member@example.test")
    auth_header = {"Authorization": f"Bearer {worker_tokens['access_token']}"}

    set_head = f"/api/v1/households/{household['id']}/head"
    assert client.post(set_head, json={"person_id": person["id"]}, headers=auth_header).status_code == 409

    request_url = f"/api/v1/people/{person['id']}/email/request-verification"
    assert client.post(request_url, headers=auth_header).status_code == 202
    assert len(sender.codes) == 1 and len(sender.codes[0]) == 6
    assert client.post(request_url, headers=auth_header).status_code == 429

    verified = client.post(
        f"/api/v1/people/{person['id']}/email/verify",
        json={"code": sender.codes[0]},
        headers=auth_header,
    )
    assert verified.status_code == 200
    assert client.post(set_head, json={"person_id": person["id"]}, headers=auth_header).status_code == 200

    consent = client.post(
        f"/api/v1/households/{household['id']}/consent",
        json={
            "consent_given": True,
            "adult_visibility": [{"person_id": person["id"], "visible_to_head": False}],
        },
        headers=auth_header,
    )
    assert consent.status_code == 200
    detail = client.get(f"/api/v1/households/{household['id']}", headers=auth_header)
    assert detail.status_code == 200
    assert detail.json()["consent_recorded_at"] is not None
    assert detail.json()["people"][0]["visible_to_head"] is False

    changed_email = client.patch(
        f"/api/v1/people/{person['id']}",
        json={"email": "replacement@example.test"},
        headers=auth_header,
    )
    assert changed_email.status_code == 200
    assert changed_email.json()["email_verified_at"] is None
    assert client.get(f"/api/v1/households/{household['id']}", headers=auth_header).json()[
        "head_person_id"
    ] is None
