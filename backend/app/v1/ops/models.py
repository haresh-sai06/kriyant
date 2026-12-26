"""Extension tables for operations. Legacy v1 rows stay in their own tables.

Normalized readings remain ``samples``. These tables reference assets and
signals by internal id and do not copy sample values.
"""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)

from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import Uuid

from app.v1.store import Base, created_col, json_type, uuid_nn, uuid_ok, uuid_pk

OPS_TABLE_NAMES = frozenset(
    {
        "schema_migrations",
        "connections",
        "machine_clients",
        "discovery_runs",
        "candidates",
        "asset_profiles",
        "signal_bindings",
        "topology_edges",
        "ops_jobs",
        "sample_extensions",
        "telemetry_quarantine",
        "ingest_cursors",
        "sim_emitters",
        "sim_preview_points",
        "ops_approvals",
        "topology_heads",
        "topology_placements",
        "analysis_runs",
        "analysis_children",
        "analysis_links",
        "pipelines",
        "pipeline_revisions",
        "ops_limit_reviews",
        "ops_replays",
        "ops_review_decisions",
        "ops_deployments",
        "ops_eval_claims",
        "ops_worker_heartbeats",
        "ops_ingest_counters",
        "ops_advisory_deployments",
        "ops_predictions",
        "ops_advisory_feedback",
        "ops_gateway_identities",
        "ops_gateway_reports",
        "ops_studio_imports",
        "ops_studio_proposals",
        "ops_studio_incident_refs",
    }
)
FOUNDATIONS_VERSION = "002"
INGEST_VERSION = "003"
SIMULATOR_VERSION = "004"
DISCOVERY_VERSION = "005"
TOPOLOGY_VERSION = "006"
ANALYSIS_VERSION = "007"
EDITOR_VERSION = "008"
ACTIVATION_VERSION = "009"
LOOP_VERSION = "010"
ADVISORY_VERSION = "011"
FEEDBACK_VERSION = "012"
GATEWAY_VERSION = "013"
BRIDGE_VERSION = "014"


class SchemaMigration(Base):
    __tablename__ = "schema_migrations"

    version: Mapped[str] = mapped_column(String(32), primary_key=True)
    applied_at: Mapped[datetime] = created_col()


