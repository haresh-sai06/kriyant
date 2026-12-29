"""Unified FastAPI router exposing all ``/v1/enterprise/*`` platform endpoints."""

from __future__ import annotations

import os
import hashlib
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.enterprise.walkthrough import listen, speak, voice_client
from app.assistant_plan import AssistantPlan, AssistantRequest, plan_workspace_action
from app.config import get_settings
from app.database import get_db
from app.document_ai import parse_pdf
from app.enterprise.live import Feed, Starter, install_starter
from app.enterprise.model_lookup import resolve_cnc_model
from app.dependencies import get_sarvam_client
from app.sarvam_client import SarvamClient
from app.enterprise.auth import (
    SAFETY_INVARIANTS,
    SAFETY_INVARIANT_DESCRIPTIONS,
    EnterpriseContext,
    assert_safety_invariants,
    check_approval_policy,
    get_enterprise_context,
    record_audit,
    require_permission,
)
from app.enterprise.knowledge_graph import (
    compute_blast_radius,
    create_edge,
    get_graph,
    serialize_edge,
    serialize_node,
    update_layout,
)
from app.enterprise.models import (
    ApprovalPolicy,
    Department,
    EdgeGateway,
    EnterpriseAuditLog,
    EnterpriseHandover,
    EnterpriseIncident,
    EnterpriseIngestBatch,
    EnterpriseTelemetry,
    EnterpriseWorkflow,
    ExperienceDocument,
    KGEdge,
    KGNode,
    OrgRole,
    Organisation,
    PredictiveForecast,
    ProductionOrder,
    SAPNotification,
    ShiftSchedule,
    SparePart,
    UniversalConnector,
    Warehouse,
    WorkflowVersion,
    WorkspaceMember,
    Workstation,
    new_id,
    utcnow,
)
from app.enterprise.predictive import evaluate_and_persist_forecast
from app.enterprise.sap_client import (
    check_sap_health,
    fetch_sap_material_stock,
    submit_sap_notification,
)
from app.enterprise.seed import seed_org_governance

router = APIRouter(prefix="/v1/enterprise", tags=["enterprise"])


def assistant_access(ctx: EnterpriseContext = Depends(get_enterprise_context)):
    if ctx.org_id and not ctx.has_permission("twins:read"):
        raise HTTPException(403, "Your role cannot use the assistant.")
    return ctx


# Speech also works during authenticated onboarding before a workspace exists.
router.add_api_route("/assistant/listen", listen, methods=["POST"], dependencies=[Depends(assistant_access)])
router.add_api_route("/assistant/speak", speak, methods=["POST"], dependencies=[Depends(assistant_access)])


@router.post("/assistant/plan", response_model=AssistantPlan)
def assistant_plan(
    body: AssistantRequest,
    ctx: EnterpriseContext = Depends(assistant_access),
    sarvam: SarvamClient = Depends(get_sarvam_client),
    db: Session = Depends(get_db),
) -> AssistantPlan:
    if ctx.auth_method == "public_demo" and body.language in {"en", "en-IN"}:
        words = set(body.message.casefold().strip("?! .").split())
        if words & {"list", "show", "available"} and words & {"machines", "assets", "fleet"}:
            names = db.scalars(select(KGNode.label).where(
                KGNode.org_id == ctx.org_id, KGNode.node_type == "asset",
            ).order_by(KGNode.label)).all()
            return AssistantPlan(action="reply", reply="Sample machines: " + ", ".join(names))
    if not sarvam.settings.has_live_sarvam_key:
        sarvam = voice_client()
    try:
        plan = plan_workspace_action(body, sarvam)
    except ValueError:
        raise HTTPException(502, "Sarvam could not prepare a workspace action. Separate commands with semicolons.") from None
    except httpx.HTTPError:
        raise HTTPException(502, "Sarvam is unavailable. Try the example commands or retry later.") from None
    if plan.action == "draft_lesson" and not ctx.has_permission("experience:write"):
        raise HTTPException(403, "Your workspace role cannot save lessons through the assistant.")
    return plan

AGENT_SERVICE_URL = lambda: os.environ.get("AGENT_SERVICE_URL", "http://127.0.0.1:8020").rstrip("/")
SIMULATOR_URL = lambda: os.environ.get("SIMULATOR_URL", "http://127.0.0.1:8030").rstrip("/")
GATEWAY_URL = lambda: os.environ.get("EDGE_GATEWAY_URL", "http://127.0.0.1:8040").rstrip("/")

SUPPORTED_PROTOCOLS = [
    "opc_ua", "s7", "mtconnect", "modbus_rtu", "modbus_tcp",
    "mqtt", "scada_opcua", "iot_gateway", "csv_sql_rest", "sap_api",
]


# =====================================================================
# Request Schemas
# =====================================================================

class OrgCreateIn(BaseModel):
    name: str
    slug: str | None = None
    industry: str = "automotive"
    region: str = "IN"
    default_language: str = "en-IN"
    languages: list[str] = Field(default_factory=list)
    deployment_mode: str | None = None
    settings: dict[str, Any] = Field(default_factory=dict)


class OrgOnboardIn(BaseModel):
    starter: str = Field(default="", pattern="^(food|assembly|it)?$")
    organisation: OrgCreateIn
    site_name: str = "Primary Plant"
    factory: dict[str, Any] = Field(default_factory=dict)
    departments: list[str] = Field(default_factory=list)
    lines: list[str] = Field(default_factory=list)
    workstations: list[Any] = Field(default_factory=list)
    warehouses: list[Any] = Field(default_factory=list)
    shifts: list[dict[str, Any]] = Field(default_factory=list)
    gateway: dict[str, Any] = Field(default_factory=dict)
    connectors: list[dict[str, Any]] = Field(default_factory=list)
    assets: list[dict[str, Any]] = Field(default_factory=list)
    documents: list[dict[str, Any]] = Field(default_factory=list)
    adaptation_approved: bool = False
    initial_workflow: dict[str, Any] | None = None
    roles: list[dict[str, Any]] = Field(default_factory=list)
    policies: list[dict[str, Any]] = Field(default_factory=list)


class RoleUpdateIn(BaseModel):
    roles: list[dict[str, Any]]


class PolicyUpdateIn(BaseModel):
    policies: list[dict[str, Any]]


class HierarchyNodeIn(BaseModel):
    node_type: str  # department, workstation, warehouse, line, asset
    label: str
    site_id: str = "default-site"
    parent_id: str | None = None
    line_id: str | None = None
    archetype: str | None = None
    properties: dict[str, Any] = Field(default_factory=dict)


class EdgeCreateIn(BaseModel):
    source_id: str
    target_id: str
    relation: str = "feeds"
    weight: float = 1.0
    properties: dict[str, Any] = Field(default_factory=dict)


class LayoutPatchIn(BaseModel):
    positions: list[dict[str, Any]]


class GatewayCreateIn(BaseModel):
    name: str
    site_id: str = "default-site"
    endpoint_url: str = "http://127.0.0.1:8040"
    zone: str = "OT-LAN-A"


class ConnectorCreateIn(BaseModel):
    name: str
    protocol: str
    endpoint: str
    gateway_id: str | None = None
    mode: str = "simulated"
    read_only: bool = True
    polling_ms: int = 1000
    asset_bindings: list[str] = Field(default_factory=list)
    signal_map: list[dict[str, Any]] = Field(default_factory=list)


class ReadingIn(BaseModel):
    asset_id: str
    signal_name: str
    value: float
    unit: str = ""
    timestamp: str | None = None
    quality: str = "good"
    protocol: str = "modbus_tcp"
    connector_id: str | None = None


class IngestBatchIn(BaseModel):
    gateway_id: str
    batch_id: str
    readings: list[ReadingIn] = Field(default_factory=list)


class SimulatorControlIn(BaseModel):
    action: str  # inject, clear, switch_industry, start, stop, status
    asset_id: str | None = None
    fault_type: str | None = None
    industry: str | None = None
    payload: dict[str, Any] = Field(default_factory=dict)


class ExperienceCreateIn(BaseModel):
    asset_id: str | None = None
    doc_type: str = "lesson"
    title: str
    content: str
    summary: str = ""
    language_code: str = "en-IN"
    tags: list[str] = Field(default_factory=list)
    consent_granted: bool = True


class ExperienceReviewIn(BaseModel):
    decision: str = "approved"  # approved, rejected, retired
    note: str = ""


class TranslateIn(BaseModel):
    target_language: str = Field("ta-IN", pattern=r"^[a-z]{2}-IN$")
    section: int | None = Field(None, ge=0)


def translation_sections(text: str) -> list[str]:
    sections = []
    start = 0
    while len(text) - start > 900:
        cut = max(text.rfind(sep, start + 450, start + 900) for sep in (" ", "\n"))
        end = cut + 1 if cut >= 0 else start + 900
        sections.append(text[start:end])
        start = end
    return sections + [text[start:]]


class ProcessCreateIn(BaseModel):
    record_type: str  # production_order, shift_schedule
    data: dict[str, Any]


class WorkflowCreateIn(BaseModel):
    name: str
    description: str = ""
    asset_id: str | None = None
    language_code: str = "en-IN"
    graph: dict[str, Any] = Field(default_factory=dict)
    rule_spec: dict[str, Any] = Field(default_factory=dict)


class WorkflowApproveIn(BaseModel):
    note: str = ""


class WorkflowRollbackIn(BaseModel):
    version: int


class IncidentCreateIn(BaseModel):
    asset_id: str
    title: str
    description: str = ""
    severity: str = "high"
    signal_name: str | None = None
    peak_value: float | None = None
    assigned_to: str = "Unassigned"
    shift_name: str = "Shift A"


class IncidentPatchIn(BaseModel):
    status: str | None = None
    assigned_to: str | None = None
    severity: str | None = None


class HandoverCreateIn(BaseModel):
    site_id: str | None = None
    line_id: str | None = None
    from_shift: str = Field(min_length=1, max_length=48)
    to_shift: str = Field(min_length=1, max_length=48)
    outgoing_lead: str = ""
    incoming_lead: str = ""
    language_code: str = "en-IN"
    summary: str
    audio_base64: str | None = None
    incident_ids: list[str] = Field(default_factory=list)
    citations: list[dict[str, Any]] = Field(default_factory=list)


class SparePartCreateIn(BaseModel):
    sku: str
    name: str
    category: str = "mechanical"
    quantity_on_hand: int = 0
    reorder_point: int = 2
    lead_time_days: int = 5
    unit_cost_inr: float = 0.0
    sap_material_no: str | None = None
    compatible_assets: list[str] = Field(default_factory=list)


class SAPCheckIn(BaseModel):
    material_nos: list[str] | None = None


class SAPNotificationIn(BaseModel):
    asset_id: str
    title: str
    description: str = ""
    notification_type: str = "M2"
    priority: str = "2"
    idempotency_key: str | None = None
    dispatch_to_sap: bool = True


class TwinSynthesizeIn(BaseModel):
    description: str = ""
    language: str = "en-IN"
    image_base64: str | None = None
    image_filename: str | None = None
    industry: str = "automotive"


class TwinMaterializeIn(BaseModel):
    target_asset_id: str | None = None
    machines: list[dict[str, Any]] = Field(default_factory=list)
    line_id: str | None = None
    site_id: str | None = None
    approve_limits: bool = False
    change_note: str = "Materialized from AI 3D Twin Synthesizer."


# =====================================================================
# Session, Orgs, Governance & Audit
# =====================================================================

