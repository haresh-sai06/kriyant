from uuid import uuid4

from fastapi.testclient import TestClient

from app import auth
from app.main import app


def test_hosted_signup_requires_emailed_code(monkeypatch):
    monkeypatch.setattr(auth, "HOSTED", True)
    for name in ("HOST", "FROM", "USER", "PASSWORD"):
        monkeypatch.setenv("KRIYANT_SMTP_" + name, "configured")
    monkeypatch.setenv("KRIYANT_SELF_SIGNUP", "1")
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
