"""Read-only, process-local sample workspace independent of hosted accounts."""
import atexit
from contextvars import ContextVar
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock

from sqlalchemy.orm import sessionmaker

EMAIL = "demo@kriyant.test"
PASSWORD = "Explore-Kriyant"
active = ContextVar("public_demo", default=False)
_lock = Lock()
_stores = None


def stores():
    global _stores
    with _lock:
        if _stores is None:
            from app import database, seed
            from app.v1 import store

            directory = TemporaryDirectory(prefix="kriyant-demo-")
            base = "sqlite:///" + Path(directory.name).as_posix()
            engine = database.build_engine(base + "/studio.db")
            database.init_db(engine)
            studio = sessionmaker(bind=engine, expire_on_commit=False)
            ledger = store.session_factory(store.bootstrap(store.create_v1_engine(base + "/ops.db")))
            with studio() as db:
                seed.seed_demo_data(db)
                from app.enterprise.seed import seed_enterprise_data
                seed_enterprise_data(db)
            with ledger() as db:
                store.seed_demo(db)
            atexit.register(engine.dispose)
            atexit.register(ledger.kw["bind"].dispose)
            _stores = studio, ledger, directory
        return _stores
