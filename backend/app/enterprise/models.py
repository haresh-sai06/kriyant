"""SQLAlchemy ORM models for the Kriyant Enterprise Platform.

Designed for dual compatibility with SQLite (local dev/tests) and
PostgreSQL 16 + TimescaleDB + pgvector + RLS (production).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid4().hex[:12]}"


class Organisation(Base):
    __tablename__ = "organisations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    industry: Mapped[str] = mapped_column(String(80), default="automotive", nullable=False)
    region: Mapped[str] = mapped_column(String(80), default="IN", nullable=False)
    default_language: Mapped[str] = mapped_column(String(16), default="en-IN", nullable=False)
    operating_mode: Mapped[str] = mapped_column(String(32), default="enterprise", nullable=False)
    settings_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class WorkspaceMember(Base):
    __tablename__ = "enterprise_workspace_members"
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), primary_key=True)
    email: Mapped[str] = mapped_column(ForeignKey("accounts.email", ondelete="CASCADE"), primary_key=True)
    role: Mapped[str] = mapped_column(String(64), nullable=False)


class Department(Base):
    __tablename__ = "departments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    site_id: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    head_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Workstation(Base):
    __tablename__ = "workstations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    site_id: Mapped[str] = mapped_column(String(64), nullable=False)
    department_id: Mapped[str | None] = mapped_column(ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    line_id: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    workstation_type: Mapped[str] = mapped_column(String(64), default="assembly", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Warehouse(Base):
    __tablename__ = "warehouses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    site_id: Mapped[str] = mapped_column(String(64), nullable=False)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    warehouse_type: Mapped[str] = mapped_column(String(64), default="spares", nullable=False)
    sap_plant_code: Mapped[str] = mapped_column(String(32), default="1000", nullable=False)
    sap_sloc: Mapped[str] = mapped_column(String(32), default="0001", nullable=False)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class OrgRole(Base):
    __tablename__ = "org_roles"
    __table_args__ = (UniqueConstraint("org_id", "role_key", name="uq_org_roles_org_key"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    role_key: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    permissions_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_by: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ApprovalPolicy(Base):
    __tablename__ = "approval_policies"
    __table_args__ = (UniqueConstraint("org_id", "policy_key", name="uq_approval_policies_org_key"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    policy_key: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(64), nullable=False)
    required_roles_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    min_approvers: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    prevent_self_approval: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    require_simulation: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    auto_escalate_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_by: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class KGNode(Base):
    __tablename__ = "kg_nodes"
    __table_args__ = (Index("ix_kg_nodes_org_type", "org_id", "node_type"),)

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    node_type: Mapped[str] = mapped_column(String(48), nullable=False)  # org, site, department, line, workstation, warehouse, asset, part, experience, order, shift, workflow
    label: Mapped[str] = mapped_column(String(200), nullable=False)
    parent_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    site_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    line_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    archetype: Mapped[str | None] = mapped_column(String(48), nullable=True)  # press, cnc, robot, conveyor, reactor, furnace, turbine, rack, loom
    status: Mapped[str] = mapped_column(String(32), default="nominal", nullable=False)
    health_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    rul_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    pos_x: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    pos_y: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    pos_z: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    geometry_spec: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    properties_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class KGEdge(Base):
    __tablename__ = "kg_edges"
    __table_args__ = (
        UniqueConstraint("org_id", "source_id", "target_id", "relation", name="uq_kg_edges_unique"),
        Index("ix_kg_edges_org_src", "org_id", "source_id"),
        Index("ix_kg_edges_org_tgt", "org_id", "target_id"),
    )

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    source_id: Mapped[str] = mapped_column(ForeignKey("kg_nodes.id", ondelete="CASCADE"), nullable=False)
    target_id: Mapped[str] = mapped_column(ForeignKey("kg_nodes.id", ondelete="CASCADE"), nullable=False)
    relation: Mapped[str] = mapped_column(String(64), nullable=False)  # feeds, contains, requires_part, documented_by, produces, assigned_to, monitors
    weight: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    properties_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EdgeGateway(Base):
    __tablename__ = "edge_gateways"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    site_id: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    endpoint_url: Mapped[str] = mapped_column(String(255), default="http://127.0.0.1:8040", nullable=False)
    zone: Mapped[str] = mapped_column(String(80), default="OT-LAN-A", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="online", nullable=False)
    software_version: Mapped[str] = mapped_column(String(40), default="2.4.0", nullable=False)
    buffer_depth: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    buffer_capacity: Mapped[int] = mapped_column(Integer, default=50000, nullable=False)
    outage_simulated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class UniversalConnector(Base):
    __tablename__ = "universal_connectors"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    gateway_id: Mapped[str | None] = mapped_column(ForeignKey("edge_gateways.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    protocol: Mapped[str] = mapped_column(String(40), nullable=False)
    endpoint: Mapped[str] = mapped_column(String(255), nullable=False)
    mode: Mapped[str] = mapped_column(String(24), default="simulated", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="unverified", nullable=False)
    read_only: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    polling_ms: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    asset_bindings_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    signal_map_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EnterpriseIngestBatch(Base):
    __tablename__ = "enterprise_ingest_batches"

    batch_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    gateway_id: Mapped[str] = mapped_column(String(64), nullable=False)
    reading_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EnterpriseTelemetry(Base):
    __tablename__ = "enterprise_telemetry"
    __table_args__ = (Index("ix_ent_tel_org_asset_sig_ts", "org_id", "asset_id", "signal_name", "recorded_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    asset_id: Mapped[str] = mapped_column(String(96), nullable=False)
    signal_name: Mapped[str] = mapped_column(String(80), nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    quality: Mapped[str] = mapped_column(String(24), default="good", nullable=False)
    protocol: Mapped[str] = mapped_column(String(40), default="modbus_tcp", nullable=False)
    connector_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    gateway_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    batch_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PredictiveForecast(Base):
    __tablename__ = "predictive_forecasts"
    __table_args__ = (Index("ix_pred_org_asset", "org_id", "asset_id"),)

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    asset_id: Mapped[str] = mapped_column(String(96), nullable=False)
    signal_name: Mapped[str] = mapped_column(String(80), nullable=False)
    health_score: Mapped[float] = mapped_column(Float, nullable=False)
    rul_hours: Mapped[float] = mapped_column(Float, nullable=False)
    rul_low_hours: Mapped[float] = mapped_column(Float, nullable=False)
    rul_high_hours: Mapped[float] = mapped_column(Float, nullable=False)
    drift_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    ewma_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    z_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    cusum_pos: Mapped[float | None] = mapped_column(Float, nullable=True)
    trend_slope: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=0.75, nullable=False)
    estimator: Mapped[str] = mapped_column(String(40), default="linear_ewma", nullable=False)
    severity: Mapped[str] = mapped_column(String(24), default="nominal", nullable=False)
    excursion_state: Mapped[str] = mapped_column(String(32), default="normal", nullable=False)
    recommended_action: Mapped[str] = mapped_column(Text, default="", nullable=False)
    draft_sap_notification_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class SparePart(Base):
    __tablename__ = "spare_parts"
    __table_args__ = (UniqueConstraint("org_id", "sku", name="uq_spare_parts_org_sku"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    sku: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    category: Mapped[str] = mapped_column(String(80), default="mechanical", nullable=False)
    warehouse_id: Mapped[str | None] = mapped_column(ForeignKey("warehouses.id", ondelete="SET NULL"), nullable=True)
    quantity_on_hand: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reorder_point: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    lead_time_days: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    unit_cost_inr: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    sap_material_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    compatible_assets_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    last_sap_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ProductionOrder(Base):
    __tablename__ = "production_orders"
    __table_args__ = (UniqueConstraint("org_id", "order_no", name="uq_prod_orders_org_no"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    order_no: Mapped[str] = mapped_column(String(64), nullable=False)
    line_id: Mapped[str] = mapped_column(String(64), nullable=False)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    target_qty: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    completed_qty: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    downtime_cost_per_hour: Mapped[float] = mapped_column(Float, default=120000.0, nullable=False)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="in_progress", nullable=False)
    priority: Mapped[str] = mapped_column(String(24), default="high", nullable=False)
    asset_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ShiftSchedule(Base):
    __tablename__ = "shift_schedules"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    site_id: Mapped[str] = mapped_column(String(64), nullable=False)
    line_id: Mapped[str] = mapped_column(String(64), nullable=False)
    shift_name: Mapped[str] = mapped_column(String(48), nullable=False)
    start_time: Mapped[str] = mapped_column(String(16), nullable=False)
    end_time: Mapped[str] = mapped_column(String(16), nullable=False)
    lead_name: Mapped[str] = mapped_column(String(120), nullable=False)
    on_shift_technicians_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    qualifications_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    active_workflow_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    is_current: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EnterpriseWorkflow(Base):
    __tablename__ = "enterprise_workflows"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    asset_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    language_code: Mapped[str] = mapped_column(String(16), default="en-IN", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    current_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    active_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by: Mapped[str] = mapped_column(String(120), nullable=False)
    approved_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    graph_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    rule_spec_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    last_simulation_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class WorkflowVersion(Base):
    __tablename__ = "workflow_versions"
    __table_args__ = (UniqueConstraint("workflow_id", "version", name="uq_wf_versions_wf_ver"),)

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    workflow_id: Mapped[str] = mapped_column(ForeignKey("enterprise_workflows.id", ondelete="CASCADE"), index=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    graph_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    rule_spec_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    simulation_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_by: Mapped[str] = mapped_column(String(120), nullable=False)
    approved_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    change_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ExperienceDocument(Base):
    __tablename__ = "experience_documents"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    asset_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    doc_type: Mapped[str] = mapped_column(String(40), default="lesson", nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    language_code: Mapped[str] = mapped_column(String(16), default="en-IN", nullable=False)
    translations_json: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    extracted_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    tags_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    # Vector-ready abstraction: JSON float list in SQLite/default Postgres, backed by pgvector column on Postgres with extension
    embedding_json: Mapped[list[float] | None] = mapped_column(JSON, nullable=True)
    consent_granted: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending_review", nullable=False)
    author_name: Mapped[str] = mapped_column(String(120), nullable=False)
    reviewed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class SAPNotification(Base):
    __tablename__ = "sap_notifications"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    external_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    asset_id: Mapped[str] = mapped_column(String(96), nullable=False)
    notification_type: Mapped[str] = mapped_column(String(24), default="M2", nullable=False)
    priority: Mapped[str] = mapped_column(String(24), default="2", nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source: Mapped[str] = mapped_column(String(48), default="predictive_engine", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    sync_status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    payload_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    response_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class EnterpriseIncident(Base):
    __tablename__ = "enterprise_incidents"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    asset_id: Mapped[str] = mapped_column(String(96), nullable=False)
    title: Mapped[str] = mapped_column(String(240), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    severity: Mapped[str] = mapped_column(String(24), default="high", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False)
    signal_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    peak_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    assigned_to: Mapped[str] = mapped_column(String(120), default="Unassigned", nullable=False)
    shift_name: Mapped[str] = mapped_column(String(48), default="Shift A", nullable=False)
    sap_notification_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    evidence_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    blast_radius_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    acknowledged_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    resolved_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class EnterpriseHandover(Base):
    __tablename__ = "enterprise_handovers"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), index=True, nullable=False)
    site_id: Mapped[str] = mapped_column(String(64), default="chennai-auto", nullable=False)
    line_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    from_shift: Mapped[str] = mapped_column(String(48), nullable=False)
    to_shift: Mapped[str] = mapped_column(String(48), nullable=False)
    outgoing_lead: Mapped[str] = mapped_column(String(120), nullable=False)
    incoming_lead: Mapped[str] = mapped_column(String(120), nullable=False)
    language_code: Mapped[str] = mapped_column(String(16), default="en-IN", nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    audio_base64: Mapped[str | None] = mapped_column(Text, nullable=True)
    incident_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    citations_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class EnterpriseAuditLog(Base):
    __tablename__ = "enterprise_audit_log"
    __table_args__ = (Index("ix_ent_audit_org_created", "org_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    org_id: Mapped[str] = mapped_column(ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    actor: Mapped[str] = mapped_column(String(120), nullable=False)
    role: Mapped[str] = mapped_column(String(64), nullable=False)
    action: Mapped[str] = mapped_column(String(96), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(64), nullable=False)
    resource_id: Mapped[str] = mapped_column(String(96), nullable=False)
    outcome: Mapped[str] = mapped_column(String(32), default="allowed", nullable=False)
    details_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
