from uuid import uuid4

import pytest
from argon2 import PasswordHasher, Type
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.auth.dependencies import require_role
from app.auth import routes as auth_routes
from app.auth.tokens import create_access_token
from app.db.session import Base, get_db
from app.main import app
from app.models import Facility, User, UserRole


TEST_PASSWORD = "synthetic-test-password-42"


def test_login_is_rate_limited_by_ip(monkeypatch):
    monkeypatch.setattr(auth_routes.settings, "login_rate_limit_per_minute", 2)
    client_ip = f"synthetic-ip-{uuid4().hex}"
    auth_routes._enforce_ip_rate_limit(client_ip)
    auth_routes._enforce_ip_rate_limit(client_ip)
    with pytest.raises(HTTPException) as error:
        auth_routes._enforce_ip_rate_limit(client_ip)
    assert error.value.status_code == 429


@pytest.fixture
def auth_client(test_engine):
    engine = test_engine
    Base.metadata.create_all(engine)
    with engine.connect() as connection:
        transaction = connection.begin()

        def override_get_db():
            with Session(bind=connection, join_transaction_mode="create_savepoint") as session:
                yield session

        previous_overrides = app.dependency_overrides.copy()
        app.dependency_overrides[get_db] = override_get_db
        client = TestClient(app)
        suffix = uuid4().hex
        with Session(bind=connection, join_transaction_mode="create_savepoint") as session:
            facility = Facility(
                name="Synthetic Auth Test Facility",
                code=f"AUTH-{suffix}",
                facility_type="clinic",
                address="Synthetic test address",
            )
            session.add(facility)
            session.flush()
            user = User(
                facility_id=facility.id,
                full_name="Synthetic Auth Test User",
                email=f"auth-{suffix}@example.test",
                password_hash=PasswordHasher(type=Type.ID).hash(TEST_PASSWORD),
                role=UserRole.worker,
            )
            session.add(user)
            session.commit()
            user_id = user.id

        def session_factory() -> Session:
            return Session(bind=connection, join_transaction_mode="create_savepoint")

        try:
            yield client, user_id, f"auth-{suffix}@example.test", session_factory
        finally:
            client.close()
            app.dependency_overrides.clear()
            app.dependency_overrides.update(previous_overrides)
            transaction.rollback()


def test_no_token_expired_token_inactive_user_and_wrong_role(auth_client):
    client, user_id, _, _ = auth_client
    assert client.get("/api/v1/me").status_code == 401

    expired = create_access_token(user_id, uuid4(), expires_in=-1)
    assert client.get("/api/v1/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401

    with pytest.raises(HTTPException) as error:
        require_role(UserRole.doctor)(user=User(role=UserRole.worker))
    assert error.value.status_code == 403


def test_inactive_user_cannot_use_access_token(auth_client):
    client, user_id, email, session_factory = auth_client
    login_response = client.post(
        "/api/v1/auth/login", json={"email": email, "password": TEST_PASSWORD}
    )
    assert login_response.status_code == 200
    token = login_response.json()["access_token"]

    with session_factory() as session:
        user = session.get(User, user_id)
        user.is_active = False
        session.commit()

    response = client.get("/api/v1/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_five_failed_logins_lock_account_for_15_minutes(auth_client):
    client, _, email, _ = auth_client
    for attempt in range(4):
        response = client.post(
            "/api/v1/auth/login", json={"email": email, "password": f"wrong-{attempt}"}
        )
        assert response.status_code == 401

    fifth = client.post("/api/v1/auth/login", json={"email": email, "password": "wrong-final"})
    assert fifth.status_code == 423
    correct_password = client.post(
        "/api/v1/auth/login", json={"email": email, "password": TEST_PASSWORD}
    )
    assert correct_password.status_code == 423


def test_refresh_rotates_and_logout_revokes(auth_client):
    client, _, email, _ = auth_client
    login_response = client.post(
        "/api/v1/auth/login", json={"email": email, "password": TEST_PASSWORD}
    )
    assert login_response.status_code == 200
    initial = login_response.json()

    refreshed = client.post("/api/v1/auth/refresh", json={"refresh_token": initial["refresh_token"]})
    assert refreshed.status_code == 200
    rotated = refreshed.json()
    assert rotated["refresh_token"] != initial["refresh_token"]
    assert client.post(
        "/api/v1/auth/refresh", json={"refresh_token": initial["refresh_token"]}
    ).status_code == 401
    assert client.get(
        "/api/v1/me", headers={"Authorization": f"Bearer {initial['access_token']}"}
    ).status_code == 401

    logout_response = client.post(
        "/api/v1/auth/logout",
        json={"refresh_token": rotated["refresh_token"]},
        headers={"Authorization": f"Bearer {rotated['access_token']}"},
    )
    assert logout_response.status_code == 204
    assert client.post(
        "/api/v1/auth/refresh", json={"refresh_token": rotated["refresh_token"]}
    ).status_code == 401
    assert client.get(
        "/api/v1/me", headers={"Authorization": f"Bearer {rotated['access_token']}"}
    ).status_code == 401
