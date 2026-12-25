from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select

from app.models import Encounter, Observation, Visit

from test_households import _create_household, _create_person, _login, household_context


def _auth(client, email):
    token = _login(client, email)["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_full_visit_and_encounter_saved(household_context):
    client, emails, _, _, session_factory = household_context
    headers = _auth(client, emails["worker"])
    household = _create_household(client, headers["Authorization"].removeprefix("Bearer "))
    assert household.status_code == 201, household.text
    person = _create_person(client, headers["Authorization"].removeprefix("Bearer "),
                            household.json()["id"], "visit-person@example.test")
    response = client.post("/api/v1/visits", headers=headers, json={
        "household_id": household.json()["id"], "visited_at": "2025-01-02T10:00:00Z",
        "people_present": [person["id"]], "changes_since_last_time": [], "notes": "Synthetic visit",
    })
    assert response.status_code == 201, response.text
    visit_id = response.json()["id"]
    encounters = client.post(f"/api/v1/visits/{visit_id}/encounters", headers=headers, json=[{
        "person_id": person["id"], "symptoms_text": "Synthetic symptom note", "observations": [],
    }])
    assert encounters.status_code == 201, encounters.text
    detail = client.get(f"/api/v1/visits/{visit_id}", headers=headers)
    assert detail.status_code == 200, detail.text
    assert len(detail.json()["people_present"]) == 1
    assert len(detail.json()["encounters"]) == 1
    with session_factory() as session:
        assert session.scalar(select(Visit).where(Visit.id == visit_id)) is not None
        assert session.scalar(select(Encounter).where(Encounter.visit_id == visit_id)) is not None


def test_invalid_observation_rejected_until_rules_configured(household_context):
    client, emails, _, _, _ = household_context
    headers = _auth(client, emails["worker"])
    household = _create_household(client, headers["Authorization"].removeprefix("Bearer ")).json()
    person = _create_person(client, headers["Authorization"].removeprefix("Bearer "),
                            household["id"], "invalid-observation@example.test")
    visit = client.post("/api/v1/visits", headers=headers, json={
        "household_id": household["id"], "visited_at": "2025-01-02T10:00:00Z", "people_present": [person["id"]]
    }).json()
    response = client.post(f"/api/v1/visits/{visit['id']}/encounters", headers=headers, json=[{
        "person_id": person["id"], "observations": [{
            "type": "pulse", "value": "70", "unit": "unset", "measured_at": "2025-01-02T10:00:00Z",
            "source": "manual", "client_id": str(uuid4()),
        }],
    }])
    assert response.status_code == 422


def test_amendment_keeps_original(household_context, monkeypatch):
    import app.schemas.clinical as clinical

    monkeypatch.setattr(clinical, "validate_configured_unit", lambda _kind, unit: unit)
    monkeypatch.setattr(clinical, "validate_configured_range", lambda _kind, value, component=None: value)
    client, emails, _, _, session_factory = household_context
    headers = _auth(client, emails["worker"])
    household = _create_household(client, headers["Authorization"].removeprefix("Bearer ")).json()
    person = _create_person(client, headers["Authorization"].removeprefix("Bearer "),
                            household["id"], "amend-person@example.test")
    visit = client.post("/api/v1/visits", headers=headers, json={
        "household_id": household["id"], "visited_at": "2025-01-02T10:00:00Z", "people_present": [person["id"]]
    }).json()
    client.post(f"/api/v1/visits/{visit['id']}/encounters", headers=headers,
                json=[{"person_id": person["id"], "observations": []}])
    with session_factory() as session:
        encounter = session.scalar(select(Encounter).where(Encounter.visit_id == visit["id"]))
        encounter_id = encounter.id
        original = Observation(encounter_id=encounter.id, type="pulse", value=70, unit="test-unit",
                               measured_at=datetime(2025, 1, 2, tzinfo=timezone.utc), source="manual", client_id=uuid4())
        session.add(original)
        session.commit()
        original_id = str(original.id)
    response = client.post(f"/api/v1/observations/{original_id}/amend", headers=headers, json={
        "type": "pulse", "value": 72, "unit": "test-unit", "measured_at": "2025-01-02T11:00:00Z",
        "source": "manual", "client_id": str(uuid4()),
    })
    assert response.status_code == 201, response.text
    with session_factory() as session:
        rows = session.scalars(select(Observation).where(Observation.encounter_id == encounter_id).order_by(Observation.created_at)).all()
        assert len(rows) == 2
        assert rows[0].id == original.id and rows[0].amends_id is None
        assert rows[1].amends_id == original.id


def test_unassigned_worker_cannot_create_visit(household_context):
    client, emails, _, _, _ = household_context
    assigned_headers = _auth(client, emails["worker"])
    household = _create_household(client, assigned_headers["Authorization"].removeprefix("Bearer ")).json()
    unassigned_headers = _auth(client, emails["unassigned_worker"])
    response = client.post("/api/v1/visits", headers=unassigned_headers, json={
        "household_id": household["id"], "visited_at": "2025-01-02T10:00:00Z", "people_present": []
    })
    assert response.status_code == 403