@router.get("/session")
def get_session(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    org = db.get(Organisation, ctx.org_id) if ctx.org_id else None
    all_orgs = (
        list(db.scalars(select(Organisation).order_by(Organisation.created_at.asc())).all())
        if ctx.mode == "local_dev"
        else ([org] if org else [])
    )
    roles = list(db.scalars(select(OrgRole).where(OrgRole.org_id == ctx.org_id)).all()) if ctx.org_id else []
    org_summary = (
        {
            "id": org.id,
            "slug": org.slug,
            "name": org.name,
            "industry": org.industry,
            "region": org.region,
            "default_language": org.default_language,
            "operating_mode": org.operating_mode,
        }
        if org
        else None
    )
    return {
        "user_id": ctx.user_id,
        "name": ctx.name,
        "role": ctx.role,
        "org_id": ctx.org_id,
        "org_name": org.name if org else "",
        "industry": org.industry if org else "",
        "onboarding_required": ctx.onboarding_required or len(all_orgs) == 0,
        "org": org_summary,
        "orgs": [
            {
                "id": o.id,
                "slug": o.slug,
                "name": o.name,
                "industry": o.industry,
                "region": o.region,
                "default_language": o.default_language,
            }
            for o in all_orgs
        ],
        "mode": ctx.mode,
        "auth_method": ctx.auth_method,
        "permissions": sorted(ctx.permissions),
        "available_roles": [
            {"role_key": r.role_key, "display_name": r.display_name} for r in roles
        ],
        "safety_invariants": SAFETY_INVARIANTS,
        "services": {
            "core_api": True,
            "sap_sandbox": check_sap_health(timeout=0.8),
            "agent_service_url": AGENT_SERVICE_URL(),
            "simulator_url": SIMULATOR_URL(),
            "edge_gateway_url": GATEWAY_URL(),
        },
    }


@router.get("/orgs")
def list_orgs(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if ctx.mode == "local_dev":
        orgs = list(db.scalars(select(Organisation)).all())
    elif ctx.auth_method == "session_cookie":
        orgs = list(db.scalars(select(Organisation).join(WorkspaceMember)
                    .where(WorkspaceMember.email == ctx.user_id).order_by(Organisation.id)))
    else:
        org = db.get(Organisation, ctx.org_id)
        orgs = [org] if org else []
    return {
        "active_org_id": ctx.org_id,
        "organisations": [
            {
                "id": o.id,
                "slug": o.slug,
                "name": o.name,
                "industry": o.industry,
                "region": o.region,
                "default_language": o.default_language,
                "operating_mode": o.operating_mode,
                "settings": o.settings_json,
            }
            for o in orgs
        ],
    }


@router.post("/orgs", status_code=201)
def create_org(
    body: OrgCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    org_id = new_id("org")
    slug = (body.slug or body.name.lower().replace(" ", "-"))[:72]
    if db.scalar(select(Organisation).where(Organisation.slug == slug)) is not None:
        slug = f"{slug}-{org_id[-4:]}"
    org = Organisation(
        id=org_id,
        slug=slug,
        name=body.name,
        industry=body.industry,
        region=body.region,
        default_language=body.default_language,
        operating_mode=ctx.mode,
        settings_json=body.settings,
    )
    db.add(org)
    db.flush()
    if ctx.auth_method == "session_cookie":
        db.add(WorkspaceMember(org_id=org_id, email=ctx.user_id, role="org_admin"))
    seed_org_governance(db, org_id)
    record_audit(db, ctx, org_id, "org.created", "organisation", org_id, details={"name": body.name})
    db.commit()
    return {"id": org.id, "slug": org.slug, "name": org.name, "industry": org.industry}


@router.post("/orgs/onboard", status_code=201)
def onboard_org(
    body: OrgOnboardIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    import re

    org_name = (body.organisation.name or "").strip()
    if not org_name:
        raise HTTPException(status_code=422, detail="Organisation name is required.")

    org_id = new_id("org")
    raw_slug = body.organisation.slug or org_name.lower()
    slug = re.sub(r"[^a-z0-9-]+", "-", raw_slug).strip("-")[:68] or org_id
    if db.scalar(select(Organisation).where(Organisation.slug == slug)) is not None:
        slug = f"{slug[:60]}-{org_id[-4:]}"

    org_settings = dict(body.organisation.settings or {})
    if body.organisation.languages:
        org_settings["languages"] = list(body.organisation.languages)
    if body.organisation.deployment_mode:
        org_settings["deployment_mode"] = body.organisation.deployment_mode
    org_settings["adaptation_approved"] = bool(body.adaptation_approved)

    org = Organisation(
        id=org_id,
        slug=slug,
        name=org_name,
        industry=body.organisation.industry or "automotive",
        region=body.organisation.region or "IN",
        default_language=body.organisation.default_language or "en-IN",
        operating_mode=body.organisation.deployment_mode or ctx.mode,
        settings_json=org_settings,
    )
    db.add(org)
    db.flush()
    if ctx.auth_method == "session_cookie":
        db.add(WorkspaceMember(org_id=org_id, email=ctx.user_id, role="org_admin"))

    # Step 8: Custom roles & policies (always enforcing immutable safety invariants)
    created_roles: list[str] = []
    if body.roles:
        for role_item in body.roles:
            assert_safety_invariants(role_item)
            r_name = str(role_item.get("display_name") or role_item.get("name") or role_item.get("role_key") or "").strip()
            if not r_name:
                continue
            r_key = str(role_item.get("role_key") or role_item.get("slug") or re.sub(r"[^a-z0-9_]+", "_", r_name.lower())).strip("_")
            if not r_key:
                r_key = new_id("role")[-6:]
            perms = [str(p) for p in (role_item.get("permissions") or [])]
            existing_r = db.scalar(select(OrgRole).where(OrgRole.org_id == org_id, OrgRole.role_key == r_key))
            if existing_r is None:
                db.add(
                    OrgRole(
                        id=f"role-{org_id[-6:]}-{r_key}"[:64],
                        org_id=org_id,
                        role_key=r_key,
                        display_name=r_name,
                        description=str(role_item.get("description") or ""),
                        permissions_json=perms,
                        is_system=(r_key == "org_admin"),
                        updated_by=ctx.user_id,
                    )
                )
                created_roles.append(r_key)
    else:
        seed_org_governance(db, org_id, include_policies=not body.policies)
        db.flush()
        created_roles = [r.role_key for r in db.scalars(select(OrgRole).where(OrgRole.org_id == org_id)).all()]

    created_policies: list[str] = []
    if body.policies:
        for pol_item in body.policies:
            assert_safety_invariants(pol_item)
            if pol_item.get("prevent_self_approval") is False or pol_item.get("no_self_approval") is False:
                raise HTTPException(
                    status_code=403,
                    detail="Safety invariant 'ai_cannot_self_approve': prevent_self_approval cannot be disabled.",
                )
            p_name = str(pol_item.get("name") or pol_item.get("policy_key") or "Approval Policy").strip()
            p_key = str(pol_item.get("policy_key") or re.sub(r"[^a-z0-9_]+", "_", p_name.lower())).strip("_")
            req_roles = list(pol_item.get("required_roles") or ["org_admin", "engineer"])
            min_app = max(1, int(pol_item.get("min_approvals") or pol_item.get("min_approvers") or 1))
            db.add(
                ApprovalPolicy(
                    id=f"pol-{org_id[-6:]}-{p_key}"[:64],
                    org_id=org_id,
                    policy_key=p_key,
                    name=p_name,
                    resource_type=str(pol_item.get("resource_type") or pol_item.get("action_type") or "workflow"),
                    required_roles_json=req_roles,
                    min_approvers=min_app,
                    prevent_self_approval=True,
                    require_simulation=bool(pol_item.get("require_simulation", True)),
                    auto_escalate_minutes=int(pol_item.get("auto_escalate_minutes", 60)),
                    enabled=True,
                    updated_by=ctx.user_id,
                )
            )
            created_policies.append(p_key)
    else:
        existing_pols = list(db.scalars(select(ApprovalPolicy).where(ApprovalPolicy.org_id == org_id)).all())
        if not existing_pols:
            from app.enterprise.seed import DEFAULT_APPROVAL_POLICIES

            for pol in DEFAULT_APPROVAL_POLICIES:
                db.add(
                    ApprovalPolicy(
                        id=f"pol-{org_id[-6:]}-{pol['policy_key']}"[:64],
                        org_id=org_id,
                        policy_key=pol["policy_key"],
                        name=pol["name"],
                        resource_type=pol["resource_type"],
                        required_roles_json=list(pol["required_roles"]),
                        min_approvers=pol["min_approvers"],
                        prevent_self_approval=True,
                        require_simulation=pol["require_simulation"],
                        auto_escalate_minutes=pol["auto_escalate_minutes"],
                        enabled=True,
                    )
                )
                created_policies.append(pol["policy_key"])
        else:
            created_policies = [p.policy_key for p in existing_pols]

    # Step 2: Factory hierarchy (accept nested factory.* or top-level keys)
    fac = body.factory or {}
    site_name = str(fac.get("name") or body.site_name or f"{org_name} Plant").strip()
    site_id = f"site-{org_id[-6:]}"
    org_node_id = f"kg-org-{org_id}"
    site_node_id = f"kg-{site_id}"

    db.add(KGNode(id=org_node_id, org_id=org_id, node_type="org", label=org_name, site_id=site_id))
    db.add(KGNode(id=site_node_id, org_id=org_id, node_type="site", label=site_name, parent_id=org_node_id, site_id=site_id))
    db.flush()
    db.add(KGEdge(id=new_id("edge"), org_id=org_id, source_id=org_node_id, target_id=site_node_id, relation="contains", weight=1.0))

    raw_depts = fac.get("departments") if fac.get("departments") is not None else body.departments
    dept_ids: dict[str, str] = {}
    for dept_item in (raw_depts or []):
        d_name = str(dept_item.get("name") if isinstance(dept_item, dict) else dept_item).strip()
        if not d_name:
            continue
        did = new_id("dept")
        db.add(Department(id=did, org_id=org_id, site_id=site_id, name=d_name, code=re.sub(r"[^A-Z0-9]", "", d_name.upper())[:8] or "DEPT"))
        db.add(KGNode(id=did, org_id=org_id, node_type="department", label=d_name, parent_id=site_node_id, site_id=site_id))
        dept_ids[d_name.lower()] = did

    raw_lines = fac.get("lines") if fac.get("lines") is not None else body.lines
    line_ids: list[str] = []
    line_map: dict[str, str] = {}
    for idx, line_item in enumerate(raw_lines or ["Primary Line"]):
        l_name = str(line_item.get("name") if isinstance(line_item, dict) else line_item).strip()
        if not l_name:
            continue
        lid = f"line-{org_id[-6:]}-{idx + 1}"
        line_ids.append(lid)
        line_map[l_name.lower()] = lid
        db.add(
            KGNode(
                id=lid,
                org_id=org_id,
                node_type="line",
                label=l_name,
                parent_id=site_node_id,
                site_id=site_id,
                line_id=lid,
                pos_y=120.0,
            )
        )
        db.flush()
        db.add(KGEdge(id=new_id("edge"), org_id=org_id, source_id=site_node_id, target_id=lid, relation="contains", weight=1.0))

    default_line_id = line_ids[0] if line_ids else site_node_id

    raw_ws = fac.get("workstations") if fac.get("workstations") is not None else body.workstations
    for ws_item in (raw_ws or []):
        w_name = str(ws_item.get("name") if isinstance(ws_item, dict) else ws_item).strip()
        if not w_name:
            continue
        wid = new_id("ws")
        db.add(Workstation(id=wid, org_id=org_id, site_id=site_id, line_id=default_line_id, name=w_name))
        db.add(KGNode(id=wid, org_id=org_id, node_type="workstation", label=w_name, parent_id=default_line_id, site_id=site_id, line_id=default_line_id))

    raw_wh = fac.get("warehouses") if fac.get("warehouses") is not None else body.warehouses
    for wh_item in (raw_wh or []):
        h_name = str(wh_item.get("name") if isinstance(wh_item, dict) else wh_item).strip()
        if not h_name:
            continue
        hid = new_id("wh")
        db.add(Warehouse(id=hid, org_id=org_id, site_id=site_id, code=re.sub(r"[^A-Z0-9]", "", h_name.upper())[:8] or "WH", name=h_name))
        db.add(KGNode(id=hid, org_id=org_id, node_type="warehouse", label=h_name, parent_id=site_node_id, site_id=site_id))

    raw_shifts = fac.get("shifts") if fac.get("shifts") is not None else body.shifts
    for idx, sh in enumerate(raw_shifts or []):
        if not isinstance(sh, dict):
            continue
        s_name = str(sh.get("name") or sh.get("shift_name") or f"Shift {idx + 1}").strip()
        db.add(
            ShiftSchedule(
                id=new_id("shift"),
                org_id=org_id,
                site_id=site_id,
                line_id=default_line_id,
                shift_name=s_name,
                start_time=str(sh.get("start_time") or "06:00"),
                end_time=str(sh.get("end_time") or "14:00"),
                lead_name=str(sh.get("lead") or sh.get("lead_name") or ctx.name),
                on_shift_technicians_json=list(sh.get("on_shift_technicians") or []),
                qualifications_json=list(sh.get("qualifications") or []),
                is_current=(idx == 0),
            )
        )

    # Step 3: Edge Gateway
    gw_cfg = body.gateway or {}
    gw_id = None
    if gw_cfg or body.connectors:
        gw_id = new_id("gw")
        gw_name = str(gw_cfg.get("name") or f"{site_name} Edge Gateway").strip()
        db.add(
            EdgeGateway(
                id=gw_id,
                org_id=org_id,
                site_id=site_id,
                name=gw_name,
                endpoint_url=str(gw_cfg.get("endpoint_url") or GATEWAY_URL()),
                zone=str(gw_cfg.get("site_label") or gw_cfg.get("zone") or "OT-LAN-01"),
                status="unknown",
                buffer_capacity=max(100, int(gw_cfg.get("buffer_capacity") or 50000)),
                last_heartbeat_at=None,
            )
        )
        db.flush()

    # Step 4: Assets w/ optional geometry_spec and proposed signals (unapproved!)
    created_assets: list[str] = []
    for idx, asset in enumerate(body.assets or []):
        assert_safety_invariants(asset)
        raw_id = str(asset.get("id") or asset.get("asset_code") or "").strip()
        aid = raw_id if (raw_id and db.get(KGNode, raw_id) is None) else f"asset-{org_id[-5:]}-{idx + 1}"
        target_line_name = str(asset.get("line") or "").strip().lower()
        target_line_id = line_map.get(target_line_name, default_line_id)
        floor_pos = asset.get("floor_position") or [idx * 4.0, 0.0]
        pos_x = float(floor_pos[0]) if len(floor_pos) >= 1 else float(idx * 4)
        pos_z = float(floor_pos[1]) if len(floor_pos) >= 2 else 0.0

        limits_map: dict[str, Any] = {}
        for sig in asset.get("signals") or []:
            if not isinstance(sig, dict):
                continue
            s_name = str(sig.get("name") or "").strip()
            if not s_name:
                continue
            prop = sig.get("proposed_limit")
            limits_map[s_name] = {
                "unit": str(sig.get("unit") or ""),
                "proposed_warning": float(prop) if prop is not None else None,
                "status": "pending_engineer_approval",
            }

        node = KGNode(
            id=aid,
            org_id=org_id,
            node_type="asset",
            label=str(asset.get("name") or aid),
            parent_id=target_line_id,
            site_id=site_id,
            line_id=target_line_id,
            archetype=str(asset.get("archetype") or "press"),
            status="unknown",
            health_score=None,
            pos_x=pos_x,
            pos_y=0.0,
            pos_z=pos_z,
            geometry_spec=asset.get("geometry_spec"),
            properties_json={
                "limits": limits_map,
                "limits_pending_engineer_approval": True,
                "read_only": True,
                "industry": org.industry,
            },
        )
        db.add(node)
        db.flush()
        db.add(KGEdge(id=new_id("edge"), org_id=org_id, source_id=target_line_id, target_id=aid, relation="contains", weight=1.0))
        created_assets.append(aid)

    # Step 3b: Universal Connectors (best-effort push to live Edge Gateway)
    created_connectors: list[str] = []
    for conn in body.connectors or []:
        assert_safety_invariants(conn)
        cid = new_id("conn")
        proto = str(conn.get("protocol") or "opc_ua")
        if proto not in SUPPORTED_PROTOCOLS:
            proto = "csv_sql_rest"
        bindings = list(conn.get("asset_bindings") or created_assets)
        endpoint = str(conn.get("endpoint") or "opc.tcp://127.0.0.1:4840")
        c_name = str(conn.get("name") or f"{proto} Connector")
        c_mode = str(conn.get("mode") or "simulated")
        db.add(
            UniversalConnector(
                id=cid,
                org_id=org_id,
                gateway_id=gw_id,
                name=c_name,
                protocol=proto,
                endpoint=endpoint,
                mode=c_mode,
                status="unverified",
                read_only=True,
                polling_ms=int(conn.get("polling_ms") or 1000),
                asset_bindings_json=bindings,
            )
        )
        created_connectors.append(cid)
        try:
            with httpx.Client(timeout=1.2) as client:
                client.post(
                    f"{GATEWAY_URL()}/connectors",
                    json={
                        "id": cid,
                        "name": c_name,
                        "protocol": proto,
                        "endpoint": endpoint,
                        "mode": c_mode,
                        "read_only": True,
                        "asset_bindings": bindings,
                    },
                )
        except Exception:
            pass

    # Step 5: Experience Twin Documents
    created_docs: list[str] = []
    for doc_item in body.documents or []:
        d_title = str(doc_item.get("title") or "").strip()
        if not d_title:
            continue
        did = new_id("exp")
        d_content = str(doc_item.get("content") or d_title)
        asset_ref = doc_item.get("asset_id")
        db.add(
            ExperienceDocument(
                id=did,
                org_id=org_id,
                asset_id=asset_ref if asset_ref in created_assets else (created_assets[0] if created_assets else None),
                doc_type=str(doc_item.get("doc_type") or "sop"),
                title=d_title,
                content=d_content,
                summary=str(doc_item.get("summary") or d_content[:200]),
                language_code=str(doc_item.get("language") or org.default_language),
                tags_json=list(doc_item.get("tags") or ["onboarding"]),
                consent_granted=True,
                status="pending_review",
                author_name=ctx.name,
            )
        )
        db.add(KGNode(id=did, org_id=org_id, node_type="experience", label=d_title, site_id=site_id))
        if asset_ref and asset_ref in created_assets:
            db.flush()
            db.add(KGEdge(id=new_id("edge"), org_id=org_id, source_id=asset_ref, target_id=did, relation="documented_by", weight=1.0))
        created_docs.append(did)

    # Step 7: Optional initial draft workflow (never auto-approved!)
    workflow_id: str | None = None
    if body.initial_workflow and (body.initial_workflow.get("name") or body.initial_workflow.get("instruction")):
        iw = body.initial_workflow
        wf_rule = dict(iw.get("rule_spec") or {})
        assert_safety_invariants(wf_rule)
        wf_rule["plc_write"] = False
        wf_graph = iw.get("dag") or iw.get("graph") or {"nodes": [], "edges": []}
        workflow_id = new_id("wf")
        wf_name = str(iw.get("name") or "Initial Monitoring Workflow")
        wf_desc = str(iw.get("instruction") or iw.get("description") or "")
        wf_asset = iw.get("asset_id") or (created_assets[0] if created_assets else None)
        db.add(
            EnterpriseWorkflow(
                id=workflow_id,
                org_id=org_id,
                name=wf_name,
                description=wf_desc,
                asset_id=wf_asset,
                language_code=str(iw.get("language") or org.default_language),
                status="draft",
                current_version=1,
                created_by=ctx.user_id,
                graph_json=wf_graph,
                rule_spec_json=wf_rule,
            )
        )
        db.flush()
        db.add(
            WorkflowVersion(
                id=f"wfv-{workflow_id}-1",
                org_id=org_id,
                workflow_id=workflow_id,
                version=1,
                status="draft",
                graph_json=wf_graph,
                rule_spec_json=wf_rule,
                created_by=ctx.user_id,
                change_note="Initial draft created during organisation onboarding.",
            )
        )

    if body.starter:
        db.flush()
        assets, connectors = install_starter(db, org, Starter(dataset=body.starter, line=default_line_id))
        created_assets.extend(assets)
        created_connectors.extend(connectors)
    record_audit(
        db,
        ctx,
        org_id,
        "org.onboarded",
        "organisation",
        org_id,
        details={
            "site_name": site_name,
            "lines": len(line_ids),
            "assets": len(created_assets),
            "connectors": len(created_connectors),
            "documents": len(created_docs),
            "roles": len(created_roles),
            "policies": len(created_policies),
            "workflow_id": workflow_id,
        },
    )
    db.commit()
    return {
        "org_id": org_id,
        "slug": org.slug,
        "name": org.name,
        "site_id": site_id,
        "gateway_id": gw_id,
        "connectors": created_connectors,
        "lines": line_ids,
        "assets": created_assets,
        "documents": created_docs,
        "roles": created_roles,
        "policies": created_policies,
        "workflow_id": workflow_id,
        "safety_invariants": SAFETY_INVARIANTS,
        "status": "onboarded",
    }


@router.get("/governance/roles")
def get_roles(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    roles = list(db.scalars(select(OrgRole).where(OrgRole.org_id == ctx.org_id)).all())
    return {
        "org_id": ctx.org_id,
        "roles": [
            {
                "id": r.id,
                "role_key": r.role_key,
                "display_name": r.display_name,
                "description": r.description,
                "permissions": r.permissions_json,
                "is_system": r.is_system,
                "updated_by": r.updated_by,
            }
            for r in roles
        ],
        "safety_invariants": SAFETY_INVARIANT_DESCRIPTIONS,
    }


@router.put("/governance/roles")
def update_roles(
    body: RoleUpdateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not (ctx.has_permission("governance:write") or ctx.has_permission("*")):
        raise HTTPException(status_code=403, detail=f"Role '{ctx.role}' lacks permission 'governance:write'.")
    updated = []
    for item in body.roles:
        assert_safety_invariants(item)
        rk = str(item["role_key"]).strip()
        role = db.scalar(select(OrgRole).where(OrgRole.org_id == ctx.org_id, OrgRole.role_key == rk))
        if role is None:
            role = OrgRole(
                id=new_id("role"),
                org_id=ctx.org_id,
                role_key=rk,
                display_name=item.get("display_name", rk),
                description=item.get("description", ""),
                permissions_json=list(item.get("permissions", [])),
                is_system=False,
                updated_by=ctx.user_id,
            )
            db.add(role)
        else:
            role.display_name = item.get("display_name", role.display_name)
            role.description = item.get("description", role.description)
            if "permissions" in item:
                role.permissions_json = list(item["permissions"])
            role.updated_by = ctx.user_id
        updated.append(rk)
    record_audit(db, ctx, ctx.org_id, "governance.roles_updated", "org_role", ",".join(updated))
    db.commit()
    return {"org_id": ctx.org_id, "updated_roles": updated, "safety_invariants": SAFETY_INVARIANTS}


@router.get("/governance/policies")
def get_policies(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    policies = list(db.scalars(select(ApprovalPolicy).where(ApprovalPolicy.org_id == ctx.org_id)).all())
    return {
        "org_id": ctx.org_id,
        "policies": [
            {
                "id": p.id,
                "policy_key": p.policy_key,
                "name": p.name,
                "resource_type": p.resource_type,
                "required_roles": p.required_roles_json,
                "min_approvers": p.min_approvers,
                "prevent_self_approval": True,  # immutable invariant
                "require_simulation": p.require_simulation,
                "auto_escalate_minutes": p.auto_escalate_minutes,
                "enabled": p.enabled,
            }
            for p in policies
        ],
        "safety_invariants": SAFETY_INVARIANT_DESCRIPTIONS,
    }


@router.put("/governance/policies")
def update_policies(
    body: PolicyUpdateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not (ctx.has_permission("governance:write") or ctx.has_permission("*")):
        raise HTTPException(status_code=403, detail=f"Role '{ctx.role}' lacks permission 'governance:write'.")
    updated = []
    for item in body.policies:
        assert_safety_invariants(item)
        if item.get("prevent_self_approval") is False:
            raise HTTPException(
                status_code=403,
                detail="Safety invariant 'ai_cannot_self_approve': prevent_self_approval cannot be disabled.",
            )
        pk = str(item["policy_key"]).strip()
        pol = db.scalar(
            select(ApprovalPolicy).where(ApprovalPolicy.org_id == ctx.org_id, ApprovalPolicy.policy_key == pk)
        )
        if pol is None:
            pol = ApprovalPolicy(
                id=new_id("pol"),
                org_id=ctx.org_id,
                policy_key=pk,
                name=item.get("name", pk),
                resource_type=item.get("resource_type", "workflow"),
                required_roles_json=list(item.get("required_roles", ["org_admin", "engineer"])),
                min_approvers=max(1, int(item.get("min_approvers", 1))),
                prevent_self_approval=True,
                require_simulation=bool(item.get("require_simulation", True)),
                auto_escalate_minutes=int(item.get("auto_escalate_minutes", 60)),
                enabled=bool(item.get("enabled", True)),
                updated_by=ctx.user_id,
            )
            db.add(pol)
        else:
            pol.name = item.get("name", pol.name)
            if "required_roles" in item:
                pol.required_roles_json = list(item["required_roles"])
            if "min_approvers" in item:
                pol.min_approvers = max(1, int(item["min_approvers"]))
            pol.prevent_self_approval = True
            if "require_simulation" in item:
                pol.require_simulation = bool(item["require_simulation"])
            if "auto_escalate_minutes" in item:
                pol.auto_escalate_minutes = int(item["auto_escalate_minutes"])
            if "enabled" in item:
                pol.enabled = bool(item["enabled"])
            pol.updated_by = ctx.user_id
        updated.append(pk)
    record_audit(db, ctx, ctx.org_id, "governance.policies_updated", "approval_policy", ",".join(updated))
    db.commit()
    return {"org_id": ctx.org_id, "updated_policies": updated, "safety_invariants": SAFETY_INVARIANTS}


@router.get("/audit")
def list_audit_logs(
    limit: int = Query(100, ge=1, le=500),
    action: str | None = None,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    q = select(EnterpriseAuditLog).where(EnterpriseAuditLog.org_id == ctx.org_id)
    if action:
        q = q.where(EnterpriseAuditLog.action.contains(action))
    rows = list(db.scalars(q.order_by(desc(EnterpriseAuditLog.created_at)).limit(limit)).all())
    return {
        "org_id": ctx.org_id,
        "entries": [
            {
                "id": r.id,
                "actor": r.actor,
                "role": r.role,
                "action": r.action,
                "resource_type": r.resource_type,
                "resource_id": r.resource_id,
                "outcome": r.outcome,
                "details": r.details_json,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


# =====================================================================
# Hierarchy & Knowledge Graph
# =====================================================================

@router.get("/hierarchy")
def get_hierarchy(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    org = db.get(Organisation, ctx.org_id)
    depts = list(db.scalars(select(Department).where(Department.org_id == ctx.org_id)).all())
    ws = list(db.scalars(select(Workstation).where(Workstation.org_id == ctx.org_id)).all())
    whs = list(db.scalars(select(Warehouse).where(Warehouse.org_id == ctx.org_id)).all())
    nodes = list(db.scalars(select(KGNode).where(KGNode.org_id == ctx.org_id)).all())
    return {
        "org_id": ctx.org_id,
        "organisation": {"id": org.id, "name": org.name, "industry": org.industry} if org else None,
        "departments": [{"id": d.id, "name": d.name, "code": d.code, "site_id": d.site_id, "head_name": d.head_name} for d in depts],
        "workstations": [{"id": w.id, "name": w.name, "line_id": w.line_id, "department_id": w.department_id, "status": w.status} for w in ws],
        "warehouses": [{"id": h.id, "name": h.name, "code": h.code, "sap_plant_code": h.sap_plant_code, "sap_sloc": h.sap_sloc} for h in whs],
        "lines": [serialize_node(n) for n in nodes if n.node_type == "line"],
        "assets": [serialize_node(n) for n in nodes if n.node_type == "asset"],
    }


@router.post("/hierarchy/nodes", status_code=201)
def add_hierarchy_node(
    body: HierarchyNodeIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.has_permission("hierarchy:write"):
        raise HTTPException(status_code=403, detail=f"Role '{ctx.role}' lacks permission 'hierarchy:write'.")
    nid = new_id(body.node_type[:4])
    if body.node_type == "department":
        db.add(Department(id=nid, org_id=ctx.org_id, site_id=body.site_id, name=body.label, code=body.label[:6].upper()))
    elif body.node_type == "workstation":
        db.add(Workstation(id=nid, org_id=ctx.org_id, site_id=body.site_id, department_id=body.parent_id, line_id=body.line_id or "line-1", name=body.label))
    elif body.node_type == "warehouse":
        db.add(Warehouse(id=nid, org_id=ctx.org_id, site_id=body.site_id, code=body.label[:8].upper(), name=body.label))
    node = KGNode(
        id=nid,
        org_id=ctx.org_id,
        node_type=body.node_type,
        label=body.label,
        parent_id=body.parent_id,
        site_id=body.site_id,
        line_id=body.line_id,
        archetype=body.archetype,
        properties_json=body.properties,
    )
    db.add(node)
    record_audit(db, ctx, ctx.org_id, "hierarchy.node_created", body.node_type, nid)
    db.commit()
    db.refresh(node)
    return serialize_node(node)


@router.get("/graph")
def read_graph(
    node_type: str | None = None,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.org_id:
        return {"org_id": "", "nodes": [], "edges": []}
    return get_graph(db, ctx.org_id, node_type=node_type)


@router.post("/graph/edges", status_code=201)
def add_graph_edge(
    body: EdgeCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.has_permission("graph:write"):
        raise HTTPException(status_code=403, detail=f"Role '{ctx.role}' lacks permission 'graph:write'.")
    edge = create_edge(db, ctx.org_id, body.source_id, body.target_id, body.relation, body.weight, body.properties)
    record_audit(db, ctx, ctx.org_id, "graph.edge_created", "kg_edge", edge.id)
    db.commit()
    return serialize_edge(edge)


@router.patch("/graph/layout")
def patch_graph_layout(
    body: LayoutPatchIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    count = update_layout(db, ctx.org_id, body.positions)
    return {"updated": count, "org_id": ctx.org_id}


@router.get("/graph/impact/{asset_id}")
def graph_impact(
    asset_id: str,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return compute_blast_radius(db, ctx.org_id, asset_id)


# =====================================================================
# Edge Gateways, Universal Connectors & Idempotent Telemetry Ingest
# =====================================================================

@router.get("/gateways")
def list_gateways(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    gws = list(db.scalars(select(EdgeGateway).where(EdgeGateway.org_id == ctx.org_id)).all())
    return {
        "org_id": ctx.org_id,
        "gateways": [
            {
                "id": g.id,
                "name": g.name,
                "site_id": g.site_id,
                "endpoint_url": g.endpoint_url,
                "zone": g.zone,
                "status": g.status,
                "software_version": g.software_version,
                "buffer_depth": g.buffer_depth,
                "buffer_capacity": g.buffer_capacity,
                "buffer": {
                    "buffered_rows": g.buffer_depth,
                    "max_rows": g.buffer_capacity,
                    "disk_mb": round(g.buffer_depth * 0.0005, 3),
                },
                "outage_simulated": g.outage_simulated,
                "last_heartbeat_at": g.last_heartbeat_at.isoformat() if g.last_heartbeat_at else None,
            }
            for g in gws
        ],
    }


@router.post("/gateways", status_code=201)
def create_gateway(
    body: GatewayCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    gw = EdgeGateway(
        id=new_id("gw"),
        org_id=ctx.org_id,
        site_id=body.site_id,
        name=body.name,
        endpoint_url=body.endpoint_url,
        zone=body.zone,
        status="unknown",
        last_heartbeat_at=None,
    )
    db.add(gw)
    record_audit(db, ctx, ctx.org_id, "gateway.registered", "edge_gateway", gw.id)
    db.commit()
    return {"id": gw.id, "name": gw.name, "status": gw.status}


@router.get("/connectors")
def list_connectors(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    conns = list(db.scalars(select(UniversalConnector).where(UniversalConnector.org_id == ctx.org_id)).all())
    return {
        "org_id": ctx.org_id,
        "supported_protocols": SUPPORTED_PROTOCOLS,
        "connectors": [
            {
                "id": c.id,
                "name": c.name,
                "gateway_id": c.gateway_id,
                "protocol": c.protocol,
                "endpoint": c.endpoint,
                "mode": c.mode,
                "status": c.status,
                "read_only": True,
                "polling_ms": c.polling_ms,
                "asset_bindings": c.asset_bindings_json,
                "signal_map": c.signal_map_json,
                "last_tested_at": c.last_tested_at.isoformat() if c.last_tested_at else None,
            }
            for c in conns
        ],
    }


@router.post("/connectors", status_code=201)
def create_connector(
    body: ConnectorCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not body.read_only:
        raise HTTPException(status_code=403, detail="Safety invariant 'plc_write_forbidden': connectors must be read-only.")
    if body.protocol not in SUPPORTED_PROTOCOLS:
        raise HTTPException(status_code=422, detail=f"Unsupported protocol '{body.protocol}'.")
    conn = UniversalConnector(
        id=new_id("conn"),
        org_id=ctx.org_id,
        gateway_id=body.gateway_id,
        name=body.name,
        protocol=body.protocol,
        endpoint=body.endpoint,
        mode=body.mode,
        read_only=True,
        polling_ms=body.polling_ms,
        asset_bindings_json=body.asset_bindings,
        signal_map_json=body.signal_map,
    )
    db.add(conn)
    record_audit(db, ctx, ctx.org_id, "connector.created", "connector", conn.id, details={"protocol": body.protocol})
    db.commit()
    return {"id": conn.id, "protocol": conn.protocol, "read_only": True, "status": conn.status}


@router.post("/connectors/{connector_id}/test")
def test_connector(
    connector_id: str,
    ctx: EnterpriseContext = Depends(require_permission("connectors:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    conn = db.scalar(
        select(UniversalConnector).where(UniversalConnector.org_id == ctx.org_id, UniversalConnector.id == connector_id)
    )
    if conn is None:
        raise HTTPException(status_code=404, detail="Connector not found.")
    conn.last_tested_at = utcnow()
    from time import monotonic
    start = monotonic()
    status = "offline"
    mode = conn.mode
    if conn.endpoint.startswith("registry://"):
        from app.enterprise.live import probe
        _, rows = probe(db, ctx, conn.endpoint.split("://", 1)[1])
        status = "connected" if rows else "offline"
    elif conn.protocol == "sap_api":
        health = check_sap_health(timeout=1.5)
        status = "connected" if health["reachable"] else "degraded"
    else:
        try:
            with httpx.Client(timeout=1.2) as client:
                r = client.post(f"{GATEWAY_URL()}/connectors/{connector_id}/test")
                if r.status_code == 200:
                    data = r.json()
                    status = data.get("status", "unknown")
                    mode = data.get("mode", mode)
        except Exception:
            pass
    latency_ms = round((monotonic() - start) * 1000)
    conn.status = status
    db.commit()
    return {"id": conn.id, "status": status, "mode": mode, "read_only": True, "latency_ms": latency_ms}


@router.post("/connectors/{connector_id}/discover")
def discover_connector(
    connector_id: str,
    ctx: EnterpriseContext = Depends(require_permission("connectors:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    conn = db.scalar(
        select(UniversalConnector).where(UniversalConnector.org_id == ctx.org_id, UniversalConnector.id == connector_id)
    )
    if conn is None:
        raise HTTPException(status_code=404, detail="Connector not found.")
    if conn.endpoint.startswith("registry://"):
        from app.enterprise.live import discover
        assets = discover(conn.endpoint.split("://", 1)[1], db, ctx)
        return {"connector_id": conn.id, "assets": assets, "discovered_assets": assets}
    try:
        with httpx.Client(timeout=1.5) as client:
            r = client.post(f"{GATEWAY_URL()}/connectors/{connector_id}/discover")
            if r.status_code == 200:
                payload = r.json()
                discovered = payload.get("discovered_assets") or payload.get("assets") or []
                return {
                    **payload,
                    "assets": discovered,
                    "discovered_assets": discovered,
                }
    except Exception:
        pass
    return {"connector_id": conn.id, "status": "offline", "assets": [], "discovered_assets": [],
            "error": "No discovery response from gateway."}


@router.post("/ingest/batches")
def ingest_batch(
    body: IngestBatchIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    existing = db.get(EnterpriseIngestBatch, body.batch_id)
    if existing is not None:
        return {
            "batch_id": body.batch_id,
            "deduplicated": True,
            "ingested": 0,
            "forecasts": [],
        }

    batch = EnterpriseIngestBatch(
        batch_id=body.batch_id,
        org_id=ctx.org_id,
        gateway_id=body.gateway_id,
        reading_count=len(body.readings),
    )
    db.add(batch)

    touched_pairs: set[tuple[str, str]] = set()
    for reading in body.readings:
        ts = utcnow()
        if reading.timestamp:
            try:
                ts = datetime.fromisoformat(reading.timestamp.replace("Z", "+00:00"))
            except ValueError:
                pass
        db.add(
            EnterpriseTelemetry(
                org_id=ctx.org_id,
                asset_id=reading.asset_id,
                signal_name=reading.signal_name,
                value=float(reading.value),
                unit=reading.unit,
                quality=reading.quality,
                protocol=reading.protocol,
                connector_id=reading.connector_id,
                gateway_id=body.gateway_id,
                batch_id=body.batch_id,
                recorded_at=ts,
            )
        )
        touched_pairs.add((reading.asset_id, reading.signal_name))

    gw = db.get(EdgeGateway, body.gateway_id)
    if gw is not None and gw.org_id == ctx.org_id:
        gw.last_heartbeat_at = utcnow()
        gw.status = "online"

    db.commit()

    forecasts = []
    for asset_id, signal_name in sorted(touched_pairs):
        f = evaluate_and_persist_forecast(db, ctx.org_id, asset_id, signal_name)
        if f is not None:
            forecasts.append(
                {
                    "asset_id": f.asset_id,
                    "signal_name": f.signal_name,
                    "health_score": f.health_score,
                    "rul_hours": f.rul_hours,
                    "severity": f.severity,
                    "drift_score": f.drift_score,
                    "draft_sap_notification_id": f.draft_sap_notification_id,
                }
            )

    return {
        "batch_id": body.batch_id,
        "deduplicated": False,
        "ingested": len(body.readings),
        "forecasts": forecasts,
    }


# =====================================================================
# Machine Twins, Predictive Intelligence & Simulator Control
# =====================================================================

@router.get("/twins/machines")
def list_machine_twins(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.org_id:
        return {"org_id": "", "machines": []}
    assets = list(
        db.scalars(
            select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.node_type == "asset")
        ).all()
    )
    forecasts = list(
        db.scalars(select(PredictiveForecast).where(PredictiveForecast.org_id == ctx.org_id)).all()
    )
    fc_by_asset: dict[str, list[dict[str, Any]]] = {}
    for f in forecasts:
        fc_by_asset.setdefault(f.asset_id, []).append(
            {
                "signal_name": f.signal_name,
                "health_score": f.health_score,
                "rul_hours": f.rul_hours,
                "rul_low_hours": f.rul_low_hours,
                "rul_high_hours": f.rul_high_hours,
                "drift_score": f.drift_score,
                "severity": f.severity,
                "excursion_state": f.excursion_state,
                "draft_sap_notification_id": f.draft_sap_notification_id,
            }
        )
    return {
        "org_id": ctx.org_id,
        "machines": [
            {
                **serialize_node(a),
                "forecasts": fc_by_asset.get(a.id, []),
            }
            for a in assets
        ],
    }


@router.get("/twins/machines/{asset_id}")
def get_machine_twin(
    asset_id: str,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    node = db.scalar(select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.id == asset_id))
    if node is None:
        raise HTTPException(status_code=404, detail="Machine twin not found.")
    telemetry = list(
        db.scalars(
            select(EnterpriseTelemetry)
            .where(EnterpriseTelemetry.org_id == ctx.org_id, EnterpriseTelemetry.asset_id == asset_id)
            .order_by(desc(EnterpriseTelemetry.recorded_at))
            .limit(80)
        ).all()
    )
    telemetry.reverse()
    forecasts = list(
        db.scalars(
            select(PredictiveForecast).where(
                PredictiveForecast.org_id == ctx.org_id, PredictiveForecast.asset_id == asset_id
            )
        ).all()
    )
    impact = compute_blast_radius(db, ctx.org_id, asset_id)
    return {
        **serialize_node(node),
        "telemetry": [
            {
                "signal_name": t.signal_name,
                "value": t.value,
                "unit": t.unit,
                "quality": t.quality,
                "protocol": t.protocol,
                "recorded_at": t.recorded_at.isoformat(),
            }
            for t in telemetry
        ],
        "forecasts": [
            {
                "computed_at": f.computed_at.isoformat() if f.computed_at else None,
                "signal_name": f.signal_name,
                "health_score": f.health_score,
                "rul_hours": f.rul_hours,
                "rul_low_hours": f.rul_low_hours,
                "rul_high_hours": f.rul_high_hours,
                "drift_score": f.drift_score,
                "ewma_value": f.ewma_value,
                "z_score": f.z_score,
                "cusum_pos": f.cusum_pos,
                "trend_slope": f.trend_slope,
                "confidence": f.confidence,
                "estimator": f.estimator,
                "severity": f.severity,
                "excursion_state": f.excursion_state,
                "recommended_action": f.recommended_action,
                "draft_sap_notification_id": f.draft_sap_notification_id,
            }
            for f in forecasts
        ],
        "impact_summary": {
            "downstream_count": len(impact["downstream_assets"]),
            "downtime_cost_per_hour_inr": impact["downtime_cost_per_hour_inr"],
            "risk_score": impact["risk_score"],
            "severity": impact["severity"],
        },
    }


@router.get("/intelligence/predictions")
def list_predictions(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = list(
        db.scalars(
            select(PredictiveForecast)
            .where(PredictiveForecast.org_id == ctx.org_id)
            .order_by(PredictiveForecast.rul_hours.asc())
        ).all()
    )
    return {
        "org_id": ctx.org_id,
        "predictions": [
            {
                "id": f.id,
                "asset_id": f.asset_id,
                "signal_name": f.signal_name,
                "health_score": f.health_score,
                "rul_hours": f.rul_hours,
                "rul_low_hours": f.rul_low_hours,
                "rul_high_hours": f.rul_high_hours,
                "drift_score": f.drift_score,
                "ewma_value": f.ewma_value,
                "z_score": f.z_score,
                "cusum_pos": f.cusum_pos,
                "trend_slope": f.trend_slope,
                "confidence": f.confidence,
                "estimator": f.estimator,
                "severity": f.severity,
                "excursion_state": f.excursion_state,
                "recommended_action": f.recommended_action,
                "draft_sap_notification_id": f.draft_sap_notification_id,
                "computed_at": f.computed_at.isoformat() if f.computed_at else None,
            }
            for f in rows
        ],
    }


@router.post("/simulator/control")
def control_simulator(
    body: SimulatorControlIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.org_id or not ctx.has_permission("twins:read"):
        raise HTTPException(403, "Workspace access is required.")
    if body.action != "status" and not ctx.has_permission("simulator:control"):
        raise HTTPException(403, "Your role cannot control the simulator.")
    asset_id = body.asset_id
    node_query = select(KGNode).where(
        KGNode.id == asset_id, KGNode.org_id == ctx.org_id, KGNode.node_type == "asset",
    )
    node = db.scalar(node_query if body.action == "status" else node_query.with_for_update()) if asset_id else None
    if ctx.auth_method == "public_demo":
        if node is None:
            if body.action == "status":
                return {"live": True, "data": {"streaming": False}}
            raise HTTPException(404, "Select a sample machine first.")
        from app.enterprise.live import collect, simulated_twin_rows
        feed = db.get(Feed, node.id)
        result = control_twin_simulator(body, db, ctx, node, feed)
        feed = db.get(Feed, node.id)
        if body.action != "status" and feed is not None:
            collect(db, feed, simulated_twin_rows(node, feed, utcnow()))
            db.commit()
        return result
    if node and (node.properties_json or {}).get("synthesized"):
        feed = db.get(Feed, node.id)
        if feed is None or feed.source == "twin_sim":
            return control_twin_simulator(body, db, ctx, node, feed)
    if body.action in {"inject", "clear"}:
        feed = db.scalar(select(Feed).where(
            Feed.org_id == ctx.org_id, Feed.asset == asset_id, Feed.source == "sim",
        ))
        if feed is None:
            raise HTTPException(404, "Connect this machine to the simulator first.")
        asset_id = feed.external
    base = SIMULATOR_URL()
    endpoint_map = {
        "inject": ("POST", "/faults/inject", {**body.payload, "asset_id": asset_id, "fault_type": body.fault_type}),
        "clear": ("POST", "/faults/clear", {**body.payload, "asset_id": asset_id}),
        "switch_industry": ("POST", "/industry/switch", {"industry": body.industry or "automotive", **body.payload}),
        "start": ("POST", "/stream/start", body.payload),
        "stop": ("POST", "/stream/stop", body.payload),
        "status": ("GET", "/health", None),
    }
    if body.action not in endpoint_map:
        raise HTTPException(status_code=422, detail=f"Unknown simulator action '{body.action}'.")
    method, path, payload = endpoint_map[body.action]
    try:
        with httpx.Client(timeout=2.5) as client:
            resp = client.request(method, f"{base}{path}", json=payload if method == "POST" else None)
            resp.raise_for_status()
            data = resp.json() if "application/json" in resp.headers.get("content-type", "") else {"raw": resp.text}
            return {"live": True, "action": body.action, "status_code": resp.status_code, "data": data}
    except Exception as exc:
        record_audit(db, ctx, ctx.org_id, f"simulator.{body.action}", "simulator", body.asset_id or "fleet", details={"fallback": True})
        db.commit()
        return {
            "live": False,
            "degraded": True,
            "action": body.action,
            "message": f"Machine simulator offline at {base}; command noted for local preview.",
            "error": str(exc),
        }


def control_twin_simulator(body, db, ctx, node, feed):
    simulation = dict(node.properties_json.get("simulation") or {})
    action = body.action
    if action == "status":
        return {"live": True, "data": {"streaming": bool(simulation.get("running"))}}
    if action not in {"start", "stop", "inject", "clear"}:
        raise HTTPException(422, "This generated twin uses its own simulator profile.")
    if action in {"inject", "clear"} and not simulation.get("running"):
        raise HTTPException(409, "Start the simulator first.")
    if action == "inject" and body.fault_type not in {
        "bearing_drift", "thermal_runaway", "brief_spike", "sustained_breach", "sensor_gap",
    }:
        raise HTTPException(422, "Choose a supported simulator fault.")
    if feed is None and action == "start":
        connector = UniversalConnector(
            id=new_id("conn"), org_id=ctx.org_id, name="Twin simulator",
            endpoint="registry://twin_sim", mode="simulated", protocol="simulator",
            read_only=True, asset_bindings_json=[node.id], polling_ms=2000,
        )
        db.add(connector)
        db.flush()
        db.add(Feed(asset=node.id, org_id=ctx.org_id, source="twin_sim", connector=connector.id, external=node.id))
    simulation.update(
        running=action != "stop",
        fault=body.fault_type if action == "inject" else None,
        changed_at=utcnow().timestamp(),
    )
    node.properties_json = {**node.properties_json, "simulation": simulation}
    record_audit(db, ctx, ctx.org_id, f"simulator.{action}", "asset", node.id)
    db.commit()
    return {"live": True, "data": {"streaming": simulation["running"]}}


# =====================================================================
# Experience Twin & Process Twin
# =====================================================================

@router.get("/twins/experience")
def list_experience(
    asset_id: str | None = None,
    status: str | None = None,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    q = select(ExperienceDocument).where(ExperienceDocument.org_id == ctx.org_id)
    if asset_id:
        q = q.where(ExperienceDocument.asset_id == asset_id)
    if status:
        q = q.where(ExperienceDocument.status == status)
    docs = list(db.scalars(q.order_by(desc(ExperienceDocument.created_at))).all())
    return {"org_id": ctx.org_id, "documents": [_serialize_doc(d) for d in docs]}


@router.get("/twins/experience/search")
def search_experience(
    q: str = Query(..., min_length=1),
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    terms = [t.lower() for t in q.split() if len(t) >= 2]
    docs = list(db.scalars(select(ExperienceDocument).where(ExperienceDocument.org_id == ctx.org_id)).all())
    scored = []
    for doc in docs:
        hay = " ".join([doc.title, doc.summary, doc.content, " ".join(doc.tags_json or [])]).lower()
        hits = sum(1 for t in terms if t in hay)
        if hits > 0:
            scored.append((hits, _serialize_doc(doc)))
    scored.sort(key=lambda item: item[0], reverse=True)
    return {"query": q, "results": [item[1] for item in scored]}


@router.post("/twins/experience", status_code=201)
def create_experience(
    body: ExperienceCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    doc = ExperienceDocument(
        id=new_id("exp"),
        org_id=ctx.org_id,
        asset_id=body.asset_id,
        doc_type=body.doc_type,
        title=body.title,
        content=body.content,
        summary=body.summary or body.content[:200],
        language_code=body.language_code,
        tags_json=body.tags,
        consent_granted=body.consent_granted,
        status="pending_review",
        author_name=ctx.name,
    )
    db.add(doc)
    record_audit(db, ctx, ctx.org_id, "experience.created", "experience_document", doc.id)
    db.commit()
    db.refresh(doc)
    return _serialize_doc(doc)


class AssistantLessonIn(BaseModel):
    title: str = Field(min_length=1, max_length=120, pattern=r"\S")
    content: str = Field(min_length=1, max_length=1800, pattern=r"\S")
    language_code: str = Field(default="en-IN", max_length=20)


@router.post("/assistant/lessons", status_code=201)
def save_assistant_lesson(
    body: AssistantLessonIn,
    ctx: EnterpriseContext = Depends(require_permission("experience:write")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.org_id:
        raise HTTPException(409, "Select a workspace before saving a lesson.")
    return create_experience(
        ExperienceCreateIn(**body.model_dump(), consent_granted=False),
        ctx,
        db,
    )


@router.post("/twins/experience/upload", status_code=201)
async def upload_experience(
    file: UploadFile = File(...),
    asset_id: str | None = None,
    language_code: str = "en-IN",
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.has_permission("experience:write"):
        raise HTTPException(403, "You do not have permission to upload experience documents.")
    limit = 10 * 1024 * 1024
    raw_bytes = await file.read(limit + 1)
    if not raw_bytes:
        raise HTTPException(422, "Choose a non-empty document.")
    if len(raw_bytes) > limit:
        raise HTTPException(413, "Choose a document under 10 MB.")
    filename = file.filename or "manual"
    if filename.lower().endswith(".pdf") or raw_bytes.startswith(b"%PDF"):
        if not get_settings().has_live_sarvam_key:
            raise HTTPException(503, "PDF import requires live Sarvam Document AI. You can upload a text file instead.")
        try:
            extracted = await parse_pdf(filename, raw_bytes, language_code)
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            raise HTTPException(502, "Document AI could not return readable PDF pages. Try a short PDF or upload text.") from None
        text_content = "\n\n".join(f"[Page {page['page']}]\n{page['text']}" for page in extracted["pages"])
    else:
        text_content = raw_bytes.decode("utf-8", errors="replace").strip()
        if not text_content:
            raise HTTPException(422, "The document has no readable text.")
        extracted = {"provider": "text_upload"}
    if extracted["provider"] == "text_upload":
        try:
            async with httpx.AsyncClient(timeout=8) as client:
                result = await client.post(
                    f"{AGENT_SERVICE_URL()}/ai/documents/extract",
                    json={"text": text_content[:8000], "filename": filename, "language_code": language_code},
                )
                result.raise_for_status()
                extracted.update(result.json())
        except (httpx.HTTPError, ValueError):
            pass
    doc = ExperienceDocument(
        id=new_id("exp"),
        org_id=ctx.org_id,
        asset_id=asset_id,
        doc_type="manual",
        title=file.filename or "Uploaded Manual",
        content=text_content[:12000],
        summary=text_content[:240],
        language_code=language_code,
        extracted_json=extracted,
        tags_json=["uploaded", "manual"],
        status="pending_review",
        author_name=ctx.name,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return _serialize_doc(doc)


@router.post("/twins/experience/{doc_id}/review")
def review_experience(
    doc_id: str,
    body: ExperienceReviewIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.has_permission("experience:review"):
        raise HTTPException(status_code=403, detail=f"Role '{ctx.role}' lacks permission 'experience:review'.")
    doc = db.scalar(select(ExperienceDocument).where(ExperienceDocument.org_id == ctx.org_id, ExperienceDocument.id == doc_id))
    if doc is None:
        raise HTTPException(status_code=404, detail="Experience document not found.")
    if body.decision not in {"approved", "rejected", "retired"}:
        raise HTTPException(status_code=422, detail="Invalid review decision.")
    doc.status = body.decision
    doc.reviewed_by = ctx.name
    doc.reviewed_at = utcnow()
    record_audit(db, ctx, ctx.org_id, f"experience.{body.decision}", "experience_document", doc.id, details={"note": body.note})
    db.commit()
    return _serialize_doc(doc)


@router.post("/twins/experience/{doc_id}/translate")
def translate_experience(
    doc_id: str,
    body: TranslateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    doc = db.scalar(select(ExperienceDocument).where(ExperienceDocument.org_id == ctx.org_id, ExperienceDocument.id == doc_id))
    if doc is None:
        raise HTTPException(status_code=404, detail="Experience document not found.")
    target = "od-IN" if body.target_language == "or-IN" else body.target_language
    source = "od-IN" if doc.language_code == "or-IN" else doc.language_code
    if not ctx.has_permission("experience:read"):
        raise HTTPException(403, "Experience access required.")
    sections = translation_sections(doc.content or doc.summary) if body.section is not None else [doc.summary or doc.content]
    index = body.section or 0
    if index >= len(sections):
        raise HTTPException(422, "No such source section.")
    text = sections[index]
    result = {"id": doc.id, "target_language": body.target_language,
              "source_text": text, "sections": len(sections)}
    if source == target:
        return {**result, "translated_text": text, "provider": "source"}
    if (doc.extracted_json or {}).get("provider") == "sarvam_document_ai_live" and doc.status != "approved":
        raise HTTPException(409, "Approve the imported source before translating it.")
    cache_key = target if body.section is None else "section:" + target + ":" + hashlib.sha256(
        (source + text).encode()).hexdigest()
    translated = (doc.translations_json or {}).get(cache_key)
    provider = "cache"
    if not translated or translated == f"[{target}] {text}":
        settings = get_settings()
        if not settings.has_live_sarvam_key and os.getenv("EXPERIENCE_LIVE_TRANSLATION", "").lower() in {"true", "1"}:
            settings = settings.model_copy(update={"demo_mock_ai": False})
        translated = SarvamClient(settings).translate_lesson(text, source, target)
        if not translated:
            raise HTTPException(503, "Sarvam Translate is unavailable for this language pair.")
        provider = "sarvam_translate_live"
        doc.translations_json = {**(doc.translations_json or {}), cache_key: translated}
        db.commit()
    return {**result, "translated_text": translated, "provider": provider}


def _serialize_doc(d: ExperienceDocument) -> dict[str, Any]:
    return {
        "id": d.id,
        "org_id": d.org_id,
        "asset_id": d.asset_id,
        "doc_type": d.doc_type,
        "title": d.title,
        "content": d.content,
        "summary": d.summary,
        "language_code": d.language_code,
        "translations": {k:v for k,v in (d.translations_json or {}).items() if not k.startswith("section:")},
        "extracted": d.extracted_json,
        "tags": d.tags_json,
        "status": d.status,
        "author_name": d.author_name,
        "reviewed_by": d.reviewed_by,
        "reviewed_at": d.reviewed_at.isoformat() if d.reviewed_at else None,
        "created_at": d.created_at.isoformat() if d.created_at else None,
    }


@router.get("/twins/process")
def get_process_twin(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    shifts = list(db.scalars(select(ShiftSchedule).where(ShiftSchedule.org_id == ctx.org_id)).all())
    orders = list(db.scalars(select(ProductionOrder).where(ProductionOrder.org_id == ctx.org_id)).all())
    return {
        "org_id": ctx.org_id,
        "shifts": [
            {
                "id": s.id,
                "site_id": s.site_id,
                "line_id": s.line_id,
                "shift_name": s.shift_name,
                "start_time": s.start_time,
                "end_time": s.end_time,
                "lead_name": s.lead_name,
                "on_shift_technicians": s.on_shift_technicians_json,
                "qualifications": s.qualifications_json,
                "active_workflow_ids": s.active_workflow_ids_json,
                "is_current": s.is_current,
            }
            for s in shifts
        ],
        "production_orders": [
            {
                "id": o.id,
                "order_no": o.order_no,
                "line_id": o.line_id,
                "product_name": o.product_name,
                "target_qty": o.target_qty,
                "completed_qty": o.completed_qty,
                "downtime_cost_per_hour": o.downtime_cost_per_hour,
                "status": o.status,
                "priority": o.priority,
                "asset_ids": o.asset_ids_json,
                "due_at": o.due_at.isoformat() if o.due_at else None,
            }
            for o in orders
        ],
    }


@router.post("/twins/process", status_code=201)
def create_process_record(
    body: ProcessCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not ctx.org_id or db.get(Organisation, ctx.org_id) is None:
        raise HTTPException(
            status_code=400,
            detail="Complete organisation onboarding before creating process records.",
        )
    existing_line = db.scalar(
        select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.node_type == "line").limit(1)
    )
    if body.record_type == "production_order":
        d = body.data
        po = ProductionOrder(
            id=new_id("po"),
            org_id=ctx.org_id,
            order_no=d.get("order_no", new_id("PO")),
            line_id=d.get("line_id") or (existing_line.id if existing_line else ""),
            product_name=d.get("product_name", "New Production Batch"),
            target_qty=int(d.get("target_qty", 100)),
            completed_qty=int(d.get("completed_qty", 0)),
            downtime_cost_per_hour=float(d.get("downtime_cost_per_hour", 120000.0)),
            priority=d.get("priority", "high"),
            asset_ids_json=list(d.get("asset_ids", [])),
        )
        db.add(po)
        db.commit()
        return {"id": po.id, "order_no": po.order_no, "record_type": "production_order"}
    if body.record_type == "shift_schedule":
        d = body.data
        s = ShiftSchedule(
            id=new_id("shift"),
            org_id=ctx.org_id,
            site_id=d.get("site_id") or (existing_line.site_id if existing_line else ""),
            line_id=d.get("line_id") or (existing_line.id if existing_line else ""),
            shift_name=d.get("shift_name", "Shift C"),
            start_time=d.get("start_time", "22:00"),
            end_time=d.get("end_time", "06:00"),
            lead_name=d.get("lead_name", ctx.name),
            on_shift_technicians_json=list(d.get("on_shift_technicians", [])),
            qualifications_json=list(d.get("qualifications", [])),
            is_current=bool(d.get("is_current", False)),
        )
        db.add(s)
        db.commit()
        return {"id": s.id, "shift_name": s.shift_name, "record_type": "shift_schedule"}
    raise HTTPException(status_code=422, detail="record_type must be 'production_order' or 'shift_schedule'.")


# =====================================================================
# Workflows: Simulation, Approval (No Self-Approval), Activation, Rollback
# =====================================================================

def _serialize_wf(wf: EnterpriseWorkflow, versions: list[WorkflowVersion] | None = None) -> dict[str, Any]:
    return {
        "id": wf.id,
        "org_id": wf.org_id,
        "name": wf.name,
        "description": wf.description,
        "asset_id": wf.asset_id,
        "language_code": wf.language_code,
        "status": wf.status,
        "current_version": wf.current_version,
        "active_version": wf.active_version,
        "created_by": wf.created_by,
        "approved_by": wf.approved_by,
        "approved_at": wf.approved_at.isoformat() if wf.approved_at else None,
        "graph": wf.graph_json,
        "rule_spec": wf.rule_spec_json,
        "last_simulation": wf.last_simulation_json,
        "versions": [
            {
                "version": v.version,
                "status": v.status,
                "created_by": v.created_by,
                "approved_by": v.approved_by,
                "change_note": v.change_note,
                "created_at": v.created_at.isoformat() if v.created_at else None,
            }
            for v in (versions or [])
        ],
    }


@router.get("/workflows")
def list_workflows(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    wfs = list(db.scalars(select(EnterpriseWorkflow).where(EnterpriseWorkflow.org_id == ctx.org_id).order_by(desc(EnterpriseWorkflow.updated_at))).all())
    versions_by_wf: dict[str, list[WorkflowVersion]] = {}
    for v in db.scalars(select(WorkflowVersion).where(WorkflowVersion.org_id == ctx.org_id)).all():
        versions_by_wf.setdefault(v.workflow_id, []).append(v)
    return {
        "org_id": ctx.org_id,
        "workflows": [_serialize_wf(w, sorted(versions_by_wf.get(w.id, []), key=lambda x: x.version, reverse=True)) for w in wfs],
    }


@router.post("/workflows", status_code=201)
def create_workflow(
    body: WorkflowCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    assert_safety_invariants(body.rule_spec)
    wf = EnterpriseWorkflow(
        id=new_id("wf"),
        org_id=ctx.org_id,
        name=body.name,
        description=body.description,
        asset_id=body.asset_id,
        language_code=body.language_code,
        status="draft",
        current_version=1,
        created_by=ctx.user_id,
        graph_json=body.graph,
        rule_spec_json={**body.rule_spec, "plc_write": False},
    )
    db.add(wf)
    db.flush()
    db.add(
        WorkflowVersion(
            id=f"wfv-{wf.id}-1",
            org_id=ctx.org_id,
            workflow_id=wf.id,
            version=1,
            status="draft",
            graph_json=wf.graph_json,
            rule_spec_json=wf.rule_spec_json,
            created_by=ctx.user_id,
            change_note="Initial draft created.",
        )
    )
    record_audit(db, ctx, ctx.org_id, "workflow.created", "workflow", wf.id)
    db.commit()
    db.refresh(wf)
    return _serialize_wf(wf)


@router.post("/workflows/{workflow_id}/simulate")
def simulate_workflow(
    workflow_id: str,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    wf = db.scalar(select(EnterpriseWorkflow).where(EnterpriseWorkflow.org_id == ctx.org_id, EnterpriseWorkflow.id == workflow_id))
    if wf is None:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if wf.id.startswith("monitor-"):
        raise HTTPException(409, "Live monitors use immutable replayed versions.")
    rule = wf.rule_spec_json or {}
    from app.enterprise.live import replay
    import math
    try:
        threshold = float(rule["threshold"])
        duration = int(rule["duration_seconds"])
        operator = rule.get("operator", "above")
        if not math.isfinite(threshold) or not 1 <= duration <= 86400 or operator not in {"above", "below"}:
            raise ValueError
    except (KeyError, TypeError, ValueError, OverflowError):
        raise HTTPException(422, "Supply a finite threshold, direction and valid duration.") from None
    sim = replay(dict(threshold=threshold, duration_seconds=duration, operator=operator), [])
    sim.update({
        "threshold": threshold,
        "duration_seconds": duration,
        "scenarios": {
            "brief_spike": {"triggered": bool(sim["brief"])},
            "sustained_breach": {"triggered": bool(sim["sustained"])},
            "sensor_gap": {"triggered": bool(sim["gap"])},
        },
        "plc_write_attempted": False,
    })
    wf.last_simulation_json = sim
    wf.status = "pending_approval" if wf.status == "draft" else wf.status
    record_audit(db, ctx, ctx.org_id, "workflow.simulated", "workflow", wf.id, details={"passed": sim["passed"]})
    db.commit()
    return {"workflow_id": wf.id, "status": wf.status, "simulation": sim}


@router.post("/workflows/{workflow_id}/approve")
def approve_workflow(
    workflow_id: str,
    body: WorkflowApproveIn,
    ctx: EnterpriseContext = Depends(require_permission("workflows:approve")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    wf = db.scalar(select(EnterpriseWorkflow).where(EnterpriseWorkflow.org_id == ctx.org_id, EnterpriseWorkflow.id == workflow_id))
    if wf is None:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if wf.id.startswith("monitor-"):
        version = db.scalar(select(WorkflowVersion).where(WorkflowVersion.workflow_id == wf.id,
                            WorkflowVersion.version == wf.current_version))
        if not version or version.rule_spec_json != wf.rule_spec_json or not (version.simulation_json or {}).get("passed"):
            raise HTTPException(409, "Replay the exact version before review.")
        if wf.status != "pending_approval":
            raise HTTPException(409, "Monitor is not awaiting review.")
    sim_passed = bool((wf.last_simulation_json or {}).get("passed", False))
    check_approval_policy(
        db=db,
        org_id=ctx.org_id,
        resource_type="workflow",
        approver_id=ctx.user_id,
        approver_role=ctx.role,
        author_id=wf.created_by,
        simulation_passed=sim_passed,
    )
    wf.status = "approved"
    wf.approved_by = ctx.user_id
    wf.approved_at = utcnow()
    ver = db.scalar(select(WorkflowVersion).where(WorkflowVersion.workflow_id == wf.id, WorkflowVersion.version == wf.current_version))
    if ver is not None:
        ver.status = "approved"
        ver.approved_by = ctx.user_id
    record_audit(db, ctx, ctx.org_id, "workflow.approved", "workflow", wf.id, details={"note": body.note})
    db.commit()
    return _serialize_wf(wf)


@router.post("/workflows/{workflow_id}/activate")
def activate_workflow(
    workflow_id: str,
    ctx: EnterpriseContext = Depends(require_permission("workflows:approve")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    wf = db.scalar(select(EnterpriseWorkflow).where(EnterpriseWorkflow.org_id == ctx.org_id, EnterpriseWorkflow.id == workflow_id))
    if wf is None:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if wf.id.startswith("monitor-"):
        version = db.scalar(select(WorkflowVersion).where(WorkflowVersion.workflow_id == wf.id,
                            WorkflowVersion.version == wf.current_version))
        if not version or version.rule_spec_json != wf.rule_spec_json or not (version.simulation_json or {}).get("passed"):
            raise HTTPException(409, "Replay the exact version before review.")
    if wf.status != "approved" or not wf.approved_by:
        raise HTTPException(status_code=409, detail="Workflow must be independently approved before activation.")
    wf.status = "active"
    wf.active_version = wf.current_version
    record_audit(db, ctx, ctx.org_id, "workflow.activated", "workflow", wf.id)
    db.commit()
    return _serialize_wf(wf)


@router.post("/workflows/{workflow_id}/rollback")
def rollback_workflow(
    workflow_id: str,
    body: WorkflowRollbackIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    wf = db.scalar(select(EnterpriseWorkflow).where(EnterpriseWorkflow.org_id == ctx.org_id, EnterpriseWorkflow.id == workflow_id))
    if wf is None:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if wf.id.startswith("monitor-"):
        raise HTTPException(409, "Live monitors use immutable replayed versions.")
    target = db.scalar(
        select(WorkflowVersion).where(WorkflowVersion.workflow_id == wf.id, WorkflowVersion.version == body.version)
    )
    if target is None:
        raise HTTPException(status_code=404, detail=f"Version {body.version} not found.")
    wf.graph_json = target.graph_json
    wf.rule_spec_json = target.rule_spec_json
    wf.active_version = target.version
    wf.status = "active" if target.approved_by else "draft"
    record_audit(db, ctx, ctx.org_id, "workflow.rollback", "workflow", wf.id, details={"to_version": body.version})
    db.commit()
    return _serialize_wf(wf)


# =====================================================================
# Incidents, Handovers, Inventory & SAP S/4HANA Integration
# =====================================================================

@router.get("/incidents")
def list_incidents(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = list(
        db.scalars(
            select(EnterpriseIncident)
            .where(EnterpriseIncident.org_id == ctx.org_id)
            .order_by(desc(EnterpriseIncident.created_at))
        ).all()
    )
    return {
        "org_id": ctx.org_id,
        "incidents": [
            {
                "id": i.id,
                "asset_id": i.asset_id,
                "title": i.title,
                "description": i.description,
                "severity": i.severity,
                "status": i.status,
                "signal_name": i.signal_name,
                "peak_value": i.peak_value,
                "assigned_to": i.assigned_to,
                "shift_name": i.shift_name,
                "sap_notification_id": i.sap_notification_id,
                "evidence": i.evidence_json,
                "blast_radius": i.blast_radius_json,
                "acknowledged_by": i.acknowledged_by,
                "resolved_by": i.resolved_by,
                "created_at": i.created_at.isoformat() if i.created_at else None,
            }
            for i in rows
        ],
    }


@router.post("/incidents", status_code=201)
def create_incident(
    body: IncidentCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    impact = compute_blast_radius(db, ctx.org_id, body.asset_id)
    inc = EnterpriseIncident(
        id=new_id("inc"),
        org_id=ctx.org_id,
        asset_id=body.asset_id,
        title=body.title,
        description=body.description,
        severity=body.severity,
        status="open",
        signal_name=body.signal_name,
        peak_value=body.peak_value,
        assigned_to=body.assigned_to,
        shift_name=body.shift_name,
        blast_radius_json={
            "downstream_count": len(impact["downstream_assets"]),
            "downtime_cost_per_hour_inr": impact["downtime_cost_per_hour_inr"],
            "risk_score": impact["risk_score"],
        },
    )
    db.add(inc)
    record_audit(db, ctx, ctx.org_id, "incident.created", "incident", inc.id)
    db.commit()
    return {"id": inc.id, "status": inc.status, "blast_radius": inc.blast_radius_json}


@router.patch("/incidents/{incident_id}")
def update_incident(
    incident_id: str,
    body: IncidentPatchIn,
    ctx: EnterpriseContext = Depends(require_permission("incidents:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    inc = db.scalar(
        select(EnterpriseIncident).where(EnterpriseIncident.org_id == ctx.org_id, EnterpriseIncident.id == incident_id)
    )
    if inc is None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    if body.status:
        if inc.evidence_json and inc.evidence_json[0].get("workflow_id", "").startswith("monitor-"):
            allowed = {"open": "acknowledged", "acknowledged": "resolved"}
            if allowed.get(inc.status) != body.status:
                raise HTTPException(409, "Acknowledge an open incident before resolving it.")
        inc.status = body.status
        if body.status == "acknowledged":
            inc.acknowledged_by = ctx.name
        elif body.status == "resolved":
            inc.resolved_by = ctx.name
    if body.assigned_to is not None:
        inc.assigned_to = body.assigned_to
    if body.severity is not None:
        inc.severity = body.severity
    record_audit(db, ctx, ctx.org_id, "incident.updated", "incident", inc.id, details={"status": inc.status})
    db.commit()
    return {"id": inc.id, "status": inc.status, "assigned_to": inc.assigned_to}


@router.get("/handovers")
def list_handovers(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    rows = list(
        db.scalars(
            select(EnterpriseHandover)
            .where(EnterpriseHandover.org_id == ctx.org_id)
            .order_by(desc(EnterpriseHandover.created_at))
        ).all()
    )
    return {
        "org_id": ctx.org_id,
        "handovers": [
            {
                "id": h.id,
                "site_id": h.site_id,
                "line_id": h.line_id,
                "from_shift": h.from_shift,
                "to_shift": h.to_shift,
                "outgoing_lead": h.outgoing_lead,
                "incoming_lead": h.incoming_lead,
                "language_code": h.language_code,
                "summary": h.summary,
                "audio_base64": h.audio_base64,
                "incident_ids": h.incident_ids_json,
                "open_risks": [c["risk"] for c in h.citations_json if isinstance(c, dict) and "risk" in c],
                "citations": h.citations_json,
                "created_at": h.created_at.isoformat() if h.created_at else None,
            }
            for h in rows
        ],
    }


@router.post("/handovers", status_code=201)
def create_handover(
    body: HandoverCreateIn,
    ctx: EnterpriseContext = Depends(require_permission("handovers:create")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not body.from_shift.strip() or not body.to_shift.strip() or body.from_shift.strip() == body.to_shift.strip():
        raise HTTPException(422, "Choose two distinct shifts.")
    sites = set(db.scalars(select(KGNode.site_id).where(KGNode.org_id == ctx.org_id, KGNode.node_type == "site")))
    site = body.site_id or (next(iter(sites)) if len(sites) == 1 else None)
    if not site or site not in sites:
        raise HTTPException(422, "Select a site in this workspace.")
    query = select(EnterpriseIncident).join(KGNode, KGNode.id == EnterpriseIncident.asset_id).where(
        EnterpriseIncident.org_id == ctx.org_id, KGNode.org_id == ctx.org_id, KGNode.site_id == site,
        EnterpriseIncident.status.in_(["open", "acknowledged"]))
    if body.line_id:
        query = query.where(KGNode.line_id == body.line_id)
    pending = db.scalars(query.order_by(EnterpriseIncident.created_at)).all()
    snapshot = [{"id": inc.id, "risk": f"{inc.title} ({inc.status}) | {inc.assigned_to}"} for inc in pending]
    ho = EnterpriseHandover(
        id=new_id("ho"),
        org_id=ctx.org_id,
        site_id=site,
        line_id=body.line_id,
        from_shift=body.from_shift,
        to_shift=body.to_shift,
        outgoing_lead=body.outgoing_lead or ctx.name,
        incoming_lead=body.incoming_lead or "",
        language_code=body.language_code,
        summary=body.summary,
        audio_base64=body.audio_base64,
        incident_ids_json=[i.id for i in pending],
        citations_json=[*body.citations, *snapshot],
    )
    db.add(ho)
    record_audit(db, ctx, ctx.org_id, "handover.created", "handover", ho.id)
    db.commit()
    return {"id": ho.id, "from_shift": ho.from_shift, "to_shift": ho.to_shift}


@router.get("/inventory")
def list_inventory(
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    parts = list(db.scalars(select(SparePart).where(SparePart.org_id == ctx.org_id)).all())
    notes = list(
        db.scalars(
            select(SAPNotification)
            .where(SAPNotification.org_id == ctx.org_id)
            .order_by(desc(SAPNotification.created_at))
            .limit(30)
        ).all()
    )
    return {
        "org_id": ctx.org_id,
        "parts": [
            {
                "id": p.id,
                "sku": p.sku,
                "name": p.name,
                "category": p.category,
                "quantity_on_hand": p.quantity_on_hand,
                "reorder_point": p.reorder_point,
                "lead_time_days": p.lead_time_days,
                "unit_cost_inr": p.unit_cost_inr,
                "sap_material_no": p.sap_material_no,
                "compatible_assets": p.compatible_assets_json,
                "readiness": (
                    "out_of_stock"
                    if p.quantity_on_hand <= 0
                    else "low_stock"
                    if p.quantity_on_hand <= p.reorder_point
                    else "in_stock"
                ),
                "last_sap_sync_at": p.last_sap_sync_at.isoformat() if p.last_sap_sync_at else None,
            }
            for p in parts
        ],
        "sap_notifications": [
            {
                "id": n.id,
                "external_id": n.external_id,
                "asset_id": n.asset_id,
                "priority": n.priority,
                "title": n.title,
                "status": n.status,
                "sync_status": n.sync_status,
                "source": n.source,
                "created_at": n.created_at.isoformat() if n.created_at else None,
            }
            for n in notes
        ],
    }


@router.post("/inventory", status_code=201)
def create_spare_part(
    body: SparePartCreateIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    part = SparePart(
        id=new_id("part"),
        org_id=ctx.org_id,
        sku=body.sku,
        name=body.name,
        category=body.category,
        quantity_on_hand=body.quantity_on_hand,
        reorder_point=body.reorder_point,
        lead_time_days=body.lead_time_days,
        unit_cost_inr=body.unit_cost_inr,
        sap_material_no=body.sap_material_no,
        compatible_assets_json=body.compatible_assets,
    )
    db.add(part)
    db.commit()
    return {"id": part.id, "sku": part.sku}


@router.post("/inventory/check-sap")
def check_sap_stock(
    body: SAPCheckIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return fetch_sap_material_stock(db, ctx.org_id, body.material_nos)


@router.post("/sap/notifications", status_code=201)
def create_sap_notification(
    body: SAPNotificationIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    result = submit_sap_notification(
        db=db,
        org_id=ctx.org_id,
        asset_id=body.asset_id,
        title=body.title,
        description=body.description,
        notification_type=body.notification_type,
        priority=body.priority,
        idempotency_key=body.idempotency_key,
        source=f"user:{ctx.user_id}",
        dispatch_to_sap=body.dispatch_to_sap,
    )
    record_audit(db, ctx, ctx.org_id, "sap.notification_created", "sap_notification", result["id"])
    db.commit()
    return result


# =====================================================================
# Multimodal Image/Text -> 3D Digital Twin Synthesis & Materialization
# =====================================================================

def _fallback_geometry_spec(archetype: str, label: str) -> dict[str, Any]:
    """Deterministic multi-part 3D assembly spec matching Three.js DynamicMeshBuilder."""
    arch = archetype.lower()
    if arch in {"reactor", "furnace", "turbine"}:
        primitives = [
            {"id": "base", "name": "Skid Plinth", "shape": "box", "dimensions": [2.8, 0.35, 2.8], "position": [0, 0.175, 0], "rotation": [0, 0, 0], "material": "cast_iron", "animation": "none"},
            {"id": "vessel", "name": "Primary Vessel", "shape": "cylinder", "dimensions": [0.95, 0.95, 2.5], "position": [0, 1.6, 0], "rotation": [0, 0, 0], "material": "steel_brushed", "animation": "none"},
            {"id": "jacket", "name": "Thermal Jacket", "shape": "torus", "dimensions": [0.98, 0.1, 16], "position": [0, 1.5, 0], "rotation": [1.5708, 0, 0], "material": "copper_coil", "animation": "none"},
            {"id": "dome", "name": "Top Dome", "shape": "sphere", "dimensions": [0.95, 0.65, 0.95], "position": [0, 2.85, 0], "rotation": [0, 0, 0], "material": "steel_brushed", "animation": "none"},
            {"id": "impeller", "name": "Agitator Shaft", "shape": "cylinder", "dimensions": [0.12, 0.12, 1.0], "position": [0, 3.35, 0], "rotation": [0, 0, 0], "material": "enamel_industrial", "animation": "rotate_y"},
            {"id": "sight", "name": "Sight Glass Port", "shape": "cylinder", "dimensions": [0.22, 0.22, 0.28], "position": [0, 1.9, 0.92], "rotation": [1.5708, 0, 0], "material": "glass", "animation": "none"},
            {"id": "beacon", "name": "Status Beacon", "shape": "sphere", "dimensions": [0.16, 0.16, 0.16], "position": [0.9, 3.25, 0.6], "rotation": [0, 0, 0], "material": "emissive_beacon", "animation": "pulse_emissive"},
        ]
        bbox = [2.8, 3.9, 2.8]
    elif arch in {"cnc", "robot", "loom"}:
        primitives = [
            {"id": "bed", "name": "Machined Bed", "shape": "box", "dimensions": [3.0, 0.6, 2.2], "position": [0, 0.3, 0], "rotation": [0, 0, 0], "material": "cast_iron", "animation": "none"},
            {"id": "housing", "name": "Enclosure Body", "shape": "box", "dimensions": [2.6, 1.9, 1.9], "position": [0, 1.55, 0], "rotation": [0, 0, 0], "material": "enamel_industrial", "animation": "none"},
            {"id": "window", "name": "Safety Guard Glass", "shape": "box", "dimensions": [1.8, 1.1, 0.08], "position": [0, 1.65, 0.96], "rotation": [0, 0, 0], "material": "glass", "animation": "none"},
            {"id": "spindle", "name": "High-Speed Spindle", "shape": "cylinder", "dimensions": [0.18, 0.14, 0.9], "position": [0, 1.75, 0.1], "rotation": [0, 0, 0], "material": "steel_brushed", "animation": "rotate_y"},
            {"id": "console", "name": "Control Console", "shape": "box", "dimensions": [0.55, 1.2, 0.35], "position": [1.55, 1.35, 0.7], "rotation": [0, -0.35, 0], "material": "safety_accent", "animation": "none"},
            {"id": "cooler", "name": "Cooling Fan Rotor", "shape": "cylinder", "dimensions": [0.32, 0.32, 0.2], "position": [-1.35, 1.85, 0], "rotation": [0, 0, 1.5708], "material": "copper_coil", "animation": "rotate_z"},
            {"id": "beacon", "name": "Andon Tower Beacon", "shape": "cylinder", "dimensions": [0.11, 0.11, 0.36], "position": [1.1, 2.7, 0.6], "rotation": [0, 0, 0], "material": "emissive_beacon", "animation": "pulse_emissive"},
        ]
        bbox = [3.6, 2.9, 2.2]
    else:
        # Press / Conveyor / General industrial assembly (8 named primitives)
        primitives = [
            {"id": "plinth", "name": "Bolted Base Plinth", "shape": "box", "dimensions": [3.2, 0.45, 2.4], "position": [0, 0.225, 0], "rotation": [0, 0, 0], "material": "cast_iron", "animation": "none"},
            {"id": "col_l", "name": "Left Tie Column", "shape": "box", "dimensions": [0.45, 3.0, 0.55], "position": [-1.15, 1.95, 0], "rotation": [0, 0, 0], "material": "enamel_industrial", "animation": "none"},
            {"id": "col_r", "name": "Right Tie Column", "shape": "box", "dimensions": [0.45, 3.0, 0.55], "position": [1.15, 1.95, 0], "rotation": [0, 0, 0], "material": "enamel_industrial", "animation": "none"},
            {"id": "crown", "name": "Hydraulic Crown", "shape": "box", "dimensions": [3.0, 0.75, 1.9], "position": [0, 3.55, 0], "rotation": [0, 0, 0], "material": "cast_iron", "animation": "none"},
            {"id": "ram", "name": "Reciprocating Ram", "shape": "cylinder", "dimensions": [0.38, 0.38, 1.25], "position": [0, 2.25, 0], "rotation": [0, 0, 0], "material": "steel_brushed", "animation": "reciprocate_y"},
            {"id": "guard", "name": "Light Curtain Frame", "shape": "box", "dimensions": [1.85, 0.14, 0.2], "position": [0, 1.25, 1.05], "rotation": [0, 0, 0], "material": "safety_accent", "animation": "none"},
            {"id": "belt", "name": "Outfeed Belt Deck", "shape": "box", "dimensions": [1.6, 0.18, 1.4], "position": [0, 0.58, 0.9], "rotation": [0, 0, 0], "material": "rubber_conveyor", "animation": "conveyor_scroll"},
            {"id": "beacon", "name": "Status Beacon", "shape": "sphere", "dimensions": [0.16, 0.16, 0.16], "position": [1.25, 4.1, 0.65], "rotation": [0, 0, 0], "material": "emissive_beacon", "animation": "pulse_emissive"},
        ]
        bbox = [3.2, 4.3, 2.6]

    return {
        "name": label,
        "archetype": arch,
        "primitives": primitives,
        "sensor_pins": [
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Bearing Vibration", "position": [0.55, 2.2, 0.65]},
            {"signal_name": "temperature_c", "unit": "C", "label": "Housing Temperature", "position": [-0.55, 1.8, 0.72]},
            {"signal_name": "pressure_bar", "unit": "bar", "label": "Hydraulic/Line Pressure", "position": [0.0, 3.1, 0.85]},
        ],
        "bounding_box": bbox,
    }


def _fallback_synthesize(body: TwinSynthesizeIn) -> dict[str, Any]:
    desc_text = (body.description or body.image_filename or "Hydraulic Stamping Press").strip()
    lower = desc_text.lower()
    if any(k in lower for k in ("reactor", "bio", "ferment", "pharma", "jacket")):
        archetype = "reactor"
        proto = "opc_ua"
    elif any(k in lower for k in ("cnc", "mill", "lathe", "spindle")):
        archetype = "cnc"
        proto = "mtconnect"
    elif any(k in lower for k in ("robot", "weld", "arm", "kuka")):
        archetype = "robot"
        proto = "opc_ua"
    elif any(k in lower for k in ("furnace", "oven", "kiln", "heat")):
        archetype = "furnace"
        proto = "modbus_rtu"
    elif any(k in lower for k in ("turbine", "generator", "steam")):
        archetype = "turbine"
        proto = "modbus_tcp"
    elif any(k in lower for k in ("loom", "textile", "mesh")):
        archetype = "loom"
        proto = "s7"
    else:
        archetype = "press"
        proto = "modbus_tcp"

    clean_name = desc_text[:48].strip().title() if body.description else f"Synthesized {archetype.title()} Unit"
    code = f"m-syn-{archetype}-{abs(hash(desc_text)) % 900 + 100}"
    spec = _fallback_geometry_spec(archetype, clean_name)

    return {
        "provider": "sarvam_mock_fallback",
        "language": body.language,
        "industry": body.industry,
        "limits_pending_engineer_approval": True,
        "plc_write_forbidden": True,
        "image_received": bool(body.image_base64),
        "machines": [
            {
                "asset_code": code,
                "name": clean_name,
                "industry": body.industry,
                "archetype": archetype,
                "floor_position": [6.0, -4.0],
                "geometry_spec": spec,
                "recommended_signals": [
                    {"name": "vibration_mm_s", "unit": "mm/s", "normal_range": [1.5, 3.2], "proposed_limit": 4.5, "limit_status": "pending_engineer_approval"},
                    {"name": "temperature_c", "unit": "C", "normal_range": [40.0, 62.0], "proposed_limit": 75.0, "limit_status": "pending_engineer_approval"},
                    {"name": "pressure_bar", "unit": "bar", "normal_range": [5.0, 7.2], "proposed_limit": 8.5, "limit_status": "pending_engineer_approval"},
                ],
                "connector_hint": {
                    "protocol": proto,
                    "endpoint_hint": "127.0.0.1:5020" if proto == "modbus_tcp" else "opc.tcp://127.0.0.1:4840",
                    "read_only": True,
                    "register_or_node_map": {"vibration_mm_s": "HR_40001", "temperature_c": "HR_40003", "pressure_bar": "HR_40005"},
                },
                "kg_links": {
                    "dependencies": [],
                    "spare_parts": ["SKF-6205-2RS"],
                    "matched_lessons": ["Apply LOTO SOP before inspecting moving assemblies."],
                },
            }
        ],
        "governance": {
            "limits_pending_engineer_approval": True,
            "plc_write_forbidden": True,
            "requires_human_review": True,
        },
    }


@router.post("/twins/synthesize")
async def synthesize_twin(
    body: TwinSynthesizeIn,
    ctx: EnterpriseContext = Depends(require_permission("twins:write")),
) -> dict[str, Any]:
    if not body.description.strip() and not body.image_base64:
        raise HTTPException(status_code=422, detail="Provide a text description and/or an image to synthesize a 3D twin.")
    if len(body.description)>4000 or len(body.image_base64 or "")>5600000:
        raise HTTPException(413, "Use a shorter description or a photo under 4 MB.")
    if ctx.auth_method == "public_demo":
        if not body.description.strip():
            raise HTTPException(422, "Enter a short machine description for sandbox geometry.")
        return _fallback_synthesize(body.model_copy(update={"image_base64": None}))
    try:
        reference = await resolve_cnc_model(body.description, body.image_base64)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    except (httpx.HTTPError, KeyError, IndexError, TypeError):
        raise HTTPException(502, "Nameplate lookup failed. Enter the manufacturer and model as text.") from None
    if reference:
        result = _fallback_synthesize(body.model_copy(update={"description": "Haas VF-2 CNC mill"}))
        machine = result["machines"][0]
        machine["name"] = reference["model"]
        machine["connector_hint"] = {"protocol": "unbound", "read_only": True}
        machine["geometry_spec"]["reference"] = reference
        result["provider"] = "manufacturer_reference"
        return result
    try:
        async with httpx.AsyncClient(timeout=62.0) as client:
            resp = await client.post(
                f"{AGENT_SERVICE_URL()}/ai/twin/synthesize",
                json=body.model_dump(),
            )
            if resp.status_code == 200:
                payload = resp.json()
                if ctx.mode != "local_dev" and payload.get("provider") != "sarvam_live":
                    raise HTTPException(503, "Live geometry generation is unavailable. Check the Sarvam configuration.")
                payload.setdefault("limits_pending_engineer_approval", True)
                payload.setdefault("plc_write_forbidden", True)
                return payload
            if resp.status_code == 422:
                raise HTTPException(422, "No usable geometry. Try a clearer photo or description.")
    except httpx.HTTPError:
        pass
    if ctx.mode=="local_dev" and os.getenv("KRIYANT_WORKSTATION")!="1":
        return _fallback_synthesize(body)
    raise HTTPException(503, "3D service unavailable. Check your agent connection and Sarvam access.")


@router.post("/twins/materialize", status_code=201)
def materialize_twins(
    body: TwinMaterializeIn,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not (ctx.has_permission("twins:write") or ctx.has_permission("graph:write") or ctx.has_permission("*")):
        raise HTTPException(status_code=403, detail=f"Role '{ctx.role}' lacks permission 'twins:write'.")
    if not body.machines:
        raise HTTPException(status_code=422, detail="No synthesized machines provided to materialize.")

    # Approving engineering limits requires explicit engineer/admin permission
    can_approve_limits = body.approve_limits and (
        ctx.has_permission("workflows:approve") or ctx.has_permission("governance:write") or ctx.has_permission("*")
    )
    if body.approve_limits and not can_approve_limits:
        raise HTTPException(
            status_code=403,
            detail="Safety invariant 'ai_cannot_invent_limits': role cannot approve operating limits.",
        )

    if not ctx.org_id or db.get(Organisation, ctx.org_id) is None:
        raise HTTPException(
            status_code=400,
            detail="Complete organisation onboarding before materializing 3D twins into a factory floor.",
        )

    if body.target_asset_id:
        from app.enterprise.live import Feed
        node = db.get(KGNode, body.target_asset_id)
        if not node or node.org_id != ctx.org_id or not db.get(Feed, node.id):
            raise HTTPException(404, "Connected asset not found.")
        if len(body.machines) != 1:
            raise HTTPException(422, "Choose a single 3D model.")
        import math
        geom = body.machines[0].get("geometry_spec") or {}
        parts = geom.get("primitives") if isinstance(geom,dict) else None
        if not isinstance(parts,list) or not 2 <= len(parts) <= 24:
            raise HTTPException(422, "Invalid model.")
        for part in parts:
            if not isinstance(part,dict) or part.get("shape") not in ("box", "cylinder"):
                raise HTTPException(422, "Unsupported geometry.")
            for field in ("position","dimensions","rotation"):
                vector = part.get(field)
                if (not isinstance(vector,list) or len(vector)!=3 or
                        any(type(n) not in (float,int) or not math.isfinite(n) or abs(n)>10
                            or (field=="dimensions" and n<=0) for n in vector)):
                    raise HTTPException(422, "Invalid geometry.")
        node.geometry_spec = {**geom, "sensor_pins":[]}
        record_audit(db,ctx,ctx.org_id,"geometry.attached","asset",node.id,
                     details={"part_count":len(parts)})
        db.commit()
        return {"machines":[serialize_node(node)], "message":"3D model attached to the existing twin."}

    existing_line = None
    if body.line_id:
        existing_line = db.scalar(select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.id == body.line_id))
    if existing_line is None:
        existing_line = db.scalar(select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.node_type == "line").limit(1))
    line_id = existing_line.id if existing_line else (body.line_id or "")
    site_id = body.site_id or (existing_line.site_id if existing_line else "")

    created: list[dict[str, Any]] = []
    for idx, machine in enumerate(body.machines):
        assert_safety_invariants(machine)
        conn_hint = machine.get("connector_hint") or {}
        assert_safety_invariants(conn_hint)

        raw_code = str(machine.get("asset_code") or f"m-syn-{new_id('a')[-6:]}").strip()
        asset_id = raw_code if db.get(KGNode, raw_code) is None else f"{raw_code}-{new_id('x')[-4:]}"
        floor_pos = machine.get("floor_position") or [idx * 4.0, 0.0]
        pos_x = float(floor_pos[0]) if len(floor_pos) >= 1 else 0.0
        pos_z = float(floor_pos[1]) if len(floor_pos) >= 2 else 0.0

        # Build limits map strictly honoring ai_cannot_invent_limits
        limits_map: dict[str, dict[str, Any]] = {}
        for sig in machine.get("recommended_signals") or []:
            sig_name = str(sig.get("name", "")).strip()
            if not sig_name:
                continue
            proposed = sig.get("proposed_limit")
            if can_approve_limits and proposed is not None:
                limits_map[sig_name] = {
                    "nominal": float((sig.get("normal_range") or [0, float(proposed) * 0.6])[0]),
                    "warning": float(proposed),
                    "critical": round(float(proposed) * 1.25, 2),
                    "status": "approved",
                    "approved_by": ctx.user_id,
                }
            else:
                limits_map[sig_name] = {
                    "proposed_warning": float(proposed) if proposed is not None else None,
                    "status": "pending_engineer_approval",
                }

        geom = machine.get("geometry_spec") or _fallback_geometry_spec(
            str(machine.get("archetype", "press")), str(machine.get("name", asset_id))
        )
        node = KGNode(
            id=asset_id,
            org_id=ctx.org_id,
            node_type="asset",
            label=str(machine.get("name", asset_id)),
            parent_id=line_id,
            site_id=site_id,
            line_id=line_id,
            archetype=str(machine.get("archetype", "press")),
            status="unknown",
            health_score=None,
            rul_hours=None,
            pos_x=pos_x,
            pos_y=0.0,
            pos_z=pos_z,
            geometry_spec=geom,
            properties_json={
                "industry": machine.get("industry", "automotive"),
                "protocol": conn_hint.get("protocol", "modbus_tcp"),
                "read_only": True,
                "limits": limits_map,
                "limits_pending_engineer_approval": not can_approve_limits,
                "synthesized": True,
                "connector_hint": conn_hint,
                "kg_links": machine.get("kg_links") or {},
            },
        )
        db.add(node)
        db.flush()

        # Connect into Knowledge Graph hierarchy
        if existing_line is not None:
            create_edge(db, ctx.org_id, existing_line.id, node.id, "contains")

        kg_links = machine.get("kg_links") or {}
        for dep_id in kg_links.get("dependencies") or []:
            dep_node = db.scalar(select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.id == str(dep_id)))
            if dep_node is not None:
                create_edge(db, ctx.org_id, dep_node.id, node.id, "feeds")
        for sku in kg_links.get("spare_parts") or []:
            part = db.scalar(select(SparePart).where(SparePart.org_id == ctx.org_id, SparePart.sku == str(sku)))
            if part is not None:
                compat = list(part.compatible_assets_json or [])
                if node.id not in compat:
                    compat.append(node.id)
                    part.compatible_assets_json = compat
                if db.get(KGNode, part.id) is not None:
                    create_edge(db, ctx.org_id, node.id, part.id, "requires_part")

        record_audit(
            db,
            ctx,
            ctx.org_id,
            "twin.materialized",
            "kg_node",
            node.id,
            details={
                "archetype": node.archetype,
                "limits_approved": can_approve_limits,
                "primitives_count": len(geom.get("primitives", [])),
                "change_note": body.change_note,
            },
        )
        created.append(serialize_node(node))

    db.commit()
    return {
        "org_id": ctx.org_id,
        "count": len(created),
        "limits_pending_engineer_approval": not can_approve_limits,
        "machines": created,
    }


# =====================================================================
# Proxy to Isolated Agent / AI Microservice (:8020) with graceful degradation
# =====================================================================

async def _proxy_ai_service(path: str, request: Request) -> Response:
    base = AGENT_SERVICE_URL()
    target = f"{base}/ai/{path.lstrip('/')}"
    raw_body = await request.body()
    headers = {"Content-Type": request.headers.get("content-type", "application/json")}
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.request(
                request.method,
                target,
                params=request.query_params,
                headers=headers,
                content=raw_body,
            )
            return Response(
                content=resp.content,
                status_code=resp.status_code,
                media_type=resp.headers.get("content-type", "application/json"),
            )
    except Exception as exc:
        from fastapi.responses import JSONResponse

        return JSONResponse(
            status_code=503,
            content={
                "degraded": True,
                "ai_service_online": False,
                "deterministic_monitoring_active": True,
                "endpoint": target,
                "detail": "AI Agent Service is currently offline. Deterministic monitoring, alerts, and Knowledge Graph remain fully operational.",
                "error": str(exc),
                "safety_invariants": SAFETY_INVARIANTS,
            },
        )


@router.get("/ai/{path:path}", operation_id="proxy_ai_service_get")
async def proxy_ai_service_get(
    path: str,
    request: Request,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
) -> Response:
    return await _proxy_ai_service(path, request)


@router.post("/ai/{path:path}", operation_id="proxy_ai_service_post")
async def proxy_ai_service_post(
    path: str,
    request: Request,
    ctx: EnterpriseContext = Depends(get_enterprise_context),
) -> Response:
    return await _proxy_ai_service(path, request)
