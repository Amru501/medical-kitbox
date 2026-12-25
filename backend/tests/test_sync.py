from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import select

from app.models import Facility, Household, SyncConflict, SyncReceipt
from test_households import _login, household_context


def _headers(client, email):
    token = _login(client, email)["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _household_item(client_id=None, timestamp=None):
    return {
        "kind": "household", "client_id": str(client_id or uuid4()),
        "client_timestamp": (timestamp or datetime.now(timezone.utc)).isoformat(),
        "data": {"house_name": "Synthetic Sync Home", "building_number": "S-9", "village_or_ward": "Test Ward"},
    }


def test_replaying_batch_is_idempotent_and_reports_clock_skew(household_context):
    client, emails, _, _, session_factory = household_context
    headers = _headers(client, emails["worker"])
    household_client_id, person_client_id = uuid4(), uuid4()
    timestamp = datetime.now(timezone.utc) - timedelta(days=3)
    batch = {"items": [
        _household_item(household_client_id, timestamp),
        {"kind": "person", "client_id": str(person_client_id), "client_timestamp": timestamp.isoformat(),
         "household_client_id": str(household_client_id),
         "data": {"full_name": "Synthetic Sync Person", "date_of_birth": "1990-01-01", "sex": "unspecified",
                  "relationship_to_head": "member", "blood_group": "unknown"}},
    ]}
    first = client.post("/api/v1/sync", headers=headers, json=batch)
    assert first.status_code == 200, first.text
    assert [item["status"] for item in first.json()["results"]] == ["created", "created"]
    assert first.json()["results"][0]["clock_skew_seconds"] > 0
    replay = client.post("/api/v1/sync", headers=headers, json=batch)
    assert replay.status_code == 200, replay.text
    assert [item["status"] for item in replay.json()["results"]] == ["duplicate", "duplicate"]
    assert [item["server_id"] for item in first.json()["results"]] == [item["server_id"] for item in replay.json()["results"]]
    with session_factory() as session:
        assert session.scalar(select(SyncReceipt.client_id).where(SyncReceipt.client_id == household_client_id)) is not None


def test_sync_partial_failure_does_not_block_valid_item(household_context):
    client, emails, _, _, _ = household_context
    headers = _headers(client, emails["worker"])
    batch = {"items": [
        _household_item(),
        {"kind": "person", "client_id": str(uuid4()), "client_timestamp": datetime.now(timezone.utc).isoformat(),
         "household_client_id": str(uuid4()),
         "data": {"full_name": "Synthetic Orphan", "date_of_birth": "1990-01-01", "sex": "unspecified",
                  "relationship_to_head": "member", "blood_group": "unknown"}},
    ]}
    response = client.post("/api/v1/sync", headers=headers, json=batch)
    assert response.status_code == 200, response.text
    assert [item["status"] for item in response.json()["results"]] == ["created", "rejected"]
    assert response.json()["results"][1]["reason"] == "parent_not_synced"


def test_unauthorized_item_does_not_block_authorized_item(household_context):
    client, emails, _, _, session_factory = household_context
    headers = _headers(client, emails["worker"])
    with session_factory() as session:
        facility = Facility(name="Synthetic Other Facility", code=f"SYNC-{uuid4().hex}",
                            facility_type="clinic", address="Synthetic address")
        session.add(facility)
        session.flush()
        household = Household(house_name="Synthetic Other Home", building_number="X-1",
                              village_or_ward="Other Ward", primary_facility_id=facility.id)
        session.add(household)
        session.commit()
        target_id, updated_at = household.id, household.updated_at
    batch = {"items": [
        {"kind": "household", "client_id": str(uuid4()), "client_timestamp": datetime.now(timezone.utc).isoformat(),
         "operation": "update", "target_id": str(target_id), "base_updated_at": updated_at.isoformat(),
         "data": {"house_name": "Synthetic Edited", "building_number": "X-1", "village_or_ward": "Other Ward"}},
        _household_item(),
    ]}
    response = client.post("/api/v1/sync", headers=headers, json=batch)
    assert response.status_code == 200, response.text
    assert [item["status"] for item in response.json()["results"]] == ["rejected", "created"]
    assert response.json()["results"][0]["reason"] == "not_authorized"


def test_stale_edit_is_kept_for_review_without_overwriting_server(household_context):
    client, emails, _, _, session_factory = household_context
    headers = _headers(client, emails["worker"])
    created = client.post("/api/v1/sync", headers=headers,
                          json={"items": [_household_item()]}).json()["results"][0]
    target_id = created["server_id"]
    stale = datetime(2000, 1, 1, tzinfo=timezone.utc)
    response = client.post("/api/v1/sync", headers=headers, json={"items": [{
        "kind": "household", "client_id": str(uuid4()), "client_timestamp": datetime.now(timezone.utc).isoformat(),
        "operation": "update", "target_id": target_id, "base_updated_at": stale.isoformat(),
        "data": {"house_name": "Synthetic Conflict Draft", "building_number": "S-9", "village_or_ward": "Test Ward"},
    }]})
    assert response.status_code == 200, response.text
    result = response.json()["results"][0]
    assert result["status"] == "conflict"
    assert result["reason"] == "conflict_queued_for_review"
    with session_factory() as session:
        household = session.get(Household, target_id)
        conflict = session.scalar(select(SyncConflict).where(SyncConflict.server_id == target_id))
        assert household.house_name == "Synthetic Sync Home"
        assert conflict is not None and conflict.review_status == "pending"
