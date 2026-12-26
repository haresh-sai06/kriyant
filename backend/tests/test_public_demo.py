"""Verify that public preview requests cannot use private data or mutate state."""
from fastapi.testclient import TestClient


def test_public_demo(monkeypatch):
    from app import auth, public_demo
    from app.main import app
    from app.database import get_db, build_engine, init_db
    from sqlalchemy.orm import sessionmaker

    monkeypatch.setattr(auth, "PUBLIC_DEMO", True)
    monkeypatch.setattr(auth, "INTEGRATED", True)
    monkeypatch.setattr(auth, "COOKIE_PATH", "/")
    private = build_engine("sqlite://")
    init_db(private)
    factory = sessionmaker(bind=private)

    def private_db():
        if public_demo.active.get():
            yield from get_db()
        else:
            with factory() as db:
                yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, private_db)
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"email": public_demo.EMAIL, "password": "wrong"}).status_code == 401
    login = c.post("/api/auth/login", json={"email": public_demo.EMAIL, "password": public_demo.PASSWORD})
    assert login.json()["preview"] is True
    assert c.get("/api/workspace").json()["machine"]["id"] == "M-12"
    assert c.get("/v1/ops/context").is_success
    for path in ("/api/auth/password", "/api/demo/reset", "/api/voice/speak", "/v1/handovers"):
        assert c.post(path, json={}).status_code == 403
    assert c.post("/api/auth/logout").is_success
    assert c.get("/api/workspace").status_code == 401
    private.dispose()
