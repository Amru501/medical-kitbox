from fastapi.testclient import TestClient

from app.db.session import get_db
from app.main import app


class FakeResult:
    def scalar_one(self) -> int:
        return 1


class FakeSession:
    def execute(self, statement):
        assert str(statement) == "SELECT 1"
        return FakeResult()


def override_get_db():
    yield FakeSession()


app.dependency_overrides[get_db] = override_get_db


def test_health_returns_ok():
    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_health_allows_capacitor_web_origin():
    with TestClient(app) as client:
        response = client.get("/api/v1/health", headers={"Origin": "https://localhost"})

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "https://localhost"
