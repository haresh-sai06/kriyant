from collections.abc import Generator
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings


class Base(DeclarativeBase):
    pass


def build_engine(database_url: str | None = None, **engine_options):
    url = database_url or get_settings().normalized_database_url
    connect_args = {"check_same_thread": False} if url.startswith("sqlite") else {}
    if url in {"sqlite://", "sqlite:///:memory:"}:
        from sqlalchemy.pool import StaticPool
        return create_engine(url, poolclass=StaticPool, connect_args=connect_args)
    return create_engine(url, future=True, pool_pre_ping=True, connect_args=connect_args, **engine_options)


engine = build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def init_db(target_engine=None) -> None:
    from app import models  # noqa: F401
    from app.enterprise import models as enterprise_models  # noqa: F401

    Base.metadata.create_all(bind=target_engine or engine)


def get_db() -> Generator[Session, None, None]:
    from app import public_demo
    db = public_demo.stores()[0]() if public_demo.active.get() else SessionLocal()
    try:
        yield db
    finally:
        db.close()
