from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import select

from app.models import AccessGrant
from test_households import _create_household, _create_person, _login, household_context


def _headers(client, email):
    return {"Authorization": f"Bearer {_login(client, email)['access_token']}"}


def _person_in_source_facility(client, emails):
    worker = _headers(client, emails["worker"])
    household = _create_household(client, worker["Authorization"].removeprefix("Bearer ")).json()
    person = _create_person(client, worker["Authorization"].removeprefix("Bearer "), household["id"],
                            f"consent-{household['id']}@example.test")
    return person["id"]


def _request_and_approve(client, emails, person_id, scopes):
    recipient = _headers(client, emails["doctor_b"])
    request = client.post("/api/v1/consents", headers=recipient, json={
        "person_id": person_id, "purpose": "Synthetic continuity of care", "data_scope": scopes,
        "duration_days": 30, "consent_text_version": "prototype-text-1", "method": "paper",
    })
    assert request.status_code == 201, request.text
    approval = client.post(f"/api/v1/consents/{request.json()['id']}/approve",
                           headers=_headers(client, emails["doctor_a"]))
    assert approval.status_code == 200, approval.text
    return request.json()["id"]


def test_cross_facility_access_requires_approved_matching_scope_and_revoke(household_context):
    client, emails, _, _, _ = household_context
    person_id = _person_in_source_facility(client, emails)
    recipient = _headers(client, emails["doctor_b"])
    url = f"/api/v1/people/{person_id}/visits"
    assert client.get(url, headers=recipient).status_code == 403

    consent_id = _request_and_approve(client, emails, person_id, ["visits"])
    assert client.get(url, headers=recipient).status_code == 200
    # A visits-only grant does not authorize health-profile data.
    profile = client.get(f"/api/v1/people/{person_id}/health-profile", headers=recipient)
    assert profile.status_code == 403

    revoked = client.post(f"/api/v1/consents/{consent_id}/revoke", headers=recipient)
    assert revoked.status_code == 200, revoked.text
    assert client.get(url, headers=recipient).status_code == 403


def test_expired_grant_stops_cross_facility_access(household_context):
    client, emails, _, _, session_factory = household_context
    person_id = _person_in_source_facility(client, emails)
    _request_and_approve(client, emails, person_id, ["visits"])
    with session_factory() as session:
        grant = session.scalar(select(AccessGrant).where(AccessGrant.person_id == UUID(person_id)))
        grant.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        session.commit()
    response = client.get(f"/api/v1/people/{person_id}/visits", headers=_headers(client, emails["doctor_b"]))
    assert response.status_code == 403
