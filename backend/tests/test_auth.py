from fastapi.testclient import TestClient

from app.auth import hasher
from app.database import get_db
from app.main import app
from app.models import Account
from app.services import agent_service, gateway


def test_sessions_and_roles(db_session):
    password = "a test passphrase"
    db_session.add(Account(email="test@example.org", name="Operator", role="operator",
                           password_hash=hasher.hash(password)))
    db_session.commit()
    for service in (app, agent_service, gateway):
        service.dependency_overrides[get_db] = lambda: db_session
    try:
        http = TestClient(app)
        assert http.get("/api/workspace").status_code == 401
        credentials = {"email": "test@example.org", "password": password}
        assert http.post("/api/auth/login", json=credentials, headers={"origin":"https://invalid.example"}).status_code == 403
        login = http.post("/api/auth/login", json=credentials)
        assert login.status_code == 200 and "HttpOnly" in login.headers["set-cookie"]
        assert http.get("/api/workspace").status_code == 200
        path = "/api/rules/1/approval"
        assert http.post(path, json={"supervisor_role": "supervisor"}).status_code == 403
        assert TestClient(agent_service).post(path, json={}).status_code == 401
        assert TestClient(gateway).get("/api/workspace").status_code == 401
        old = http.cookies.get("kriyant_session")
        assert http.post("/api/auth/password", json={"current": password, "replacement": "a second passphrase"}).status_code == 200
        assert TestClient(app, cookies={"kriyant_session": old}).get("/api/auth/me").status_code == 401
        assert http.post("/api/auth/logout").status_code == 200
        assert http.get("/api/auth/me").status_code == 401
    finally:
        for service in (app, agent_service, gateway):
            service.dependency_overrides.clear()