class Connection(Base):
    __tablename__ = "connections"
    __table_args__ = (
        CheckConstraint("kind IN ('simulator', 'external_gateway')", name="ck_connections_kind"),
        CheckConstraint("status IN ('draft', 'active', 'disabled')", name="ck_connections_status"),
        CheckConstraint(
            "transport_state IN ('unknown', 'reachable', 'offline')",
            name="ck_connections_transport",
        ),
        UniqueConstraint("site_id", "id", name="uq_connections_site_id"),
        UniqueConstraint("site_id", "line_id", "name", name="uq_connections_line_name"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_connections_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_connections_line",
        ),
        ForeignKeyConstraint(
            ["site_id", "created_by"],
            ["memberships.site_id", "memberships.user_id"],
            name="fk_connections_author",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft")
    transport_state: Mapped[str] = mapped_column(String(32), nullable=False, default="unknown")
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    industry_hint: Mapped[str | None] = mapped_column(String(32))
    code_prefix: Mapped[str | None] = mapped_column(String(40))
    last_contact_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_sample_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(Text)
    manifest_version: Mapped[str | None] = mapped_column(String(40))
    manifest_json: Mapped[dict | None] = mapped_column(json_type())
    lifecycle: Mapped[str | None] = mapped_column(String(32))
    production_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    setup_json: Mapped[dict | None] = mapped_column(json_type())
    created_by: Mapped[str] = uuid_nn()
    created_at: Mapped[datetime] = created_col()
    updated_at: Mapped[datetime] = created_col()


class SimEmitter(Base):
    """One synthetic emitter per connection. Preview only. Not a plant writer."""

    __tablename__ = "sim_emitters"
    __table_args__ = (
        CheckConstraint(
            "status IN ('idle', 'preview', 'paused', 'preview_complete')",
            name="ck_sim_emitters_status",
        ),
        CheckConstraint(
            "clock_mode IN ('live', 'virtual')",
            name="ck_sim_emitters_clock",
        ),
        CheckConstraint("cadence_s = 5", name="ck_sim_emitters_cadence"),
        CheckConstraint("seq >= 0", name="ck_sim_emitters_seq"),
        UniqueConstraint("site_id", "id", name="uq_sim_emitters_site_id"),
        UniqueConstraint("connection_id", name="uq_sim_emitters_connection"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_sim_emitters_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_sim_emitters_connection",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="idle")
    seed: Mapped[str] = mapped_column(String(64), nullable=False)
    scenario: Mapped[str] = mapped_column(String(32), nullable=False, default="normal")
    scenario_run_id: Mapped[str] = mapped_column(String(64), nullable=False)
    scenario_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    next_observed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    clock_mode: Mapped[str] = mapped_column(String(16), nullable=False, default="live")
    virtual_now: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cadence_s: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    created_at: Mapped[datetime] = created_col()


class SimPreviewPoint(Base):
    """Bounded demo preview. These rows are not samples and cannot open incidents."""

    __tablename__ = "sim_preview_points"
    __table_args__ = (
        CheckConstraint("demo = 1", name="ck_sim_preview_demo"),
        UniqueConstraint(
            "connection_id",
            "device_key",
            "tag_key",
            "seq",
            name="uq_sim_preview_seq",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_sim_preview_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_sim_preview_connection",
        ),
        ForeignKeyConstraint(["emitter_id"], ["sim_emitters.id"], name="fk_sim_preview_emitter"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    emitter_id: Mapped[str] = uuid_nn()
    device_key: Mapped[str] = mapped_column(String(160), nullable=False)
    tag_key: Mapped[str] = mapped_column(String(160), nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    value_text: Mapped[str] = mapped_column(String(40), nullable=False)
    unit: Mapped[str | None] = mapped_column(String(32))
    quality: Mapped[str] = mapped_column(String(16), nullable=False)
    mode: Mapped[str] = mapped_column(String(32), nullable=False)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    scenario: Mapped[str] = mapped_column(String(32), nullable=False)
    run_id: Mapped[str] = mapped_column(String(64), nullable=False)
    demo: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = created_col()


class MachineClient(Base):
    """Machine credential. Not a human membership and not a demo persona."""

    __tablename__ = "machine_clients"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_machine_clients_site_id"),
        UniqueConstraint("site_id", "client_key", name="uq_machine_clients_key"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_machine_clients_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_machine_clients_connection",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    client_key: Mapped[str] = mapped_column(String(160), nullable=False)
    secret_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = created_col()


class DiscoveryRun(Base):
    __tablename__ = "discovery_runs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'completed', 'failed')",
            name="ck_discovery_runs_status",
        ),
        UniqueConstraint("site_id", "id", name="uq_discovery_runs_site_id"),
        UniqueConstraint("site_id", "connection_id", "scan_key", name="uq_discovery_scan"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_discovery_runs_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_discovery_runs_connection",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    scan_key: Mapped[str] = mapped_column(String(160), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="completed")
    created_at: Mapped[datetime] = created_col()


class Candidate(Base):
    __tablename__ = "candidates"
    __table_args__ = (
        CheckConstraint(
            "mapping_state IN ('unmatched', 'proposed', 'confirmed', 'rejected')",
            name="ck_candidates_state",
        ),
        CheckConstraint(
            "confidence IS NULL OR (confidence >= 0 AND confidence <= 1)",
            name="ck_candidates_confidence",
        ),
        UniqueConstraint("site_id", "id", name="uq_candidates_site_id"),
        UniqueConstraint(
            "discovery_run_id",
            "external_device_key",
            "tag_key",
            name="uq_candidates_scan_identity",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_candidates_site"),
        ForeignKeyConstraint(
            ["site_id", "discovery_run_id"],
            ["discovery_runs.site_id", "discovery_runs.id"],
            name="fk_candidates_run",
        ),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_candidates_connection",
        ),
        ForeignKeyConstraint(
            ["site_id", "proposed_asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_candidates_asset",
        ),
        ForeignKeyConstraint(
            ["site_id", "proposed_signal_id"],
            ["signals.site_id", "signals.id"],
            name="fk_candidates_signal",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    discovery_run_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    external_device_key: Mapped[str] = mapped_column(String(160), nullable=False)
    tag_key: Mapped[str] = mapped_column(String(160), nullable=False)
    proposed_asset_id: Mapped[str | None] = uuid_ok()
    proposed_signal_id: Mapped[str | None] = uuid_ok()
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(5, 4))
    mapping_state: Mapped[str] = mapped_column(String(32), nullable=False, default="unmatched")
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    detail_json: Mapped[dict | None] = mapped_column(json_type())
    created_at: Mapped[datetime] = created_col()


class AssetProfile(Base):
    __tablename__ = "asset_profiles"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_asset_profiles_site_id"),
        UniqueConstraint("site_id", "asset_id", name="uq_asset_profiles_asset"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_asset_profiles_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_asset_profiles_line",
        ),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_asset_profiles_asset",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    body_json: Mapped[dict | None] = mapped_column(json_type())
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created_col()


class SignalBinding(Base):
    __tablename__ = "signal_bindings"
    __table_args__ = (
        CheckConstraint("status IN ('draft', 'active', 'retired')", name="ck_signal_bindings_status"),
        UniqueConstraint("site_id", "id", name="uq_signal_bindings_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_signal_bindings_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_signal_bindings_connection",
        ),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_signal_bindings_asset",
        ),
        ForeignKeyConstraint(
            ["site_id", "signal_id"],
            ["signals.site_id", "signals.id"],
            name="fk_signal_bindings_signal",
        ),
        ForeignKeyConstraint(
            ["site_id", "candidate_id"],
            ["candidates.site_id", "candidates.id"],
            name="fk_signal_bindings_candidate",
        ),
        Index(
            "uq_signal_bindings_active_identity",
            "site_id",
            "connection_id",
            "external_device_key",
            "tag_key",
            unique=True,
            sqlite_where=text("status = 'active'"),
            postgresql_where=text("status = 'active'"),
        ),
        Index(
            "uq_signal_bindings_active_signal",
            "site_id",
            "signal_id",
            unique=True,
            sqlite_where=text("status = 'active'"),
            postgresql_where=text("status = 'active'"),
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    candidate_id: Mapped[str | None] = uuid_ok()
    external_device_key: Mapped[str] = mapped_column(String(160), nullable=False)
    tag_key: Mapped[str] = mapped_column(String(160), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = created_col()


class OpsApproval(Base):
    """Pending approval tied to a binding revision. A remap invalidates it."""

    __tablename__ = "ops_approvals"
    __table_args__ = (
        CheckConstraint(
            "status IN ('pending', 'invalidated')",
            name="ck_ops_approvals_status",
        ),
        UniqueConstraint("site_id", "id", name="uq_ops_approvals_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_approvals_site"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    binding_id: Mapped[str | None] = uuid_ok()
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    reason: Mapped[str | None] = mapped_column(Text)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = created_col()


class TopologyEdge(Base):
    __tablename__ = "topology_edges"
    __table_args__ = (
        CheckConstraint(
            "relation IN ('feeds', 'drives', 'contains', 'monitors')",
            name="ck_topology_edges_relation",
        ),
        CheckConstraint("revision >= 1", name="ck_topology_edges_revision"),
        CheckConstraint("from_asset_id <> to_asset_id", name="ck_topology_edges_loop"),
        UniqueConstraint("site_id", "id", name="uq_topology_edges_site_id"),
        UniqueConstraint(
            "site_id",
            "from_asset_id",
            "to_asset_id",
            "relation",
            "revision",
            name="uq_topology_edges_revision",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_topology_edges_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_topology_edges_line",
        ),
        ForeignKeyConstraint(
            ["site_id", "from_asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_topology_edges_from",
        ),
        ForeignKeyConstraint(
            ["site_id", "to_asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_topology_edges_to",
        ),
        Index("topology_edges_line_idx", "site_id", "line_id", "relation"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    from_asset_id: Mapped[str] = uuid_nn()
    to_asset_id: Mapped[str] = uuid_nn()
    relation: Mapped[str] = mapped_column(String(32), nullable=False)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = created_col()


class TopologyHead(Base):
    """Line structural revision. Telemetry samples are not stored here."""

    __tablename__ = "topology_heads"
    __table_args__ = (
        CheckConstraint("revision >= 0", name="ck_topology_heads_revision"),
        UniqueConstraint("site_id", "line_id", name="uq_topology_heads_line"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_topology_heads_line",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class TopologyPlacement(Base):
    """Manual node positions for one structural revision."""

    __tablename__ = "topology_placements"
    __table_args__ = (
        CheckConstraint("revision >= 1", name="ck_topology_placements_revision"),
        UniqueConstraint(
            "site_id",
            "line_id",
            "revision",
            "asset_id",
            name="uq_topology_placements_node",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_topology_placements_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_topology_placements_line",
        ),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_topology_placements_asset",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    asset_id: Mapped[str] = uuid_nn()
    x: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    y: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    created_at: Mapped[datetime] = created_col()


class OpsJob(Base):
    __tablename__ = "ops_jobs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'leased', 'succeeded', 'failed', 'cancelled')",
            name="ck_ops_jobs_status",
        ),
        CheckConstraint("attempts >= 0", name="ck_ops_jobs_attempts"),
        UniqueConstraint("site_id", "id", name="uq_ops_jobs_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_jobs_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_ops_jobs_line",
        ),
        Index(
            "uq_ops_jobs_active_dedup",
            "site_id",
            "dedup_key",
            unique=True,
            sqlite_where=text("status IN ('queued', 'leased')"),
            postgresql_where=text("status IN ('queued', 'leased')"),
        ),
        Index("ops_jobs_status_idx", "site_id", "status", "not_before"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str | None] = uuid_ok()
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="queued")
    dedup_key: Mapped[str] = mapped_column(String(200), nullable=False)
    payload: Mapped[dict] = mapped_column(json_type(), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    not_before: Mapped[datetime] = created_col()
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    leased_by: Mapped[str | None] = mapped_column(String(160))
    last_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_col()


class AnalysisRun(Base):
    """One fleet analysis. Children are separate rows so one asset can fail alone."""

    __tablename__ = "analysis_runs"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'completed', 'partial', 'cancelled')",
            name="ck_analysis_runs_status",
        ),
        UniqueConstraint("site_id", "id", name="uq_analysis_runs_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_analysis_runs_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_analysis_runs_line",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str | None] = uuid_ok()
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="queued")
    requested_by: Mapped[str] = mapped_column(String(64), nullable=False)
    planner_version: Mapped[str] = mapped_column(String(32), nullable=False)
    cancel_requested: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cost_units: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    checkpoint_json: Mapped[dict | None] = mapped_column(json_type())
    created_at: Mapped[datetime] = created_col()
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AnalysisChild(Base):
    """Result key: asset, profile revision, evidence cutoff, planner version."""

    __tablename__ = "analysis_children"
    __table_args__ = (
        CheckConstraint(
            "status IN ('queued', 'running', 'waiting_baseline', 'draft', 'needs_clarification', 'blocked', 'failed', 'cancelled', 'reused')",
            name="ck_analysis_children_status",
        ),
        UniqueConstraint("site_id", "id", name="uq_analysis_children_site_id"),
        UniqueConstraint(
            "site_id",
            "asset_id",
            "profile_revision",
            "evidence_cutoff",
            "planner_version",
            name="uq_analysis_children_key",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_analysis_children_site"),
        ForeignKeyConstraint(
            ["site_id", "origin_run_id"],
            ["analysis_runs.site_id", "analysis_runs.id"],
            name="fk_analysis_children_run",
        ),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_analysis_children_asset",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    origin_run_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    profile_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    evidence_cutoff: Mapped[str] = mapped_column(String(64), nullable=False)
    planner_version: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="queued")
    reason: Mapped[str | None] = mapped_column(Text)
    pipeline_id: Mapped[str | None] = uuid_ok()
    revision: Mapped[int | None] = mapped_column(Integer)
    checkpoint_json: Mapped[dict | None] = mapped_column(json_type())
    created_at: Mapped[datetime] = created_col()
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AnalysisLink(Base):
    __tablename__ = "analysis_links"
    __table_args__ = (
        UniqueConstraint("run_id", "child_id", name="uq_analysis_links_pair"),
        ForeignKeyConstraint(
            ["site_id", "run_id"],
            ["analysis_runs.site_id", "analysis_runs.id"],
            name="fk_analysis_links_run",
        ),
        ForeignKeyConstraint(
            ["site_id", "child_id"],
            ["analysis_children.site_id", "analysis_children.id"],
            name="fk_analysis_links_child",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    run_id: Mapped[str] = uuid_nn()
    child_id: Mapped[str] = uuid_nn()
    reused: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = created_col()


class Pipeline(Base):
    """One proposal stream per asset. Activation is not stored in this phase."""

    __tablename__ = "pipelines"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_pipelines_site_id"),
        UniqueConstraint("site_id", "asset_id", name="uq_pipelines_asset"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_pipelines_site"),
        ForeignKeyConstraint(
            ["site_id", "line_id"],
            ["lines.site_id", "lines.id"],
            name="fk_pipelines_line",
        ),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_pipelines_asset",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    activated_revision: Mapped[int | None] = mapped_column(Integer)
    head_revision: Mapped[int | None] = mapped_column(Integer)
    activation_cas: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    created_at: Mapped[datetime] = created_col()


class PipelineRevision(Base):
    __tablename__ = "pipeline_revisions"
    __table_args__ = (
        CheckConstraint("revision >= 1", name="ck_pipeline_revisions_revision"),
        CheckConstraint(
            "status IN ('draft', 'needs_clarification', 'blocked', 'rejected')",
            name="ck_pipeline_revisions_status",
        ),
        UniqueConstraint("site_id", "id", name="uq_pipeline_revisions_site_id"),
        UniqueConstraint("site_id", "pipeline_id", "revision", name="uq_pipeline_revisions_number"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_pipeline_revisions_site"),
        ForeignKeyConstraint(
            ["site_id", "pipeline_id"],
            ["pipelines.site_id", "pipelines.id"],
            name="fk_pipeline_revisions_pipeline",
        ),
        ForeignKeyConstraint(
            ["site_id", "asset_id"],
            ["assets.site_id", "assets.id"],
            name="fk_pipeline_revisions_asset",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    pipeline_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    profile_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    evidence_cutoff: Mapped[str] = mapped_column(String(64), nullable=False)
    planner_version: Mapped[str] = mapped_column(String(32), nullable=False)
    author: Mapped[str] = mapped_column(String(64), nullable=False)
    content_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    body_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    created_at: Mapped[datetime] = created_col()


class OpsLimitReview(Base):
    __tablename__ = "ops_limit_reviews"
    __table_args__ = (
        CheckConstraint("revision >= 1", name="ck_ops_limit_reviews_revision"),
        CheckConstraint("duration_s > 0", name="ck_ops_limit_reviews_duration"),
        CheckConstraint("status IN ('pending', 'approved', 'rejected')", name="ck_ops_limit_reviews_status"),
        UniqueConstraint("site_id", "id", name="uq_ops_limit_reviews_site_id"),
        UniqueConstraint("site_id", "signal_id", "revision", name="uq_ops_limit_reviews_signal"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_limit_reviews_site"),
        ForeignKeyConstraint(["site_id", "signal_id"], ["signals.site_id", "signals.id"], name="fk_ops_limit_reviews_signal"),
        ForeignKeyConstraint(["site_id", "proposer_id"], ["memberships.site_id", "memberships.user_id"], name="fk_ops_limit_reviews_proposer"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    value: Mapped[Decimal] = mapped_column(Numeric(12, 4), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    citation: Mapped[str] = mapped_column(Text, nullable=False)
    duration_s: Mapped[int] = mapped_column(Integer, nullable=False)
    proposer_id: Mapped[str] = uuid_nn()
    reviewer_id: Mapped[str | None] = uuid_ok()
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    demo_reference: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    limit_id: Mapped[str | None] = uuid_ok()
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_col()


class OpsReplay(Base):
    __tablename__ = "ops_replays"
    __table_args__ = (
        CheckConstraint("source IN ('historical', 'fixture')", name="ck_ops_replays_source"),
        UniqueConstraint("site_id", "id", name="uq_ops_replays_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_replays_site"),
        ForeignKeyConstraint(["site_id", "pipeline_id"], ["pipelines.site_id", "pipelines.id"], name="fk_ops_replays_pipeline"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    pipeline_id: Mapped[str] = uuid_nn()
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    content_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    plan_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    compiler_version: Mapped[str] = mapped_column(String(32), nullable=False)
    mapping_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    limit_id: Mapped[str] = uuid_nn()
    limit_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    source: Mapped[str] = mapped_column(String(32), nullable=False)
    result_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    created_by: Mapped[str] = uuid_nn()
    created_at: Mapped[datetime] = created_col()


class OpsReviewDecision(Base):
    __tablename__ = "ops_review_decisions"
    __table_args__ = (
        CheckConstraint("decision IN ('submit', 'approve', 'reject')", name="ck_ops_review_decisions_decision"),
        UniqueConstraint("site_id", "id", name="uq_ops_review_decisions_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_review_decisions_site"),
        ForeignKeyConstraint(["site_id", "pipeline_id"], ["pipelines.site_id", "pipelines.id"], name="fk_ops_review_decisions_pipeline"),
        ForeignKeyConstraint(["site_id", "actor_id"], ["memberships.site_id", "memberships.user_id"], name="fk_ops_review_decisions_actor"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    pipeline_id: Mapped[str] = uuid_nn()
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    content_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    plan_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    replay_id: Mapped[str] = uuid_nn()
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    actor_id: Mapped[str] = uuid_nn()
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    compiler_version: Mapped[str] = mapped_column(String(32), nullable=False)
    mapping_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    limit_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = created_col()


class OpsDeployment(Base):
    __tablename__ = "ops_deployments"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'disabled', 'superseded')", name="ck_ops_deployments_status"),
        UniqueConstraint("site_id", "id", name="uq_ops_deployments_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_deployments_site"),
        ForeignKeyConstraint(["site_id", "pipeline_id"], ["pipelines.site_id", "pipelines.id"], name="fk_ops_deployments_pipeline"),
        ForeignKeyConstraint(["site_id", "version_id"], ["versions.site_id", "versions.id"], name="fk_ops_deployments_version"),
        Index(
            "uq_ops_deployments_one_active_signal",
            "site_id",
            "signal_id",
            unique=True,
            sqlite_where=text("status = 'active'"),
            postgresql_where=text("status = 'active'"),
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    pipeline_id: Mapped[str] = uuid_nn()
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    content_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    signal_id: Mapped[str] = uuid_nn()
    agent_id: Mapped[str] = uuid_nn()
    version_id: Mapped[str] = uuid_nn()
    limit_id: Mapped[str] = uuid_nn()
    rule_state_id: Mapped[str] = uuid_nn()
    binding_id: Mapped[str] = uuid_nn()
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    watermark_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    actor_id: Mapped[str] = uuid_nn()
    prior_deployment_id: Mapped[str | None] = uuid_ok()
    summary_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    created_at: Mapped[datetime] = created_col()


class OpsEvalClaim(Base):
    """One worker owns evaluation of an active version until the lease expires."""

    __tablename__ = "ops_eval_claims"
    __table_args__ = (
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_eval_claims_site"),
    )

    version_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    site_id: Mapped[str] = uuid_nn()
    worker_id: Mapped[str] = mapped_column(String(160), nullable=False)
    lease_until: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class OpsWorkerHeartbeat(Base):
    __tablename__ = "ops_worker_heartbeats"
    __table_args__ = (
        CheckConstraint("kind IN ('excursion', 'ops')", name="ck_ops_worker_heartbeats_kind"),
    )

    worker_id: Mapped[str] = mapped_column(String(160), primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), primary_key=True)
    beat_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class OpsIngestCounter(Base):
    __tablename__ = "ops_ingest_counters"
    __table_args__ = (
        CheckConstraint(
            "processed >= 0 AND duplicate >= 0 AND quarantined >= 0 AND rejected >= 0",
            name="ck_ops_ingest_counters_nonneg",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_ingest_counters_site"),
    )

    connection_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    site_id: Mapped[str] = uuid_nn()
    processed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    duplicate: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    quarantined: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    rejected: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class GatewayIdentity(Base):
    """One connection's gateway credential. The secret hash is not a persona."""

    __tablename__ = "ops_gateway_identities"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_ops_gateway_identities_site_id"),
        UniqueConstraint("key_id", name="uq_ops_gateway_identities_key"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_gateway_identities_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_ops_gateway_identities_connection",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    key_id: Mapped[str] = mapped_column(String(80), nullable=False)
    secret_hash: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rotated_from_id: Mapped[str | None] = uuid_ok()
    created_at: Mapped[datetime] = created_col()


class GatewayReport(Base):
    """Latest recovery counts posted by the gateway process."""

    __tablename__ = "ops_gateway_reports"
    __table_args__ = (
        CheckConstraint(
            "state IN ('unknown', 'up', 'reconnecting', 'offline')",
            name="ck_ops_gateway_reports_state",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_gateway_reports_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_ops_gateway_reports_connection",
        ),
    )

    connection_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    site_id: Mapped[str] = uuid_nn()
    live_count: Mapped[int | None] = mapped_column(Integer)
    delayed_count: Mapped[int | None] = mapped_column(Integer)
    gap_count: Mapped[int | None] = mapped_column(Integer)
    overflow_count: Mapped[int | None] = mapped_column(Integer)
    dead_letter_count: Mapped[int | None] = mapped_column(Integer)
    state: Mapped[str] = mapped_column(String(32), nullable=False, default="unknown")
    preview_json: Mapped[list | None] = mapped_column(json_type())
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    fixture: Mapped[int] = mapped_column(Integer, nullable=False, default=1)


class SampleExtension(Base):
    """Source identity and fields that ``samples`` does not store.

    ``samples`` keeps the normalized value, unit of the signal, quality and
    observation time. This row keeps the producer event id, receipt time,
    original unit and operating mode.
    """

    __tablename__ = "sample_extensions"
    __table_args__ = (
        CheckConstraint(
            "quality IN ('good', 'bad', 'uncertain')",
            name="ck_sample_extensions_quality",
        ),
        CheckConstraint(
            "mode IN ('production', 'idle', 'maintenance', 'unknown')",
            name="ck_sample_extensions_mode",
        ),
        UniqueConstraint("site_id", "id", name="uq_sample_extensions_site_id"),
        UniqueConstraint("site_id", "sample_id", name="uq_sample_extensions_sample"),
        UniqueConstraint("site_id", "namespaced_event_id", name="uq_sample_extensions_event"),
        UniqueConstraint(
            "site_id",
            "signal_id",
            "observed_at",
            name="uq_sample_extensions_instant",
        ),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_sample_extensions_site"),
        ForeignKeyConstraint(
            ["site_id", "sample_id"],
            ["samples.site_id", "samples.id"],
            name="fk_sample_extensions_sample",
        ),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_sample_extensions_connection",
        ),
        ForeignKeyConstraint(
            ["site_id", "signal_id"],
            ["signals.site_id", "signals.id"],
            name="fk_sample_extensions_signal",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    sample_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    source_event_id: Mapped[str] = mapped_column(String(160), nullable=False)
    namespaced_event_id: Mapped[str] = mapped_column(String(220), nullable=False)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    original_unit: Mapped[str] = mapped_column(String(32), nullable=False)
    original_value: Mapped[Decimal] = mapped_column(Numeric(14, 6), nullable=False)
    mode: Mapped[str] = mapped_column(String(32), nullable=False)
    quality: Mapped[str] = mapped_column(String(16), nullable=False)
    payload_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    origin: Mapped[str] = mapped_column(String(16), nullable=False, default="live", server_default=text("'live'"))
    created_at: Mapped[datetime] = created_col()


class OpsAdvisoryDeployment(Base):
    """Active advisory revision. The excursion worker does not read this table."""

    __tablename__ = "ops_advisory_deployments"
    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'disabled', 'superseded', 'invalidated')",
            name="ck_ops_advisory_deployments_status",
        ),
        CheckConstraint("mode IN ('production', 'idle')", name="ck_ops_advisory_deployments_mode"),
        UniqueConstraint("site_id", "id", name="uq_ops_advisory_deployments_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_advisory_deployments_site"),
        ForeignKeyConstraint(
            ["site_id", "pipeline_id"],
            ["pipelines.site_id", "pipelines.id"],
            name="fk_ops_advisory_deployments_pipeline",
        ),
        Index(
            "uq_ops_advisory_one_active",
            "site_id",
            "signal_id",
            "mode",
            unique=True,
            sqlite_where=text("status = 'active'"),
            postgresql_where=text("status = 'active'"),
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    pipeline_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    cycle_signal_id: Mapped[str | None] = uuid_ok()
    binding_id: Mapped[str] = uuid_nn()
    limit_id: Mapped[str | None] = uuid_ok()
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    content_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    mapping_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    profile_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    mode: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    want_cycle: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    blocks_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    anomaly_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    actor_id: Mapped[str] = uuid_nn()
    created_at: Mapped[datetime] = created_col()


class OpsPrediction(Base):
    """One advisory result for a target, version, and input watermark."""

    __tablename__ = "ops_predictions"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('robust_deviation', 'linear_trend', 'cycle_aggregation')",
            name="ck_ops_predictions_kind",
        ),
        CheckConstraint("source IN ('live', 'replay')", name="ck_ops_predictions_source"),
        CheckConstraint(
            "validity IN ('valid', 'abstain', 'stale', 'invalidated')",
            name="ck_ops_predictions_validity",
        ),
        UniqueConstraint("site_id", "id", name="uq_ops_predictions_site_id"),
        UniqueConstraint("site_id", "dedup_key", name="uq_ops_predictions_dedup"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_predictions_site"),
        Index("ops_predictions_asset_idx", "site_id", "asset_id", "as_of"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str] = uuid_nn()
    deployment_id: Mapped[str | None] = uuid_ok()
    pipeline_id: Mapped[str | None] = uuid_ok()
    revision: Mapped[int | None] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    as_of: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    validity: Mapped[str] = mapped_column(String(16), nullable=False)
    mode: Mapped[str] = mapped_column(String(32), nullable=False)
    connection_id: Mapped[str | None] = uuid_ok()
    binding_id: Mapped[str | None] = uuid_ok()
    mapping_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    profile_revision: Mapped[int] = mapped_column(Integer, nullable=False)
    model_revision: Mapped[str] = mapped_column(String(64), nullable=False)
    config_version: Mapped[str] = mapped_column(String(64), nullable=False)
    watermark: Mapped[str] = mapped_column(String(200), nullable=False)
    dedup_key: Mapped[str] = mapped_column(String(240), nullable=False)
    baseline_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    baseline_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    slope: Mapped[Decimal | None] = mapped_column(Numeric(18, 8))
    fit_r2: Mapped[Decimal | None] = mapped_column(Numeric(10, 6))
    estimate_seconds: Mapped[Decimal | None] = mapped_column(Numeric(18, 6))
    estimate_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    limit_value: Mapped[Decimal | None] = mapped_column(Numeric(14, 6))
    unit: Mapped[str] = mapped_column(String(32), nullable=False)
    quality_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    evidence_json: Mapped[dict] = mapped_column(json_type(), nullable=False)
    reason_code: Mapped[str] = mapped_column(String(64), nullable=False)
    reason_text: Mapped[str] = mapped_column(Text, nullable=False)
    opens_ticket: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = created_col()


class OpsAdvisoryFeedback(Base):
    """Reviewer note on one advisory. It does not edit lessons or retrain a model."""

    __tablename__ = "ops_advisory_feedback"
    __table_args__ = (
        CheckConstraint(
            "rating IN ('useful', 'incorrect', 'unclear')",
            name="ck_ops_advisory_feedback_rating",
        ),
        UniqueConstraint("site_id", "id", name="uq_ops_advisory_feedback_site_id"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_advisory_feedback_site"),
        ForeignKeyConstraint(
            ["site_id", "prediction_id"],
            ["ops_predictions.site_id", "ops_predictions.id"],
            name="fk_ops_advisory_feedback_prediction",
        ),
        Index("ops_advisory_feedback_prediction_idx", "site_id", "prediction_id", "created_at"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    prediction_id: Mapped[str] = uuid_nn()
    asset_id: Mapped[str] = uuid_nn()
    actor_id: Mapped[str] = uuid_nn()
    rating: Mapped[str] = mapped_column(String(16), nullable=False)
    finding_ref: Mapped[str | None] = mapped_column(String(200))
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = created_col()


class TelemetryQuarantine(Base):
    """Late or equal-time events that must not move the sample cursor."""

    __tablename__ = "telemetry_quarantine"
    __table_args__ = (
        CheckConstraint(
            "reason IN ('late', 'equal_time')",
            name="ck_telemetry_quarantine_reason",
        ),
        UniqueConstraint("site_id", "id", name="uq_telemetry_quarantine_site_id"),
        UniqueConstraint("site_id", "namespaced_event_id", name="uq_telemetry_quarantine_event"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_telemetry_quarantine_site"),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_telemetry_quarantine_connection",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    connection_id: Mapped[str] = uuid_nn()
    signal_id: Mapped[str | None] = uuid_ok()
    source_event_id: Mapped[str] = mapped_column(String(160), nullable=False)
    namespaced_event_id: Mapped[str] = mapped_column(String(220), nullable=False)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reason: Mapped[str] = mapped_column(String(32), nullable=False)
    payload_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    detail: Mapped[dict] = mapped_column(json_type(), nullable=False)
    created_at: Mapped[datetime] = created_col()


class IngestCursor(Base):
    """Newest accepted observation time for one signal.

    Acceptance of a new feed is serialized on this row. The excursion worker
    still uses ``rule_state.last_event_at``. Late events stay in quarantine
    so that cursor cannot skip them by comparing timestamps alone.
    """

    __tablename__ = "ingest_cursors"
    __table_args__ = (
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ingest_cursors_site"),
        ForeignKeyConstraint(
            ["site_id", "signal_id"],
            ["signals.site_id", "signals.id"],
            name="fk_ingest_cursors_signal",
        ),
        ForeignKeyConstraint(
            ["site_id", "connection_id"],
            ["connections.site_id", "connections.id"],
            name="fk_ingest_cursors_connection",
        ),
    )

    site_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    signal_id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True)
    connection_id: Mapped[str] = uuid_nn()
    last_observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_sample_id: Mapped[str] = uuid_nn()
    updated_at: Mapped[datetime] = created_col()


class StudioImport(Base):
    """One accepted fictional Studio export revision. Live traffic is not stored here."""

    __tablename__ = "ops_studio_imports"
    __table_args__ = (
        CheckConstraint("fixture = 1", name="ck_ops_studio_imports_fixture"),
        CheckConstraint("live_connected = 0", name="ck_ops_studio_imports_live"),
        UniqueConstraint("site_id", "id", name="uq_ops_studio_imports_site_id"),
        UniqueConstraint("site_id", "external_revision", name="uq_ops_studio_imports_revision"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_studio_imports_site"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    line_id: Mapped[str] = uuid_nn()
    external_revision: Mapped[str] = mapped_column(String(80), nullable=False)
    contract_version: Mapped[str] = mapped_column(String(16), nullable=False)
    importer_id: Mapped[str] = uuid_nn()
    issues_json: Mapped[str] = mapped_column(Text, nullable=False)
    payload_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    fixture: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    live_connected: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = created_col()


class StudioProposal(Base):
    """Inactive proposal produced from a fixture. It is not a deployment."""

    __tablename__ = "ops_studio_proposals"
    __table_args__ = (
        CheckConstraint("status = 'inactive'", name="ck_ops_studio_proposals_status"),
        CheckConstraint("runtime_authorized = 0", name="ck_ops_studio_proposals_runtime"),
        CheckConstraint("replay_passed = 0", name="ck_ops_studio_proposals_replay"),
        CheckConstraint("local_review = 'pending'", name="ck_ops_studio_proposals_review"),
        UniqueConstraint("site_id", "id", name="uq_ops_studio_proposals_site_id"),
        UniqueConstraint("site_id", "import_id", name="uq_ops_studio_proposals_import"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_studio_proposals_site"),
        ForeignKeyConstraint(
            ["site_id", "import_id"],
            ["ops_studio_imports.site_id", "ops_studio_imports.id"],
            name="fk_ops_studio_proposals_import",
        ),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    import_id: Mapped[str] = uuid_nn()
    pipeline_id: Mapped[str | None] = uuid_ok()
    pipeline_revision: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="inactive")
    runtime_authorized: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    replay_passed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    local_review: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    created_at: Mapped[datetime] = created_col()


class StudioIncidentRef(Base):
    """Read-only link from a fictional Studio incident key to an existing v1 incident."""

    __tablename__ = "ops_studio_incident_refs"
    __table_args__ = (
        UniqueConstraint("site_id", "id", name="uq_ops_studio_incident_refs_site_id"),
        UniqueConstraint("site_id", "studio_incident_key", name="uq_ops_studio_incident_refs_key"),
        ForeignKeyConstraint(["site_id"], ["sites.id"], name="fk_ops_studio_incident_refs_site"),
    )

    id: Mapped[str] = uuid_pk()
    site_id: Mapped[str] = uuid_nn()
    studio_incident_key: Mapped[str] = mapped_column(String(80), nullable=False)
    incident_id: Mapped[str | None] = uuid_ok()
    import_id: Mapped[str] = uuid_nn()
    created_at: Mapped[datetime] = created_col()
