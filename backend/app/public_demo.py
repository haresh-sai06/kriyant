"""Isolated, disposable sample workspaces for public demo sessions."""
from contextvars import ContextVar
from pathlib import Path
from secrets import token_urlsafe
from time import monotonic
from tempfile import TemporaryDirectory
from threading import Lock

from sqlalchemy.pool import NullPool
from sqlalchemy.orm import sessionmaker

EMAIL = "demo@kriyant.test"
PASSWORD = "Explore-Kriyant"
active = ContextVar("public_demo", default=False)
_lock = Lock()
_stores = None
sandbox = ContextVar("demo_sandbox", default=None)
_sessions = {}


def new_session():
    with _lock:
        now = monotonic()
        for key, (expires, resources) in list(_sessions.items()):
            if expires <= now:
                del _sessions[key]
        if len(_sessions) >= 32:
            return None
        token = "preview-" + token_urlsafe(32)
        _sessions[token] = (now + 3600, None)
        return token


def session_stores(token):
    with _lock:
        session = _sessions.get(token)
        if session is None or session[0] <= monotonic():
            return None
        expires, resources = session
        if resources is None:
            resources = build_stores()
            _sessions[token] = (expires, resources)
        return resources


def end_session(token):
    with _lock:
        _sessions.pop(token, None)


def stores():
    current = sandbox.get()
    if current is not None:
        return current
    global _stores
    with _lock:
        if _stores is None:
            _stores = build_stores()
        return _stores


def build_stores():
    from app import database, seed
    from app.v1 import store

    directory = TemporaryDirectory(prefix="kriyant-demo-")
    base = "sqlite:///" + Path(directory.name).as_posix()
    engine = database.build_engine(base + "/studio.db", poolclass=NullPool)
    database.init_db(engine)
    studio = sessionmaker(bind=engine, expire_on_commit=False)
    ledger = store.session_factory(store.bootstrap(store.create_v1_engine(base + "/ops.db", poolclass=NullPool)))
    with studio() as db:
        seed.seed_demo_data(db)
        from app.enterprise.seed import seed_enterprise_data
        seed_enterprise_data(db)
    with ledger() as db:
        store.seed_demo(db)
    return studio, ledger, directory
