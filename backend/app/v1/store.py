"""SQLite and PostgreSQL persistence for the Member 2 /v1 runtime.

PostgreSQL tables are created in schema ``v1`` so they do not collide with
Member 1 tables in ``public`` (notably ``public.incidents``). SQLite, used by
tests, keeps the same table names in the default schema.
"""

from __future__ import annotations

import base64
import os
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from threading import Lock
from typing import NoReturn
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    and_,
    create_engine,
    event,
    or_,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker, synonym
from sqlalchemy.pool import StaticPool

from app.config import get_settings
from app.v1.errors import V1Error

PAGE_SIZE = 100
OVERLAP_MESSAGE = "Shift windows overlap. Each boundary time must belong to exactly one shift."
IDEMPOTENCY_TTL_HOURS = 24
SEED_AT = datetime(2025, 12, 25, tzinfo=timezone.utc)

SITE1_ID = "11111111-1111-4111-8111-111111111111"
SITE2_ID = "22222222-2222-4222-8222-222222222222"
SITE1_CODE = "site-1"
SITE2_CODE = "site-2"

USER_MEENA_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001"
USER_RAVI_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002"
USER_LEAD_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003"
USER_LEAD_B_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0004"
USER_SITE2_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0005"

MEM_MEENA_ID = "abababab-abab-4aba-8aba-abababab0001"
MEM_RAVI_ID = "abababab-abab-4aba-8aba-abababab0002"
MEM_LEAD_A_ID = "abababab-abab-4aba-8aba-abababab0003"
MEM_LEAD_B_ID = "abababab-abab-4aba-8aba-abababab0004"
MEM_SITE2_ID = "abababab-abab-4aba-8aba-abababab0005"

LINE1_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001"
LINE2_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002"

ASSET_M12_ID = "cccccccc-cccc-4ccc-8ccc-cccccccc0001"
ASSET_M21_ID = "cccccccc-cccc-4ccc-8ccc-cccccccc0002"

SIGNAL_S12_ID = "dddddddd-dddd-4ddd-8ddd-dddddddd0001"
SIGNAL_S21_ID = "dddddddd-dddd-4ddd-8ddd-dddddddd0002"

LIMIT_L7_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeee0001"
LIMIT_L21_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeee0002"

QUEUE_SUP1_ID = "ffffffff-ffff-4fff-8fff-ffffffff0001"
QUEUE_MAINT1_ID = "ffffffff-ffff-4fff-8fff-ffffffff0002"
QUEUE_SUP2_ID = "ffffffff-ffff-4fff-8fff-ffffffff0003"
QUEUE_MAINT2_ID = "ffffffff-ffff-4fff-8fff-ffffffff0004"

LESSON_APPROVED_ID = "12121212-1212-4121-8121-121212120001"
LESSON_RETIRED_ID = "12121212-1212-4121-8121-121212120002"
AGENT_M12_ID = "13131313-1313-4131-8131-131313130001"
VERSION_ACTIVE_ID = "14141414-1414-4141-8141-141414140001"
REPLAY_ID = "15151515-1515-4151-8151-151515150001"
REVIEW_ID = "16161616-1616-4161-8161-161616160001"
RULE_STATE_ID = "17171717-1717-4171-8171-171717170001"
ASSIGN_A_ID = "18181818-1818-4181-8181-181818180001"
ASSIGN_B_ID = "18181818-1818-4181-8181-181818180002"
ASSIGN_UNOWNED_ID = "18181818-1818-4181-8181-181818180003"
ASSIGN_SITE2_ID = "18181818-1818-4181-8181-181818180004"
SAMPLE_S12_A_ID = "19191919-1919-4191-8191-191919190001"
SAMPLE_S12_B_ID = "19191919-1919-4191-8191-191919190002"
SAMPLE_S21_ID = "19191919-1919-4191-8191-191919190003"

V1_TABLES = (
    "sites",
    "users",
    "memberships",
    "lines",
    "assets",
    "signals",
    "limits",
    "samples",
    "lessons",
    "assignments",
    "queues",
    "agents",
    "versions",
    "replays",
    "reviews",
    "rule_state",
    "runs",
    "steps",
    "incidents",
    "tickets",
    "alerts",
    "handovers",
    "outbox",
    "audit",
    "idempotency_keys",
)


def new_id() -> str:
    return str(uuid4())


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def iso_z(value: datetime) -> str:
    rendered = as_utc(value).isoformat()
    if rendered.endswith("+00:00"):
        return rendered[:-6] + "Z"
    return rendered


def json_type():
    return JSON().with_variant(JSONB(), "postgresql")


def uuid_pk():
    return mapped_column(Uuid(as_uuid=False), primary_key=True, default=new_id)


def uuid_nn():
    return mapped_column(Uuid(as_uuid=False), nullable=False)


def uuid_ok():
    return mapped_column(Uuid(as_uuid=False), nullable=True)


def created_col():
    return mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class Base(DeclarativeBase):
    pass


