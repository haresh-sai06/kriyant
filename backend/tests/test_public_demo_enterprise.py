from fastapi.testclient import TestClient

from app import auth, public_demo
from app.main import app


def test_demo_session_opens_isolated_read_only_enterprise_workspace(monkeypatch):
    monkeypatch.setattr(auth, "PUBLIC_DEMO", True)
    monkeypatch.setattr(auth, "LOCAL_OPEN", False)
    with TestClient(app, base_url="https://testserver") as client:
        login = client.post("/api/auth/login", json={
            "email": public_demo.EMAIL, "password": public_demo.PASSWORD,
        })
        assert login.status_code == 200
        assert login.json()["preview"] is True
        assert client.get("/api/auth/me").status_code == 200
        session = client.get("/v1/enterprise/session")
        assert session.status_code == 200, session.text
        assert session.json()["org_id"] == "org-chennai-auto"
        assert client.get("/v1/enterprise/orgs").status_code == 200
        assert client.get("/v1/enterprise/session", headers={"X-Org-Id": "real-org"}).status_code == 403
        assert client.post("/v1/enterprise/orgs", json={"name": "forbidden"}).status_code == 403
