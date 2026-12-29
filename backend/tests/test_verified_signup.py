from uuid import uuid4

from fastapi.testclient import TestClient

from app import auth
from app.main import app


def test_hosted_signup_requires_emailed_code(monkeypatch):
    monkeypatch.setattr(auth, "HOSTED", True)
    for name in ("HOST", "FROM", "USER", "PASSWORD"):
        monkeypatch.setenv("KRIYANT_SMTP_" + name, "configured")
    monkeypatch.delenv("KRIYANT_SELF_SIGNUP", raising=False)
    monkeypatch.setenv("RENDER", "true")
    delivered = {}
    monkeypatch.setattr(auth, "send_signup_code", delivered.__setitem__)
    email = f"new-{uuid4().hex}@example.com"
    credentials = {"email": email, "password": "long-test-password"}
    account = {**credentials, "name": "New visitor"}
    with TestClient(app, base_url="https://testserver") as client:
        assert client.get("/api/auth/options").json()["email_verification"]
        assert client.post("/api/auth/signup-code", json={"email": email}).status_code == 202
        assert client.post("/api/auth/register", json=account).status_code == 422
        assert client.post("/api/auth/login", json=credentials).status_code == 401
        verified = {**account, "code": delivered[email]}
        assert client.post("/api/auth/register", json=verified).status_code == 201
        assert client.post("/api/auth/register", json=verified).status_code == 422
        assert client.post("/api/auth/logout").status_code == 200
        assert client.post("/api/auth/login", json=credentials).status_code == 200
        created = client.post("/v1/enterprise/orgs/onboard", json={
            "organisation":{"name":"Jio", "industry":"manufacturing"},
            "factory":{"name":"B","lines":["Z"]}, "starter":"food"})
        assert created.status_code == 201, created.text
        headers = {"X-Org-Id":created.json()["org_id"]}
        session = client.get("/v1/enterprise/session", headers=headers).json()
        assert session["role"] == "org_admin" and session["org_name"] == "Jio"
        assert "connectors:manage" in session["permissions"]
        assert len(client.get("/v1/enterprise/live/workspace", headers=headers).json()["assets"]) == 5


def test_signup_requires_configured_mail(monkeypatch):
    monkeypatch.setattr(auth, "HOSTED", True)
    monkeypatch.delenv("KRIYANT_SMTP_PASSWORD", raising=False)
    with TestClient(app, base_url="https://testserver") as client:
        assert not client.get("/api/auth/options").json()["registration"]
        assert client.post("/api/auth/signup-code", json={"email":"no@example.org"}).status_code == 403