class Site(Base):
    __tablename__ = "sites"

    id: Mapped[str] = uuid_pk()
    code: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    zone: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = created_col()


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = uuid_pk()
    subject: Mapped[str] = mapped_column(String(80), nullable=False, unique=True)
    display_name: Mapped[str] = mapped_column(String(160), nullable=False)
    locale: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Line(Base):
    __tablename__ = "lines"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_lines_site_id"),
        UniqueConstraint("site_id", "code", name="uq_lines_site_code"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_lines_site"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (
        CheckConstraint(
            "role IN ('operator', 'technician', 'supervisor', 'admin')",
            name="ck_memberships_role",
        ),
        UniqueConstraint("site_id", "id", name="uq_memberships_site_id"),
        UniqueConstraint("site_id", "user_id", name="uq_memberships_site_user"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_memberships_site"),
        ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_memberships_user"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_memberships_line",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    user_id: Mapped[str] = uuid_nn()
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    line_id: Mapped[str | None] = uuid_ok()
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = created_col()


class Queue(Base):
    __tablename__ = "queues"
    __table_args__ = (
        CheckConstraint("kind IN ('supervisor', 'maintenance')", name="ck_queues_kind"),
        UniqueConstraint("site_id", "id", name="uq_queues_site_id"),
        UniqueConstraint("site_id", "code", name="uq_queues_site_code"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_queues_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_queues_line",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Asset(Base):
    __tablename__ = "assets"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_assets_site_id"),
        UniqueConstraint("site_id", "code", name="uq_assets_site_code"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_assets_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_assets_line",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    state: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Signal(Base):
    __tablename__ = "signals"
    __table_args__ = (
        CheckConstraint("stale_after_s > 0", name="ck_signals_stale"),
        UniqueConstraint("site_id", "id", name="uq_signals_site_id"),
        UniqueConstraint("site_id", "code", name="uq_signals_site_code"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_signals_site"),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_signals_asset",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    metric: Mapped[str] = mapped_column(String(64), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    stale_after_s: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = created_col()


class Limit(Base):
    __tablename__ = "limits"
    __table_args__ = (
        CheckConstraint("revision >= 1", name="ck_limits_revision"),
        UniqueConstraint("site_id", "id", name="uq_limits_site_id"),
        UniqueConstraint("site_id", "code", name="uq_limits_site_code"),
        UniqueConstraint("site_id", "signal_id", "revision", name="uq_limits_signal_revision"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_limits_site"),
        ForeignKeyConstraint(
            ["site_id", "signal_id"],
            ["signals.site_id", "signals.id"],
            name="fk_limits_signal",
        ),
        ForeignKeyConstraint(
            ["site_id", "approved_by"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_limits_approver",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    approved_by: Mapped[str] = uuid_nn()
    created_at: Mapped[datetime] = created_col()


class Sample(Base):
    __tablename__ = "samples"
    __table_args__ = (
        CheckConstraint("quality IN ('good', 'bad', 'uncertain')", name="ck_samples_quality"),
        UniqueConstraint("site_id", "id", name="uq_samples_site_id"),
        UniqueConstraint("site_id", "event_id", name="uq_samples_site_event"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_samples_site"),
        ForeignKeyConstraint(
            ["site_id", "signal_id"],
            ["signals.site_id", "signals.id"],
            name="fk_samples_signal",
        ),
        Index("samples_site_signal_observed_idx", "site_id", "signal_id", "observed_at"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    event_id: Mapped[str] = mapped_column(String(160), nullable=False)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    quality: Mapped[str] = mapped_column(String(16), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Lesson(Base):
    __tablename__ = "lessons"
    __table_args__ = (
        CheckConstraint("status IN ('draft', 'approved', 'retired')", name="ck_lessons_status"),
        CheckConstraint("revision >= 1", name="ck_lessons_revision"),
        CheckConstraint("status <> 'retired' OR retired_at IS NOT NULL", name="ck_lessons_retired"),
        CheckConstraint(
            "status <> 'approved' OR (reviewer_id IS NOT NULL AND consent_at IS NOT NULL AND reviewer_id <> author_id)",
            name="ck_lessons_approval",
        ),
        UniqueConstraint("site_id", "id", name="uq_lessons_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_lessons_site"),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_lessons_asset",
        ),
        ForeignKeyConstraint(
            ["site_id", "author_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_lessons_author",
        ),
        ForeignKeyConstraint(
            ["site_id", "reviewer_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_lessons_reviewer",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    author_id: Mapped[str] = uuid_nn()
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    repair_refs: Mapped[list] = mapped_column(json_type(), nullable=False, default=list)
    reviewer_id: Mapped[str | None] = uuid_ok()
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_col()


class Assignment(Base):
    __tablename__ = "assignments"
    __table_args__ = (
        CheckConstraint("starts_at < ends_at", name="ck_assignments_window"),
        UniqueConstraint("site_id", "id", name="uq_assignments_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_assignments_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_assignments_line",
        ),
        ForeignKeyConstraint(
            ["site_id", "queue_id"],
            ["queues.site_id", "queues.id"],
            name="fk_assignments_queue",
        ),
        ForeignKeyConstraint(
            ["site_id", "owner_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_assignments_owner",
        ),
        Index("assignments_line_window_idx", "site_id", "line_id", "starts_at", "ends_at"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    queue_id: Mapped[str] = uuid_nn()
    owner_id: Mapped[str | None] = uuid_ok()
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Agent(Base):
    __tablename__ = "agents"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'paused', 'retired')", name="ck_agents_status"),
        UniqueConstraint("site_id", "id", name="uq_agents_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_agents_site"),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_agents_asset",
        ),
        ForeignKeyConstraint(
            ["site_id", "active_version_id"],
            ["versions.site_id", "versions.id"],
            name="fk_agents_active_version",
            use_alter=True,
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    active_version_id: Mapped[str | None] = uuid_ok()
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Version(Base):
    __tablename__ = "versions"
    __table_args__ = (
        CheckConstraint("number >= 1", name="ck_versions_number"),
        CheckConstraint("duration_s > 0", name="ck_versions_duration"),
        CheckConstraint(
            "status IN ('draft', 'replayed', 'active', 'paused', 'retired', 'rejected')",
            name="ck_versions_status",
        ),
        UniqueConstraint("site_id", "id", name="uq_versions_site_id"),
        UniqueConstraint("agent_id", "number", name="uq_versions_agent_number"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_versions_site"),
        ForeignKeyConstraint(
            ["site_id", "agent_id"],
            ["agents.site_id", "agents.id"],
            name="fk_versions_agent",
        ),
        ForeignKeyConstraint(
            ["site_id", "author_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_versions_author",
        ),
        ForeignKeyConstraint(
            ["site_id", "limit_id"],
            ["limits.site_id", "limits.id"],
            name="fk_versions_limit",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    agent_id: Mapped[str] = uuid_nn()
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    author_id: Mapped[str] = uuid_nn()
    limit_id: Mapped[str] = uuid_nn()
    duration_s: Mapped[int] = mapped_column(Integer, nullable=False)
    actions: Mapped[list] = mapped_column(json_type(), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Replay(Base):
    __tablename__ = "replays"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_replays_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_replays_site"),
        ForeignKeyConstraint(
            ["site_id", "version_id"],
            ["versions.site_id", "versions.id"],
            name="fk_replays_version",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    version_id: Mapped[str] = uuid_nn()
    fixture_id: Mapped[str] = mapped_column(String(64), nullable=False)
    result: Mapped[str] = mapped_column(String(32), nullable=False)
    evidence: Mapped[dict] = mapped_column(json_type(), nullable=False, default=dict)
    created_at: Mapped[datetime] = created_col()


class Review(Base):
    __tablename__ = "reviews"
    __table_args__ = (
        CheckConstraint("decision IN ('approve', 'reject', 'return')", name="ck_reviews_decision"),
        UniqueConstraint("site_id", "id", name="uq_reviews_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_reviews_site"),
        ForeignKeyConstraint(
            ["site_id", "version_id"],
            ["versions.site_id", "versions.id"],
            name="fk_reviews_version",
        ),
        ForeignKeyConstraint(
            ["site_id", "reviewer_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_reviews_reviewer",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    version_id: Mapped[str] = uuid_nn()
    reviewer_id: Mapped[str] = uuid_nn()
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    reason: Mapped[str | None] = mapped_column(Text)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = created_col()


class RuleState(Base):
    __tablename__ = "rule_state"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_rule_state_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_rule_state_site"),
        ForeignKeyConstraint(
            ["site_id", "version_id"],
            ["versions.site_id", "versions.id"],
            name="fk_rule_state_version",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    version_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), nullable=False, unique=True)
    last_event_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    high_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    armed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = created_col()


class Incident(Base):
    __tablename__ = "incidents"
    __table_args__ = (
        CheckConstraint("state IN ('open', 'acknowledged', 'closed')", name="ck_incidents_state"),
        CheckConstraint("(state = 'closed') = (closed_at IS NOT NULL)", name="ck_incidents_closed"),
        UniqueConstraint("site_id", "id", name="uq_incidents_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_incidents_site"),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_incidents_asset",
        ),
        ForeignKeyConstraint(
            ["site_id", "signal_id"],
            ["signals.site_id", "signals.id"],
            name="fk_incidents_signal",
        ),
        ForeignKeyConstraint(
            ["site_id", "version_id"],
            ["versions.site_id", "versions.id"],
            name="fk_incidents_version",
        ),
        ForeignKeyConstraint(
            ["site_id", "queue_id"],
            ["queues.site_id", "queues.id"],
            name="fk_incidents_queue",
        ),
        ForeignKeyConstraint(
            ["site_id", "owner_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_incidents_owner",
        ),
        Index(
            "uq_incidents_one_open",
            "site_id",
            "asset_id",
            "signal_id",
            unique=True,
            sqlite_where=text("state <> 'closed'"),
            postgresql_where=text("state <> 'closed'"),
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    version_id: Mapped[str] = uuid_nn()
    queue_id: Mapped[str] = uuid_nn()
    owner_id: Mapped[str | None] = uuid_ok()
    state: Mapped[str] = mapped_column(String(32), nullable=False)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    findings: Mapped[str | None] = mapped_column(Text)
    # pending while ERP retries; delivered once the external id is stored.
    ticket_status: Mapped[str | None] = mapped_column(String(32))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_col()


class Run(Base):
    __tablename__ = "runs"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_runs_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_runs_site"),
        ForeignKeyConstraint(
            ["site_id", "version_id"],
            ["versions.site_id", "versions.id"],
            name="fk_runs_version",
        ),
        ForeignKeyConstraint(
            ["site_id", "incident_id"],
            ["incidents.site_id", "incidents.id"],
            name="fk_runs_incident",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    version_id: Mapped[str] = uuid_nn()
    incident_id: Mapped[str | None] = uuid_ok()
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    correlation_id: Mapped[str] = mapped_column(String(160), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Step(Base):
    __tablename__ = "steps"
    __table_args__ = (
        CheckConstraint("attempt >= 1", name="ck_steps_attempt"),
        UniqueConstraint("site_id", "id", name="uq_steps_site_id"),
        UniqueConstraint("run_id", "name", "attempt", name="uq_steps_run_name_attempt"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_steps_site"),
        ForeignKeyConstraint(
            ["site_id", "run_id"],
            ["runs.site_id", "runs.id"],
            name="fk_steps_run",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    run_id: Mapped[str] = uuid_nn()
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    attempt: Mapped[int] = mapped_column(Integer, nullable=False)
    outcome: Mapped[str | None] = mapped_column(String(32))
    evidence_refs: Mapped[list] = mapped_column(json_type(), nullable=False, default=list)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_col()


class Ticket(Base):
    __tablename__ = "tickets"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_tickets_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_tickets_site"),
        ForeignKeyConstraint(
            ["site_id", "incident_id"],
            ["incidents.site_id", "incidents.id"],
            name="fk_tickets_incident",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    incident_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), nullable=False, unique=True)
    external_id: Mapped[str | None] = mapped_column(String(160))
    state: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_alerts_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_alerts_site"),
        ForeignKeyConstraint(
            ["site_id", "incident_id"],
            ["incidents.site_id", "incidents.id"],
            name="fk_alerts_incident",
        ),
        ForeignKeyConstraint(
            ["site_id", "queue_id"],
            ["queues.site_id", "queues.id"],
            name="fk_alerts_queue",
        ),
        ForeignKeyConstraint(
            ["site_id", "ack_by"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_alerts_ack_by",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    incident_id: Mapped[str] = uuid_nn()
    queue_id: Mapped[str] = uuid_nn()
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ack_by: Mapped[str | None] = uuid_ok()
    ack_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_col()


class Handover(Base):
    __tablename__ = "handovers"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_handovers_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_handovers_site"),
        ForeignKeyConstraint(
            ["site_id", "accepted_by"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_handovers_accepted_by",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    shift_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    snapshot: Mapped[dict] = mapped_column(json_type(), nullable=False)
    accepted_by: Mapped[str | None] = uuid_ok()
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_col()


class Outbox(Base):
    __tablename__ = "outbox"
    __table_args__ = (
        CheckConstraint("attempts >= 0", name="ck_outbox_attempts"),
        CheckConstraint("state IN ('pending', 'leased', 'done', 'dead')", name="ck_outbox_state"),
        UniqueConstraint("site_id", "id", name="uq_outbox_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_outbox_site"),
        Index(
            "outbox_due_pending_idx",
            "due_at",
            sqlite_where=text("state = 'pending'"),
            postgresql_where=text("state = 'pending'"),
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    dedupe_key: Mapped[str] = mapped_column("key", String(255), nullable=False, unique=True)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    payload: Mapped[dict] = mapped_column(json_type(), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Alias used by the worker lease API. Same column as lease_until.
    lease_expires_at = synonym("lease_until")
    leased_by: Mapped[str | None] = mapped_column(String(80))
    state: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = created_col()


class Audit(Base):
    __tablename__ = "audit"
    __table_args__ = (
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_audit_site"),
        ForeignKeyConstraint(
            ["site_id", "actor_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_audit_actor",
        ),
        Index("audit_trace_id_idx", "trace_id"),
        Index("audit_site_at_idx", "site_id", "at"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    actor_id: Mapped[str] = uuid_nn()
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    resource_id: Mapped[str] = mapped_column(Text, nullable=False)
    result: Mapped[str] = mapped_column(String(32), nullable=False)
    trace_id: Mapped[str] = mapped_column(String(80), nullable=False)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = created_col()


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"
    __table_args__ = (
        UniqueConstraint("key", "method", "path", "site_id", "user_id", name="uq_idempotency_binding"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_idempotency_site"),
        ForeignKeyConstraint(
            ["site_id", "user_id"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_idempotency_actor",
        ),
        Index("idempotency_keys_expires_idx", "expires_at"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    user_id: Mapped[str] = uuid_nn()
    idem_key: Mapped[str] = mapped_column("key", String(255), nullable=False)
    method: Mapped[str] = mapped_column(String(16), nullable=False)
    path: Mapped[str] = mapped_column(String(512), nullable=False)
    body_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    response_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    created_at: Mapped[datetime] = created_col()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


@dataclass(frozen=True)
class Actor:
    user_id: str
    site_id: str
    site_code: str
    line_id: str | None
    trace_id: str


def record_audit(
    db: Session,
    *,
    site_id: str,
    actor_id: str,
    action: str,
    resource_id: str,
    result: str,
    trace_id: str,
    at: datetime | None = None,
) -> None:
    db.add(
        Audit(
            site_id=site_id,
            actor_id=actor_id,
            action=action,
            resource_id=resource_id,
            result=result,
            trace_id=trace_id,
            at=at or utcnow(),
        )
    )


def unavailable(db: Session, actor: Actor) -> NoReturn:
    """Deny without echoing any field from outside the caller's site."""
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="access.denied",
        resource_id="unavailable",
        result="denied",
        trace_id=actor.trace_id,
    )
    db.commit()
    raise V1Error(404, "not_found", "Resource unavailable.")


def reject_foreign_site(db: Session, actor: Actor, site_ref: str | None) -> None:
    if site_ref and site_ref not in (actor.site_id, actor.site_code):
        unavailable(db, actor)


def _by_id_or_code(db: Session, model, site_id: str, ref: str):
    row = db.scalar(select(model).where(model.site_id == site_id, model.id == ref))
    if row is None and hasattr(model, "code"):
        row = db.scalar(select(model).where(model.site_id == site_id, model.code == ref))
    return row


def resolve_line(db: Session, actor: Actor, ref: str) -> Line:
    row = _by_id_or_code(db, Line, actor.site_id, ref)
    if row is None or (actor.line_id and row.id != actor.line_id):
        unavailable(db, actor)
    return row


def resolve_asset(db: Session, actor: Actor, ref: str, line: Line) -> Asset:
    row = _by_id_or_code(db, Asset, actor.site_id, ref)
    if row is None or (actor.line_id and row.line_id != actor.line_id):
        unavailable(db, actor)
    if row.line_id != line.id:
        raise V1Error(422, "invalid", "Asset is not on that line.")
    return row


def resolve_queue(db: Session, actor: Actor, ref: str, line: Line) -> Queue:
    row = db.scalar(
        select(Queue).where(Queue.site_id == actor.site_id, Queue.line_id == line.id, Queue.id == ref)
    )
    if row is None:
        row = db.scalar(
            select(Queue).where(Queue.site_id == actor.site_id, Queue.line_id == line.id, Queue.code == ref)
        )
    if row is None:
        unavailable(db, actor)
    return row


def resolve_owner(db: Session, actor: Actor, ref: str) -> User:
    stmt = (
        select(User)
        .join(Membership, Membership.user_id == User.id)
        .where(
            Membership.site_id == actor.site_id,
            Membership.active.is_(True),
            or_(User.id == ref, User.subject == ref),
        )
    )
    if actor.line_id:
        stmt = stmt.where(or_(Membership.line_id == actor.line_id, Membership.line_id.is_(None)))
    row = db.scalar(stmt)
    if row is None:
        unavailable(db, actor)
    return row


def supervisor_queue(db: Session, actor: Actor, line: Line) -> Queue:
    scoped = select(Queue).where(
        Queue.site_id == actor.site_id,
        Queue.kind == "supervisor",
        Queue.line_id == line.id,
    )
    row = db.scalar(scoped)
    if row is None:
        raise V1Error(503, "unavailable", "Supervisor queue is not configured.")
    return row


def encode_cursor(raw: str) -> str:
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(cursor: str) -> str:
    padded = cursor + ("=" * (-len(cursor) % 4))
    try:
        return base64.urlsafe_b64decode(padded.encode()).decode()
    except Exception as exc:
        raise V1Error(422, "invalid", "Invalid cursor.") from exc


def _page(rows: list, cursor_value) -> tuple[list, str | None]:
    if len(rows) <= PAGE_SIZE:
        return rows, None
    kept = rows[:PAGE_SIZE]
    return kept, encode_cursor(cursor_value(kept[-1]))


def list_queues(db: Session, actor: Actor, cursor: str | None, site_ref: str | None = None) -> dict:
    reject_foreign_site(db, actor, site_ref)
    stmt = select(Queue).where(Queue.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(Queue.line_id == actor.line_id)
    stmt = stmt.order_by(Queue.id)
    if cursor:
        stmt = stmt.where(Queue.id > decode_cursor(cursor))
    rows = list(db.scalars(stmt.limit(PAGE_SIZE + 1)))
    kept, next_cursor = _page(rows, lambda row: row.id)
    return {
        "items": [{"queueId": row.id, "lineId": row.line_id, "name": row.name} for row in kept],
        "nextCursor": next_cursor,
    }


def assignment_payload(row: Assignment, *, include_id: bool = False) -> dict:
    payload = {
        "lineId": row.line_id,
        "ownerId": row.owner_id,
        "queueId": row.queue_id,
        "startsAt": iso_z(row.starts_at),
        "endsAt": iso_z(row.ends_at),
    }
    if include_id:
        payload = {"assignmentId": row.id, **payload}
    return payload


def list_assignments(db: Session, actor: Actor, cursor: str | None, site_ref: str | None = None) -> dict:
    reject_foreign_site(db, actor, site_ref)
    stmt = select(Assignment).where(Assignment.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(Assignment.line_id == actor.line_id)
    stmt = stmt.order_by(Assignment.starts_at, Assignment.id)
    if cursor:
        last = db.scalar(
            select(Assignment).where(Assignment.site_id == actor.site_id, Assignment.id == decode_cursor(cursor))
        )
        if last is None or (actor.line_id and last.line_id != actor.line_id):
            raise V1Error(422, "invalid", "Invalid cursor.")
        stmt = stmt.where(
            or_(
                Assignment.starts_at > last.starts_at,
                and_(Assignment.starts_at == last.starts_at, Assignment.id > last.id),
            )
        )
    rows = list(db.scalars(stmt.limit(PAGE_SIZE + 1)))
    kept, next_cursor = _page(rows, lambda row: row.id)
    return {"items": [assignment_payload(row) for row in kept], "nextCursor": next_cursor}


def list_audit(db: Session, actor: Actor, cursor: str | None, site_ref: str | None = None) -> dict:
    reject_foreign_site(db, actor, site_ref)
    stmt = select(Audit).where(Audit.site_id == actor.site_id).order_by(Audit.at.desc(), Audit.id.desc())
    if cursor:
        last = db.scalar(select(Audit).where(Audit.site_id == actor.site_id, Audit.id == decode_cursor(cursor)))
        if last is None:
            raise V1Error(422, "invalid", "Invalid cursor.")
        stmt = stmt.where(or_(Audit.at < last.at, and_(Audit.at == last.at, Audit.id < last.id)))
    rows = list(db.scalars(stmt.limit(PAGE_SIZE + 1)))
    kept, next_cursor = _page(rows, lambda row: row.id)
    return {
        "items": [
            {
                "actorId": row.actor_id,
                "action": row.action,
                "resourceId": row.resource_id,
                "result": row.result,
                "traceId": row.trace_id,
                "at": iso_z(row.at),
            }
            for row in kept
        ],
        "nextCursor": next_cursor,
    }


def create_assignment(
    db: Session,
    actor: Actor,
    *,
    line_ref: str,
    queue_ref: str,
    owner_ref: str | None,
    starts_at: datetime,
    ends_at: datetime,
) -> dict:
    starts_at = as_utc(starts_at)
    ends_at = as_utc(ends_at)
    if starts_at >= ends_at:
        raise V1Error(422, "invalid", "startsAt must be before endsAt.")
    line = resolve_line(db, actor, line_ref)
    queue = resolve_queue(db, actor, queue_ref, line)
    owner_id = resolve_owner(db, actor, owner_ref).id if owner_ref else None
    clash = db.scalar(
        select(Assignment.id).where(
            Assignment.site_id == actor.site_id,
            Assignment.line_id == line.id,
            Assignment.starts_at < ends_at,
            Assignment.ends_at > starts_at,
        )
    )
    if clash:
        raise V1Error(409, "conflict", OVERLAP_MESSAGE)
    row = Assignment(
        site_id=actor.site_id,
        line_id=line.id,
        queue_id=queue.id,
        owner_id=owner_id,
        starts_at=starts_at,
        ends_at=ends_at,
    )
    db.add(row)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        message = OVERLAP_MESSAGE if "overlap" in str(exc).lower() else "The request conflicts with existing state."
        raise V1Error(409, "conflict", message) from exc
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="assignment.create",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return assignment_payload(row, include_id=True)


def resolve_duty(
    db: Session,
    actor: Actor,
    *,
    line_ref: str,
    asset_ref: str,
    at_time: datetime,
) -> dict:
    """Resolve the owner for a half-open shift. Missing owners stay visible.

    A timestamp belongs to the window that contains it, using [start, end).
    When that window has no owner, or no window covers the time, the duty
    routes to the site's supervisor queue and ownerNeeded stays true.
    """
    at_time = as_utc(at_time)
    line = resolve_line(db, actor, line_ref)
    asset = resolve_asset(db, actor, asset_ref, line)
    covering = list(
        db.scalars(
            select(Assignment).where(
                Assignment.site_id == actor.site_id,
                Assignment.line_id == line.id,
                Assignment.starts_at <= at_time,
                Assignment.ends_at > at_time,
            )
        )
    )
    if len(covering) > 1:
        raise V1Error(409, "conflict", OVERLAP_MESSAGE)
    assignment = covering[0] if covering else None
    owner_id = assignment.owner_id if assignment and assignment.owner_id else None
    if owner_id:
        queue_id = assignment.queue_id
    else:
        queue_id = supervisor_queue(db, actor, line).id
    return {
        "lineId": line.id,
        "assetId": asset.id,
        "at": iso_z(at_time),
        "ownerId": owner_id,
        "queueId": queue_id,
        "ownerNeeded": owner_id is None,
        "assignmentId": assignment.id if assignment else None,
    }


def database_ready(db: Session) -> bool:
    db.execute(text("SELECT 1"))
    return True


def normalize_url(url: str) -> str:
    cleaned = url.strip()
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://") and "+psycopg" not in cleaned.split("://", 1)[0]:
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    return cleaned


def resolve_database_url() -> str:
    override = os.environ.get("V1_DATABASE_URL", "").strip()
    primary = get_settings().normalized_database_url
    if override and normalize_url(override) != primary:
        return normalize_url(override)
    # SQLite lacks PostgreSQL schemas. Keep the two incidents tables separate.
    if primary.startswith("sqlite"):
        from sqlalchemy.engine import make_url
        url = make_url(primary)
        if url.database and url.database != ":memory:":
            return str(url.set(database=url.database + ".v1.db"))
    return primary


def create_v1_engine(url: str, **engine_options):
    kwargs: dict = {"future": True, "pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if url in {"sqlite://", "sqlite:///:memory:"} or ":memory:" in url:
            kwargs["poolclass"] = StaticPool
    engine = create_engine(url, **(kwargs | engine_options))
    if engine.dialect.name == "sqlite":

        @event.listens_for(engine, "connect")
        def _enable_sqlite_fks(dbapi_conn, _record):
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def attach_v1_schema(engine):
    """Put PostgreSQL tables in schema v1. SQLite is unchanged."""
    if engine.dialect.name != "postgresql":
        return engine
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS v1")
    return engine.execution_options(schema_translate_map={None: "v1"})


_SQLITE_OVERLAP_INSERT = """
CREATE TRIGGER IF NOT EXISTS trg_assignments_no_overlap_ins
BEFORE INSERT ON assignments
FOR EACH ROW
WHEN EXISTS (
    SELECT 1 FROM assignments AS existing
    WHERE existing.site_id = NEW.site_id
      AND existing.line_id = NEW.line_id
      AND existing.starts_at < NEW.ends_at
      AND NEW.starts_at < existing.ends_at
)
BEGIN
    SELECT RAISE(ABORT, 'overlapping shift window');
END
"""

_SQLITE_OVERLAP_UPDATE = """
CREATE TRIGGER IF NOT EXISTS trg_assignments_no_overlap_upd
BEFORE UPDATE ON assignments
FOR EACH ROW
WHEN EXISTS (
    SELECT 1 FROM assignments AS existing
    WHERE existing.site_id = NEW.site_id
      AND existing.line_id = NEW.line_id
      AND existing.id <> NEW.id
      AND existing.starts_at < NEW.ends_at
      AND NEW.starts_at < existing.ends_at
)
BEGIN
    SELECT RAISE(ABORT, 'overlapping shift window');
END
"""

_POSTGRES_OVERLAP_FN = """
CREATE OR REPLACE FUNCTION v1.prevent_assignment_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM v1.assignments AS existing
        WHERE existing.site_id = NEW.site_id
          AND existing.line_id = NEW.line_id
          AND existing.id <> NEW.id
          AND existing.starts_at < NEW.ends_at
          AND NEW.starts_at < existing.ends_at
    ) THEN
        RAISE EXCEPTION 'overlapping shift window'
            USING ERRCODE = 'exclusion_violation';
    END IF;
    RETURN NEW;
END;
$$
"""

_POSTGRES_OVERLAP_DROP = "DROP TRIGGER IF EXISTS trg_assignments_no_overlap ON v1.assignments"
_POSTGRES_OVERLAP_CREATE = """
CREATE TRIGGER trg_assignments_no_overlap
BEFORE INSERT OR UPDATE ON v1.assignments
FOR EACH ROW
EXECUTE FUNCTION v1.prevent_assignment_overlap()
"""


def install_overlap_guard(engine) -> None:
    if engine.dialect.name == "sqlite":
        statements = (_SQLITE_OVERLAP_INSERT, _SQLITE_OVERLAP_UPDATE)
    elif engine.dialect.name == "postgresql":
        statements = (_POSTGRES_OVERLAP_FN, _POSTGRES_OVERLAP_DROP, _POSTGRES_OVERLAP_CREATE)
    else:
        return
    with engine.begin() as conn:
        for statement in statements:
            conn.exec_driver_sql(statement)


def init_schema(engine) -> None:
    # Register extension models before create_all. Imported here so store can
    # finish loading before ops models import this module.
    import app.v1.ops.models  # noqa: F401

    # Existing installations predate the composite reference used by
    # sample_extensions. create_all only supplies it on new databases.
    if engine.dialect.name == "postgresql":
        with engine.begin() as conn:
            if conn.scalar(text("SELECT to_regclass('v1.samples') IS NOT NULL")):
                conn.exec_driver_sql(
                    "CREATE UNIQUE INDEX IF NOT EXISTS uq_samples_site_id "
                    "ON v1.samples (site_id, id)"
                )
    Base.metadata.create_all(bind=engine)
    install_overlap_guard(engine)
    from app.v1.ops.migrate import ensure_ops_storage

    ensure_ops_storage(engine)


def seed_demo(db: Session) -> None:
    if db.get(Site, SITE1_ID) is not None:
        return
    moment = SEED_AT
    db.add_all(
        [
            Site(id=SITE1_ID, code=SITE1_CODE, name="Site 1", zone="IN-SOUTH", created_at=moment),
            Site(id=SITE2_ID, code=SITE2_CODE, name="Site 2", zone="IN-NORTH", created_at=moment),
            User(id=USER_MEENA_ID, subject="meena", display_name="Meena", locale="ta", created_at=moment),
            User(id=USER_RAVI_ID, subject="ravi", display_name="Ravi", locale="ta", created_at=moment),
            User(id=USER_LEAD_A_ID, subject="shift-lead-a", display_name="Shift Lead A", locale="en", created_at=moment),
            User(id=USER_LEAD_B_ID, subject="shift-lead-b", display_name="Shift Lead B", locale="en", created_at=moment),
            User(id=USER_SITE2_ID, subject="site2-user", display_name="Site 2 User", locale="en", created_at=moment),
        ]
    )
    db.flush()
    db.add_all(
        [
            Line(id=LINE1_ID, site_id=SITE1_ID, code="L1", name="Line L1", created_at=moment),
            Line(id=LINE2_ID, site_id=SITE2_ID, code="L2", name="Line L2", created_at=moment),
        ]
    )
    db.flush()
    db.add_all(
        [
            Membership(id=MEM_MEENA_ID, site_id=SITE1_ID, user_id=USER_MEENA_ID, role="operator", line_id=LINE1_ID, active=True, created_at=moment),
            Membership(id=MEM_RAVI_ID, site_id=SITE1_ID, user_id=USER_RAVI_ID, role="technician", line_id=LINE1_ID, active=True, created_at=moment),
            Membership(id=MEM_LEAD_A_ID, site_id=SITE1_ID, user_id=USER_LEAD_A_ID, role="supervisor", line_id=LINE1_ID, active=True, created_at=moment),
            Membership(id=MEM_LEAD_B_ID, site_id=SITE1_ID, user_id=USER_LEAD_B_ID, role="supervisor", line_id=LINE1_ID, active=True, created_at=moment),
            Membership(id=MEM_SITE2_ID, site_id=SITE2_ID, user_id=USER_SITE2_ID, role="supervisor", line_id=LINE2_ID, active=True, created_at=moment),
            Queue(id=QUEUE_SUP1_ID, site_id=SITE1_ID, line_id=LINE1_ID, code="SUP-S1", name="Site 1 Supervisor Queue", kind="supervisor", created_at=moment),
            Queue(id=QUEUE_MAINT1_ID, site_id=SITE1_ID, line_id=LINE1_ID, code="MAINT-L1", name="Line L1 Maintenance", kind="maintenance", created_at=moment),
            Queue(id=QUEUE_SUP2_ID, site_id=SITE2_ID, line_id=LINE2_ID, code="SUP-S2", name="Site 2 Supervisor Queue", kind="supervisor", created_at=moment),
            Queue(id=QUEUE_MAINT2_ID, site_id=SITE2_ID, line_id=LINE2_ID, code="MAINT-L2", name="Line L2 Maintenance", kind="maintenance", created_at=moment),
            Asset(id=ASSET_M12_ID, site_id=SITE1_ID, line_id=LINE1_ID, code="M12", state="nominal", created_at=moment),
            Asset(id=ASSET_M21_ID, site_id=SITE2_ID, line_id=LINE2_ID, code="M21", state="nominal", created_at=moment),
        ]
    )
    db.flush()
    db.add_all(
        [
            Signal(id=SIGNAL_S12_ID, site_id=SITE1_ID, asset_id=ASSET_M12_ID, code="S12_VIB", metric="vibration", unit="mm/s", stale_after_s=15, created_at=moment),
            Signal(id=SIGNAL_S21_ID, site_id=SITE2_ID, asset_id=ASSET_M21_ID, code="S21_VIB", metric="vibration", unit="mm/s", stale_after_s=15, created_at=moment),
        ]
    )
    db.flush()
    db.add_all(
        [
            Limit(id=LIMIT_L7_ID, site_id=SITE1_ID, signal_id=SIGNAL_S12_ID, code="L7", revision=1, value=Decimal("7.5"), approved_by=USER_LEAD_A_ID, created_at=moment),
            Limit(id=LIMIT_L21_ID, site_id=SITE2_ID, signal_id=SIGNAL_S21_ID, code="L21", revision=1, value=Decimal("7.5"), approved_by=USER_SITE2_ID, created_at=moment),
            Sample(id=SAMPLE_S12_A_ID, site_id=SITE1_ID, signal_id=SIGNAL_S12_ID, event_id="EVT-S12-001", observed_at=datetime(2026, 1, 1, 9, 0, tzinfo=timezone.utc), value=Decimal("3.2"), quality="good", created_at=moment),
            Sample(id=SAMPLE_S12_B_ID, site_id=SITE1_ID, signal_id=SIGNAL_S12_ID, event_id="EVT-S12-002", observed_at=datetime(2026, 1, 1, 9, 0, 10, tzinfo=timezone.utc), value=Decimal("8.1"), quality="good", created_at=moment),
            Sample(id=SAMPLE_S21_ID, site_id=SITE2_ID, signal_id=SIGNAL_S21_ID, event_id="EVT-S21-001", observed_at=datetime(2026, 1, 1, 9, 0, tzinfo=timezone.utc), value=Decimal("2.4"), quality="good", created_at=moment),
            Lesson(
                id=LESSON_APPROVED_ID,
                site_id=SITE1_ID,
                asset_id=ASSET_M12_ID,
                author_id=USER_RAVI_ID,
                consent_at=datetime(2025, 10, 20, tzinfo=timezone.utc),
                revision=1,
                body="Sustained vibration above the saved limit on M12 was previously traced to a loose drive-end bearing locknut. Re-torque and re-grease before the shaft scores.",
                repair_refs=[{
                    "repairId": "REP-M12-BEARING",
                    "assetCode": "M12",
                    "summary": "Drive-end bearing locknut re-torqued and re-greased after sustained vibration.",
                    "performedAt": "2025-10-15T09:30:00Z",
                }],
                reviewer_id=USER_LEAD_A_ID,
                status="approved",
                created_at=moment,
            ),
            Lesson(
                id=LESSON_RETIRED_ID,
                site_id=SITE1_ID,
                asset_id=ASSET_M12_ID,
                author_id=USER_RAVI_ID,
                consent_at=datetime(2025, 10, 1, tzinfo=timezone.utc),
                revision=1,
                body="Withdrawn note: unverified guess that the coolant pump caused the vibration.",
                repair_refs=[],
                reviewer_id=USER_LEAD_A_ID,
                status="retired",
                retired_at=datetime(2025, 11, 1, tzinfo=timezone.utc),
                created_at=moment,
            ),
            Agent(id=AGENT_M12_ID, site_id=SITE1_ID, asset_id=ASSET_M12_ID, active_version_id=None, status="active", created_at=moment),
        ]
    )
    db.flush()
    db.add(
        Version(
            id=VERSION_ACTIVE_ID,
            site_id=SITE1_ID,
            agent_id=AGENT_M12_ID,
            number=1,
            author_id=USER_RAVI_ID,
            limit_id=LIMIT_L7_ID,
            duration_s=300,
            actions=["history", "ticket", "alert"],
            status="active",
            created_at=moment,
        )
    )
    db.flush()
    agent = db.get(Agent, AGENT_M12_ID)
    assert agent is not None
    agent.active_version_id = VERSION_ACTIVE_ID
    db.add_all(
        [
            Replay(id=REPLAY_ID, site_id=SITE1_ID, version_id=VERSION_ACTIVE_ID, fixture_id="suite", result="passed", evidence={"externalWrites": 0}, created_at=moment),
            Review(id=REVIEW_ID, site_id=SITE1_ID, version_id=VERSION_ACTIVE_ID, reviewer_id=USER_LEAD_A_ID, decision="approve", reason="Active rule: M12 vibration above L7 for 300 seconds.", decided_at=datetime(2025, 12, 20, tzinfo=timezone.utc), created_at=moment),
            RuleState(id=RULE_STATE_ID, site_id=SITE1_ID, version_id=VERSION_ACTIVE_ID, armed=True, created_at=moment),
            Assignment(id=ASSIGN_A_ID, site_id=SITE1_ID, line_id=LINE1_ID, queue_id=QUEUE_MAINT1_ID, owner_id=USER_LEAD_A_ID, starts_at=datetime(2026, 1, 1, 0, 0, tzinfo=timezone.utc), ends_at=datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc), created_at=moment),
            Assignment(id=ASSIGN_B_ID, site_id=SITE1_ID, line_id=LINE1_ID, queue_id=QUEUE_MAINT1_ID, owner_id=USER_LEAD_B_ID, starts_at=datetime(2026, 1, 1, 8, 0, tzinfo=timezone.utc), ends_at=datetime(2026, 1, 1, 16, 0, tzinfo=timezone.utc), created_at=moment),
            Assignment(id=ASSIGN_UNOWNED_ID, site_id=SITE1_ID, line_id=LINE1_ID, queue_id=QUEUE_MAINT1_ID, owner_id=None, starts_at=datetime(2026, 1, 1, 16, 0, tzinfo=timezone.utc), ends_at=datetime(2026, 1, 2, 0, 0, tzinfo=timezone.utc), created_at=moment),
            Assignment(id=ASSIGN_SITE2_ID, site_id=SITE2_ID, line_id=LINE2_ID, queue_id=QUEUE_MAINT2_ID, owner_id=USER_SITE2_ID, starts_at=datetime(2026, 1, 1, 0, 0, tzinfo=timezone.utc), ends_at=datetime(2026, 1, 2, 0, 0, tzinfo=timezone.utc), created_at=moment),
        ]
    )
    db.commit()


def bootstrap(engine):
    bound = attach_v1_schema(engine)
    init_schema(bound)
    return bound


_lock = Lock()
_Session: sessionmaker[Session] | None = None


def session_factory(engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def init_v1() -> sessionmaker[Session]:
    global _Session
    from app import public_demo
    if public_demo.active.get():
        return public_demo.stores()[1]
    with _lock:
        if _Session is None:
            engine = bootstrap(create_v1_engine(resolve_database_url()))
            factory = session_factory(engine)
            with factory() as db:
                seed_demo(db)
            _Session = factory
        return _Session


def get_v1_db():
    db = init_v1()()
    try:
        yield db
    finally:
        db.close()
