from datetime import datetime, timezone

from test_households import _create_household, _login, household_context


def _headers(client, email):
    token = _login(client, email)["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _visit(client, worker_headers, household_id):
    response = client.post("/api/v1/visits", headers=worker_headers, json={
        "household_id": household_id, "visited_at": datetime.now(timezone.utc).isoformat(),
        "people_present": [], "changes_since_last_time": [],
    })
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_only_doctors_can_review(household_context):
    client, emails, _, _, _ = household_context
    worker_headers = _headers(client, emails["worker"])
    household = _create_household(client, worker_headers["Authorization"].removeprefix("Bearer ")).json()
    visit_id = _visit(client, worker_headers, household["id"])
    review = {"status": "reviewed", "note": "Synthetic review", "referral_flag": False}
    worker_result = client.post(f"/api/v1/visits/{visit_id}/review", headers=worker_headers, json=review)
    assert worker_result.status_code == 403
    doctor_result = client.post(f"/api/v1/visits/{visit_id}/review",
                                headers=_headers(client, emails["doctor_a"]), json=review)
    assert doctor_result.status_code == 200, doctor_result.text
    assert doctor_result.json()["status"] == "reviewed"
    assert doctor_result.json()["reviewed_at"] is not None


def test_facility_isolation_and_hospital_filters_pagination(household_context):
    client, emails, _, _, _ = household_context
    worker_headers = _headers(client, emails["worker"])
    household = _create_household(client, worker_headers["Authorization"].removeprefix("Bearer ")).json()
    visit_ids = [_visit(client, worker_headers, household["id"]) for _ in range(3)]
    doctor_headers = _headers(client, emails["doctor_a"])
    reviewed = client.post(f"/api/v1/visits/{visit_ids[0]}/review", headers=doctor_headers,
                           json={"status": "needs_follow_up", "follow_up_date": "2030-01-01",
                                 "referral_flag": True})
    assert reviewed.status_code == 200, reviewed.text

    filtered = client.get("/api/v1/hospital/visits?status=pending&offset=0&limit=1", headers=doctor_headers)
    assert filtered.status_code == 200, filtered.text
    assert filtered.json()["total"] == 2
    assert len(filtered.json()["items"]) == 1
    follow_up_filtered = client.get("/api/v1/hospital/visits?status=needs_follow_up", headers=doctor_headers)
    assert follow_up_filtered.json()["total"] == 1

    other_doctor = _headers(client, emails["doctor_b"])
    isolated = client.get("/api/v1/hospital/visits", headers=other_doctor)
    assert isolated.status_code == 200, isolated.text
    assert isolated.json()["total"] == 0
    denied = client.post(f"/api/v1/visits/{visit_ids[0]}/review", headers=other_doctor,
                         json={"status": "reviewed"})
    assert denied.status_code == 403
