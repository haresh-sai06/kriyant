"""Comprehensive unit & integration tests for the Kriyant Enterprise Platform.

Covers:
- Multi-tenant isolation (Chennai Automotive vs Pune Pharma)
- Configurable data-driven RBAC & approval policies
- Non-overridable safety invariants (ai_cannot_self_approve, ai_cannot_invent_limits, plc_write_forbidden)
- Knowledge Graph CRUD & BFS/DFS blast-radius What-If analysis
- Idempotent telemetry batch ingest, deterministic drift/RUL & proactive draft SAP ticket
- Workflow simulation, independent approval, activation, rollback, no-self-approval
- Multimodal Image/Text -> 3D Digital Twin synthesis (fallback schema) & materialization
- Enterprise Operations CLI commands, RBAC blocking, and OS shell prohibition
- Mock SAP S/4HANA OData endpoints
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.enterprise.auth import create_jwt_token, EnterpriseContext
from app.enterprise.seed import seed_enterprise_data
from app.enterprise.terminal import execute_ops_cli_command
from app.main import app


@pytest.fixture()
def ent_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with TestingSession() as db:
        seed_enterprise_data(db)
        yield db


@pytest.fixture()
def ent_client(ent_session, monkeypatch):
    monkeypatch.setenv("KRIYANT_LOCAL_OPEN", "1")
    monkeypatch.delenv("RENDER", raising=False)
    monkeypatch.setenv("AGENT_SERVICE_URL", "http://127.0.0.1:19999")  # force fallback path
    monkeypatch.setenv("MOCK_ERP_URL", "http://127.0.0.1:19998")

    def override_get_db():
        yield ent_session

    app.dependency_overrides[get_db] = override_get_db
    try:
        client = TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000))
        yield client
    finally:
        app.dependency_overrides.clear()


def test_assistant_plans_separately_from_permission_checked_lesson_write(ent_client, monkeypatch):
    from types import SimpleNamespace

    from app.enterprise import router

    model = SimpleNamespace(settings=SimpleNamespace(has_live_sarvam_key=True))
    app.dependency_overrides[router.get_sarvam_client] = lambda: model
    monkeypatch.setattr(router, "plan_workspace_action", lambda *_: router.AssistantPlan(
        action="draft_lesson", target="experience", reply="Review the draft.",
        title="Bearing inspection", content="Inspect the demo bearing.",
    ))
    path = "/v1/enterprise/assistant"
    assert ent_client.post(f"{path}/plan", headers={"X-Dev-Role": "operator"},
                           json={"message": "Draft a bearing inspection lesson"}).status_code == 403
    plan = ent_client.post(f"{path}/plan", json={"message": "Draft a bearing inspection lesson"})
    assert plan.status_code == 200
    payload = {"title": plan.json()["title"], "content": plan.json()["content"]}
    assert ent_client.post(f"{path}/lessons", headers={"X-Dev-Role": "operator"}, json=payload).status_code == 403
    saved = ent_client.post(f"{path}/lessons", json=payload)
    assert saved.status_code == 201
    assert saved.json()["status"] == "pending_review"


def test_pdf_import_persists_document_ai_source_pages(ent_client, monkeypatch):
    from types import SimpleNamespace

    from app.enterprise import router

    async def parse(filename, content, language_code):
        assert (filename, content, language_code) == ("sop.pdf", b"%PDF-test", "en-IN")
        return {
            "provider": "sarvam_document_ai_live",
            "job_id": "job-test",
            "status": "completed",
            "pages": [{"page": 2, "text": "Inspect the bearing."}],
        }

    monkeypatch.setattr(router, "get_settings", lambda: SimpleNamespace(has_live_sarvam_key=True))
    monkeypatch.setattr(router, "parse_pdf", parse)
    endpoint = "/v1/enterprise/twins/experience"
    response = ent_client.post(f"{endpoint}/upload", files={"file": ("sop.pdf", b"%PDF-test", "application/pdf")})
    assert response.status_code == 201, response.text
    saved = response.json()
    assert saved["status"] == "pending_review"
    assert saved["content"] == "[Page 2]\nInspect the bearing."
    translation_url = f"{endpoint}/{saved['id']}/translate"
    assert ent_client.post(translation_url, json={"target_language": "hi-IN"}).status_code == 409
    assert ent_client.post(f"{endpoint}/{saved['id']}/review", json={"decision": "approved"}).status_code == 200
    monkeypatch.setattr(router.SarvamClient, "translate_lesson", lambda *_: "बेयरिंग की जाँच करें।")
    translated = ent_client.post(translation_url, json={"target_language": "hi-IN"})
    assert translated.status_code == 200
    assert translated.json()["provider"] == "sarvam_translate_live"
    records = ent_client.get(endpoint).json()["documents"]
    assert next(record for record in records if record["id"] == saved["id"])["extracted"] == saved["extracted"]


def test_multi_tenant_isolation_and_jwt_enterprise_mode(ent_client, monkeypatch):
    # Local dev can switch org via X-Org-Id
    ch_machines = ent_client.get("/v1/enterprise/twins/machines", headers={"X-Org-Id": "org-chennai-auto"}).json()["machines"]
    pu_machines = ent_client.get("/v1/enterprise/twins/machines", headers={"X-Org-Id": "org-pune-pharma"}).json()["machines"]
    ch_ids = {m["id"] for m in ch_machines}
    pu_ids = {m["id"] for m in pu_machines}
    assert "m-press-12" in ch_ids and "m-reactor-02" not in ch_ids
    assert "m-reactor-02" in pu_ids and "m-press-12" not in pu_ids

    # Enterprise mode enforces strict JWT org_id isolation
    monkeypatch.setenv("KRIYANT_LOCAL_OPEN", "0")
    unauth = ent_client.get("/v1/enterprise/twins/machines")
    assert unauth.status_code == 401

    pune_token = create_jwt_token(subject="user-pune", org_id="org-pune-pharma", role="engineer", name="Sneha")
    ok = ent_client.get("/v1/enterprise/twins/machines", headers={"Authorization": f"Bearer {pune_token}"})
    assert ok.status_code == 200
    assert {m["id"] for m in ok.json()["machines"]} == pu_ids

    spoof = ent_client.get(
        "/v1/enterprise/twins/machines",
        headers={"Authorization": f"Bearer {pune_token}", "X-Org-Id": "org-chennai-auto"},
    )
    assert spoof.status_code == 403


def test_configurable_rbac_and_safety_invariants(ent_client):
    # Operator lacks governance:write
    denied = ent_client.put(
        "/v1/enterprise/governance/roles",
        headers={"X-Dev-Role": "operator"},
        json={"roles": [{"role_key": "operator", "permissions": ["*"]}]},
    )
    assert denied.status_code == 403

    # Even org_admin cannot disable immutable platform safety invariants
    bad_pol = ent_client.put(
        "/v1/enterprise/governance/policies",
        headers={"X-Dev-Role": "org_admin"},
        json={"policies": [{"policy_key": "workflow_activation", "prevent_self_approval": False}]},
    )
    assert bad_pol.status_code == 403

    bad_conn = ent_client.post(
        "/v1/enterprise/connectors",
        headers={"X-Dev-Role": "org_admin"},
        json={"name": "Unsafe PLC Write", "protocol": "modbus_tcp", "endpoint": "127.0.0.1:5020", "read_only": False},
    )
    assert bad_conn.status_code == 403

    # Org admin can add custom data-driven role and use it immediately
    custom_role = ent_client.put(
        "/v1/enterprise/governance/roles",
        headers={"X-Dev-Role": "org_admin"},
        json={"roles": [{"role_key": "reliability_intern", "display_name": "Intern", "permissions": ["graph:read"]}]},
    )
    assert custom_role.status_code == 200
    sess = ent_client.get("/v1/enterprise/session", headers={"X-Dev-Role": "reliability_intern"}).json()
    assert sess["permissions"] == ["graph:read"]


def test_knowledge_graph_blast_radius(ent_client):
    resp = ent_client.get("/v1/enterprise/graph/impact/m-press-12", headers={"X-Org-Id": "org-chennai-auto"})
    assert resp.status_code == 200
    impact = resp.json()
    assert impact["found"] is True
    down_ids = [a["id"] for a in impact["downstream_assets"]]
    assert "m-cnc-03" in down_ids
    assert "m-robot-07" in down_ids
    assert "m-rack-01" in down_ids
    assert impact["downtime_cost_per_hour_inr"] > 0
    assert any(p["sku"] == "HYD-SEAL-88" and p["readiness"] == "out_of_stock" for p in impact["spare_parts"])
    assert len(impact["qualified_technicians"]) >= 1
    assert len(impact["repair_lessons"]) >= 1
    assert impact["risk_score"] >= 70


def test_ingest_idempotency_predictive_rul_and_draft_sap(ent_client):
    now = datetime.now(timezone.utc)
    readings = [
        {
            "asset_id": "m-cnc-03",
            "signal_name": "vibration_mm_s",
            "value": round(2.0 + i * 0.55, 2),
            "unit": "mm/s",
            "timestamp": (now - timedelta(minutes=(12 - i) * 5)).isoformat(),
            "quality": "good",
            "protocol": "modbus_tcp",
            "connector_id": "conn-modbus-tcp",
        }
        for i in range(12)
    ]
    payload = {"gateway_id": "gw-chennai-01", "batch_id": "test-batch-001", "readings": readings}
    first = ent_client.post("/v1/enterprise/ingest/batches", json=payload)
    assert first.status_code == 200
    data = first.json()
    assert data["deduplicated"] is False
    assert data["ingested"] == 12
    fc = data["forecasts"][0]
    assert fc["severity"] in {"high", "critical"}
    assert fc["rul_hours"] < 120
    assert fc["draft_sap_notification_id"] is not None

    # Duplicate batch_id is safely deduplicated
    second = ent_client.post("/v1/enterprise/ingest/batches", json=payload)
    assert second.status_code == 200
    assert second.json()["deduplicated"] is True
    assert second.json()["ingested"] == 0

    # Verify draft SAP notification exists and is marked status='draft'
    inv = ent_client.get("/v1/enterprise/inventory").json()
    drafts = [n for n in inv["sap_notifications"] if n["id"] == fc["draft_sap_notification_id"]]
    assert len(drafts) == 1
    assert drafts[0]["status"] == "draft"


def test_workflow_simulation_approval_no_self_approval_and_rollback(ent_client):
    # Author = operator
    created = ent_client.post(
        "/v1/enterprise/workflows",
        headers={"X-Dev-Role": "operator"},
        json={
            "name": "CNC Thermal Guard",
            "description": "Alert when CNC temperature exceeds 68C for 5 minutes",
            "asset_id": "m-cnc-03",
            "language_code": "ta-IN",
            "graph": {"nodes": [], "edges": []},
            "rule_spec": {"asset_id": "m-cnc-03", "signal": "temperature_c", "threshold": 68, "duration_seconds": 300},
        },
    )
    assert created.status_code == 201
    wf_id = created.json()["id"]

    # Cannot activate unapproved workflow
    premature = ent_client.post(f"/v1/enterprise/workflows/{wf_id}/activate", headers={"X-Dev-Role": "supervisor"})
    assert premature.status_code == 409

    # Run isolated replay simulation
    sim = ent_client.post(f"/v1/enterprise/workflows/{wf_id}/simulate", headers={"X-Dev-Role": "operator"})
    assert sim.status_code == 200
    assert sim.json()["simulation"]["scenarios"]["brief_spike"]["triggered"] is False
    assert sim.json()["simulation"]["scenarios"]["sustained_breach"]["triggered"] is True
    assert sim.json()["simulation"]["scenarios"]["sensor_gap"]["triggered"] is False

    # Self-approval MUST fail even for same role/user
    self_app = ent_client.post(f"/v1/enterprise/workflows/{wf_id}/approve", headers={"X-Dev-Role": "operator"}, json={"note": "self"})
    assert self_app.status_code == 403

    # Independent supervisor approval succeeds
    approved = ent_client.post(f"/v1/enterprise/workflows/{wf_id}/approve", headers={"X-Dev-Role": "supervisor"}, json={"note": "verified"})
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"

    # Activation succeeds
    activated = ent_client.post(f"/v1/enterprise/workflows/{wf_id}/activate", headers={"X-Dev-Role": "supervisor"})
    assert activated.status_code == 200
    assert activated.json()["status"] == "active"

    # Rollback to v1 succeeds
    rb = ent_client.post(f"/v1/enterprise/workflows/{wf_id}/rollback", headers={"X-Dev-Role": "supervisor"}, json={"version": 1})
    assert rb.status_code == 200
    assert rb.json()["active_version"] == 1


def test_multimodal_twin_synthesize_and_materialize(ent_client):
    # Synthesize via deterministic local fallback (agent service offline)
    synth = ent_client.post(
        "/v1/enterprise/twins/synthesize",
        json={"description": "Hydraulic Stamping Press with dual tie columns", "language": "ta-IN", "industry": "automotive"},
    )
    assert synth.status_code == 200
    payload = synth.json()
    assert payload["limits_pending_engineer_approval"] is True
    assert payload["plc_write_forbidden"] is True
    assert len(payload["machines"]) >= 1
    machine = payload["machines"][0]
    geom = machine["geometry_spec"]
    assert 6 <= len(geom["primitives"]) <= 15
    assert len(geom["sensor_pins"]) >= 1
    assert len(geom["bounding_box"]) == 3
    assert all(s["limit_status"] == "pending_engineer_approval" for s in machine["recommended_signals"])

    # Operator lacks twins:write -> rejected
    denied = ent_client.post(
        "/v1/enterprise/twins/materialize",
        headers={"X-Dev-Role": "operator"},
        json={"machines": [machine]},
    )
    assert denied.status_code == 403

    # Engineer materializes with unapproved limits kept pending
    mat = ent_client.post(
        "/v1/enterprise/twins/materialize",
        headers={"X-Dev-Role": "engineer"},
        json={"machines": [machine], "approve_limits": False},
    )
    assert mat.status_code == 201
    created_machine = mat.json()["machines"][0]
    assert mat.json()["limits_pending_engineer_approval"] is True
    assert created_machine["geometry_spec"] is not None
    assert len(created_machine["geometry_spec"]["primitives"]) == len(geom["primitives"])

    # Machine detail endpoint returns geometry_spec
    detail = ent_client.get(f"/v1/enterprise/twins/machines/{created_machine['id']}")
    assert detail.status_code == 200
    assert detail.json()["geometry_spec"]["bounding_box"] == geom["bounding_box"]


def test_terminal_ops_cli_security_and_commands(ent_session):
    op_ctx = EnterpriseContext(
        user_id="u-op", name="Op", role="operator", org_id="org-chennai-auto",
        mode="enterprise", permissions={"terminal:ops"}, auth_method="jwt",
    )
    sup_ctx = EnterpriseContext(
        user_id="u-sup", name="Sup", role="supervisor", org_id="org-chennai-auto",
        mode="enterprise", permissions={"terminal:ops", "simulator:control"}, auth_method="jwt",
    )

    assert "Hydraulic Press 12" in execute_ops_cli_command(ent_session, op_ctx, "kg impact m-press-12")["output"]
    assert "conn-modbus-tcp" in execute_ops_cli_command(ent_session, op_ctx, "connectors")["output"]
    assert "Kriyant Operations CLI" in execute_ops_cli_command(ent_session, op_ctx, "help")["output"]

    # Raw OS shell commands are strictly blocked in enterprise mode
    blocked = execute_ops_cli_command(ent_session, op_ctx, "powershell -c whoami")
    assert blocked["action"] == "blocked"

    # RBAC blocks simulator inject for operator, allows for supervisor
    sim_denied = execute_ops_cli_command(ent_session, op_ctx, "sim inject m-press-12 bearing_drift")
    assert sim_denied["action"] == "denied"
    sim_ok = execute_ops_cli_command(ent_session, sup_ctx, "sim inject m-press-12 bearing_drift")
    assert sim_ok["action"] == "sim_inject"


def test_mock_erp_sap_odata_endpoints():
    mock_erp_dir = str(Path(__file__).resolve().parents[2] / "mock-erp")
    if mock_erp_dir not in sys.path:
        sys.path.insert(0, mock_erp_dir)
    import importlib
    erp_mod = importlib.import_module("main")
    client = TestClient(erp_mod.create_app())

    stock = client.get("/sap/opu/odata/sap/API_MATERIAL_STOCK_SRV/A_MaterialStock")
    assert stock.status_code == 200
    items = stock.json()["d"]["results"]
    assert any(i["Material"] == "MAT-100201" for i in items)

    payload = {
        "NotificationType": "M2",
        "NotificationText": "Bearing drift Press 12",
        "TechnicalObject": "m-press-12",
        "MaintPriority": "2",
    }
    r1 = client.post(
        "/sap/opu/odata/sap/API_MAINTNOTIFICATION/MaintenanceNotification",
        json=payload,
        headers={"Idempotency-Key": "sap-key-1"},
    )
    r2 = client.post(
        "/sap/opu/odata/sap/API_MAINTNOTIFICATION/MaintenanceNotification",
        json=payload,
        headers={"Idempotency-Key": "sap-key-1"},
    )
    assert r1.status_code == 201 and r2.status_code == 201
    assert r1.json()["d"]["MaintenanceNotification"] == r2.json()["d"]["MaintenanceNotification"]


def test_gateways_buffer_shape_discover_keys_and_unique_operation_ids(ent_client):
    gws = ent_client.get("/v1/enterprise/gateways").json()["gateways"]
    assert len(gws) >= 1
    gw = gws[0]
    assert "buffer_depth" in gw and "buffer_capacity" in gw
    assert gw["buffer"]["buffered_rows"] == gw["buffer_depth"]
    assert gw["buffer"]["max_rows"] == gw["buffer_capacity"]
    assert "disk_mb" in gw["buffer"]

    disc = ent_client.post("/v1/enterprise/connectors/conn-modbus-tcp/discover")
    assert disc.status_code == 200
    body = disc.json()
    assert "assets" in body and "discovered_assets" in body
    assert body["assets"] == body["discovered_assets"]

    import warnings
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        app.openapi_schema = None
        app.openapi()
    dup_warnings = [str(w.message) for w in caught if "Duplicate Operation ID" in str(w.message)]
    assert dup_warnings == []


def test_clean_zero_seed_real_onboarding_journey(monkeypatch):
    """Verify Kriyant boots with 0 rows, reports onboarding_required=true, and runs real 8-step onboarding."""
    monkeypatch.setenv("KRIYANT_LOCAL_OPEN", "1")
    monkeypatch.delenv("RENDER", raising=False)
    monkeypatch.setenv("AGENT_SERVICE_URL", "http://127.0.0.1:19999")
    monkeypatch.setenv("EDGE_GATEWAY_URL", "http://127.0.0.1:19997")
    monkeypatch.setenv("MOCK_ERP_URL", "http://127.0.0.1:19998")

    empty_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=empty_engine)
    EmptySession = sessionmaker(bind=empty_engine, autoflush=False, autocommit=False, expire_on_commit=False)

    with EmptySession() as db:
        def override_get_db():
            yield db

        app.dependency_overrides[get_db] = override_get_db
        try:
            client = TestClient(app, base_url="http://127.0.0.1", client=("127.0.0.1", 50000))

            # 1. Clean 0-row DB state: onboarding_required=True, all list endpoints honest []
            sess = client.get("/v1/enterprise/session").json()
            assert sess["onboarding_required"] is True
            assert sess["org_id"] == ""
            assert sess["org"] is None
            assert sess["orgs"] == []

            for path, key in [
                ("/v1/enterprise/orgs", "organisations"),
                ("/v1/enterprise/graph", "nodes"),
                ("/v1/enterprise/twins/machines", "machines"),
                ("/v1/enterprise/twins/experience", "documents"),
                ("/v1/enterprise/gateways", "gateways"),
                ("/v1/enterprise/connectors", "connectors"),
                ("/v1/enterprise/workflows", "workflows"),
                ("/v1/enterprise/incidents", "incidents"),
                ("/v1/enterprise/handovers", "handovers"),
                ("/v1/enterprise/inventory", "parts"),
                ("/v1/enterprise/intelligence/predictions", "predictions"),
                ("/v1/enterprise/governance/roles", "roles"),
                ("/v1/enterprise/governance/policies", "policies"),
                ("/v1/enterprise/audit", "entries"),
            ]:
                resp = client.get(path)
                assert resp.status_code == 200, f"{path} failed: {resp.text}"
                assert resp.json()[key] == [], f"{path} should be empty on clean boot"

            # 1b. Before onboarding, materializing twins or creating process records must be rejected
            #     and factory/graph reads must remain strictly empty.
            pre_mat = client.post(
                "/v1/enterprise/twins/materialize",
                headers={"X-Dev-Role": "org_admin"},
                json={"machines": [{"asset_code": "LEAK-01", "name": "Pre-onboard Leak", "archetype": "press"}]},
            )
            assert pre_mat.status_code == 400
            pre_proc = client.post(
                "/v1/enterprise/twins/process",
                headers={"X-Dev-Role": "org_admin"},
                json={"record_type": "production_order", "data": {"order_no": "PO-LEAK"}},
            )
            assert pre_proc.status_code == 400
            assert client.get("/v1/enterprise/twins/machines").json()["machines"] == []
            assert client.get("/v1/enterprise/graph").json()["nodes"] == []

            # 2. Run full 8-step onboarding
            onboard_resp = client.post(
                "/v1/enterprise/orgs/onboard",
                json={
                    "organisation": {
                        "name": "Deccan Precision Forgings",
                        "industry": "automotive",
                        "region": "Coimbatore, IN",
                        "default_language": "ta-IN",
                        "languages": ["ta-IN", "en-IN"],
                        "deployment_mode": "local_dev",
                    },
                    "factory": {
                        "name": "Coimbatore Forge 1",
                        "departments": ["Press Shop", "Quality"],
                        "lines": ["Forge Line Alpha"],
                        "workstations": [{"name": "Bay 1"}],
                        "warehouses": [{"name": "Central Spares"}],
                        "shifts": [{"name": "Morning A", "start_time": "06:00", "end_time": "14:00", "lead": "Senthil"}],
                    },
                    "gateway": {"name": "Coimbatore Edge GW", "site_label": "OT-LAN-FORGE", "buffer_capacity": 25000},
                    "connectors": [{"name": "Press Modbus", "protocol": "modbus_tcp", "endpoint": "127.0.0.1:5020", "mode": "simulated"}],
                    "assets": [
                        {
                            "id": "dpf-press-01",
                            "name": "1600T Forging Press 01",
                            "line": "Forge Line Alpha",
                            "archetype": "press",
                            "geometry_spec": {
                                "name": "1600T Press",
                                "archetype": "press",
                                "primitives": [{"id": "p1", "name": "Base", "shape": "box", "dimensions": [3, 0.5, 2], "position": [0, 0.25, 0], "rotation": [0, 0, 0], "material": "cast_iron", "animation": "none"}],
                                "sensor_pins": [{"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Vib", "position": [0, 1.5, 0.5]}],
                                "bounding_box": [3, 4, 2],
                            },
                            "signals": [{"name": "vibration_mm_s", "unit": "mm/s", "proposed_limit": 4.5}],
                        }
                    ],
                    "documents": [{"title": "Forging Press LOTO SOP", "doc_type": "sop", "content": "Isolate hydraulic accumulator before entry.", "language": "ta-IN"}],
                    "adaptation_approved": True,
                    "initial_workflow": {
                        "name": "Press 01 Vibration Guard",
                        "instruction": "Notify maintenance if Press 01 vibration > 4.5 mm/s for 5 min",
                        "language": "ta-IN",
                        "rule_spec": {"asset_id": "dpf-press-01", "signal": "vibration_mm_s", "threshold": 4.5, "duration_seconds": 300},
                    },
                    "roles": [
                        {"name": "Plant Admin", "slug": "org_admin", "permissions": ["org:manage", "hierarchy:write", "twins:read", "twins:write", "connectors:manage", "workflows:create", "workflows:approve", "incidents:manage", "handovers:create", "inventory:manage", "audit:read", "terminal:exec"]},
                        {"name": "Line Engineer", "slug": "engineer", "permissions": ["twins:read", "twins:write", "workflows:create", "workflows:approve"]},
                    ],
                    "policies": [
                        {"name": "Workflow Gate", "action_type": "workflow", "required_roles": ["org_admin", "engineer"], "min_approvals": 1, "no_self_approval": True},
                    ],
                },
            )
            assert onboard_resp.status_code == 201, onboard_resp.text
            created = onboard_resp.json()
            org_id = created["org_id"]
            assert created["status"] == "onboarded"
            assert created["assets"] == ["dpf-press-01"]
            assert created["gateway_id"].startswith("gw-")
            assert len(created["connectors"]) == 1
            assert len(created["documents"]) == 1
            assert created["workflow_id"] is not None
            assert set(created["roles"]) == {"org_admin", "engineer"}

            # 3. Verify session & all GETs return ONLY the newly onboarded org's real data
            headers = {"X-Org-Id": org_id, "X-Dev-Role": "org_admin"}
            sess2 = client.get("/v1/enterprise/session", headers=headers).json()
            assert sess2["onboarding_required"] is False
            assert sess2["org_id"] == org_id
            assert sess2["org"]["name"] == "Deccan Precision Forgings"

            machines = client.get("/v1/enterprise/twins/machines", headers=headers).json()["machines"]
            assert [m["id"] for m in machines] == ["dpf-press-01"]
            assert machines[0]["geometry_spec"] is not None
            assert machines[0]["properties"]["limits_pending_engineer_approval"] is True

            roles = client.get("/v1/enterprise/governance/roles", headers=headers).json()["roles"]
            assert {r["role_key"] for r in roles} == {"org_admin", "engineer"}
            assert "org:manage" in roles[0]["permissions"] or "twins:read" in roles[0]["permissions"]

            # 4. Create records on freshly onboarded org (inventory, process, experience)
            assert client.post("/v1/enterprise/inventory", headers=headers, json={"sku": "DPF-BRG-01", "name": "Press Bearing", "quantity_on_hand": 1, "reorder_point": 2}).status_code == 201
            assert client.post("/v1/enterprise/twins/process", headers=headers, json={"record_type": "production_order", "data": {"order_no": "PO-DPF-1", "product_name": "Knuckle Forging"}}).status_code == 201
            assert client.post("/v1/enterprise/twins/experience", headers=headers, json={"title": "Seal check note", "content": "Inspect ram seal every shift.", "asset_id": "dpf-press-01"}).status_code == 201

            # 5. Ingest real telemetry batch -> real RUL forecast + proactive draft SAP notification
            now = datetime.now(timezone.utc)
            ingest = client.post(
                "/v1/enterprise/ingest/batches",
                headers=headers,
                json={
                    "gateway_id": created["gateway_id"],
                    "batch_id": "real-onboard-batch-1",
                    "readings": [
                        {
                            "asset_id": "dpf-press-01",
                            "signal_name": "vibration_mm_s",
                            "value": round(2.2 + i * 0.52, 2),
                            "unit": "mm/s",
                            "timestamp": (now - timedelta(minutes=(12 - i) * 5)).isoformat(),
                            "quality": "good",
                            "protocol": "modbus_tcp",
                        }
                        for i in range(12)
                    ],
                },
            )
            assert ingest.status_code == 200
            fc = ingest.json()["forecasts"][0]
            assert fc["severity"] in {"high", "critical"}
            assert fc["draft_sap_notification_id"] is not None

            # Verify strict X-Org-Id does NOT fall back to another org when unknown
            unknown_machines = client.get("/v1/enterprise/twins/machines", headers={"X-Org-Id": "org-does-not-exist"}).json()["machines"]
            assert unknown_machines == []
        finally:
            app.dependency_overrides.clear()


def test_production_review(ent_client, monkeypatch):
    from app.enterprise import production
    from types import SimpleNamespace

    url = "/v1/enterprise/walkthrough/workflow"
    headers = {"X-Org-Id": "org-pune-pharma", "X-Dev-Role": "engineer"}
    assert ent_client.get(url, headers={**headers,"X-Dev-Role":"operator"}).status_code == 403
    data = ent_client.get(url, headers=headers).json()
    ids = [m["id"] for m in data["machines"]]
    a,b = next((x,y) for x in ids for y in ids if x!=y and [x,y] not in data["existing"]
               and [y,x] not in data["existing"])
    app.dependency_overrides[production.voice_client] = lambda: SimpleNamespace(settings=None)
    link = {"source":ids.index(a)+1,"target":ids.index(b)+1,"reason":"Supplies input"}
    monkeypatch.setattr(production,"infer",lambda *_:[link,link,{**link,"source":999},{}])
    rev = {"revision":data["revision"]}
    draft = ent_client.post(url+"/propose",headers=headers,json={**rev,"batch":0})
    assert draft.json()["links"] == [{"source":a,"target":b,"reason":"Supplies input"}]
    def approve(links):
        return ent_client.post(url+"/approve",headers=headers,json={**rev,"links":links})
    for invalid in [[a,a],[a,"m-press-12"],[a,b]]:
        assert approve([[a,b],invalid]).status_code == 422
    assert ent_client.get(url,headers=headers).json()==data
    assert approve([[a,b]]).status_code==200
    assert approve([[a,b]]).status_code==409
    assert [a,b] in ent_client.get(url,headers=headers).json()["existing"]
def test_three_twin_scenario(ent_client, ent_session, monkeypatch):
    from contextlib import contextmanager
    from sqlalchemy import select
    from app.enterprise import demo_scenario as demo
    from app.enterprise.models import EnterpriseIncident, EnterpriseTelemetry, ExperienceDocument, ProductionOrder, ShiftSchedule

    @contextmanager
    def transaction():
        yield ent_session
        ent_session.commit()

    class FixtureSessions:
        def __call__(self):
            return transaction()
        def begin(self):
            return transaction()

    monkeypatch.setattr(demo, "SessionLocal", FixtureSessions())
    endpoint = "/v1/enterprise/demo-scenario"
    response = ent_client.post(endpoint, json={"action": "load"})
    assert response.status_code == 200, response.text
    asset = response.json()["asset_id"]
    assert ent_client.post(endpoint, json={"action": "load"}).json()["asset_id"] == asset
    assert ent_client.post(endpoint, headers={"X-Dev-Role": "operator"}, json={"action": "start"}).status_code == 403
    assert ent_client.post(endpoint, json={"action": "start"}).json()["running"]
    demo.advance_scenarios()
    assert ent_session.scalars(select(EnterpriseIncident).where(EnterpriseIncident.asset_id == asset)).first() is None
    assert ent_client.post(endpoint, json={"action": "drift"}).status_code == 200
    for _ in range(10):
        demo.advance_scenarios()
    state = ent_client.get(endpoint).json()
    incident = ent_session.get(EnterpriseIncident, state["incident_id"])
    sop = ent_session.get(ExperienceDocument, state["sop_id"])
    order = ent_session.get(ProductionOrder, state["order_id"])
    assert incident.asset_id == sop.asset_id == asset == order.asset_ids_json[0]
    assert incident.evidence_json[0]["sop_id"] == sop.id
    assert sop.extracted_json["demo_incident_id"] == incident.id
    assert order.status == "at_risk"
    assert ent_session.scalars(select(ShiftSchedule).where(ShiftSchedule.id.like("demo-shift-%"))).all()
    assert ent_client.post(endpoint, json={"action": "stop"}).json()["running"] is False
    query = select(EnterpriseTelemetry.id).where(EnterpriseTelemetry.asset_id == asset)
    before = len(ent_session.scalars(query).all())
    demo.advance_scenarios()
    assert len(ent_session.scalars(query).all()) == before
    for key in ("process", "experience"):
        assert ent_client.post(endpoint, json={"action": key + "_on"}).json()[key]
    demo.advance_scenarios()
    state = ent_client.get(endpoint).json()
    assert state["completed"] == state["consultations"] == 1
    assert not state["running"]
    ent_client.post(endpoint, json={"action": "process_off"})
    demo.advance_scenarios()
    state = ent_client.get(endpoint).json()
    assert state["completed"] == 1 and state["consultations"] == 2
    assert not ent_client.post(endpoint, json={"action": "experience_off"}).json()["experience"]


def test_section_translation_and_cache(ent_client, ent_session, monkeypatch):
    from app.enterprise import router
    from app.enterprise.models import ExperienceDocument
    from sqlalchemy import select
    monkeypatch.setenv("EXPERIENCE_LIVE_TRANSLATION","true")
    doc = ent_session.scalar(select(ExperienceDocument).where(ExperienceDocument.org_id=="org-chennai-auto"))
    doc.content = "Inspect the motor. " * 90
    doc.language_code = "en-IN"
    doc.summary = "Short summary"
    doc.status = "approved"
    ent_session.commit()
    calls = []
    def translate(self, text, source, target):
        assert not self.settings.demo_mock_ai
        calls.append(text)
        return "translated"
    monkeypatch.setattr(router.SarvamClient, "translate_lesson", translate)
    url = f"/v1/enterprise/twins/experience/{doc.id}/translate"
    def request(i):
        return ent_client.post(url, json={"target_language":"ta-IN","section":i},
                               headers={"X-Org-Id":"org-chennai-auto"})
    first = request(0).json()
    assert first["provider"] == "sarvam_translate_live"
    assert request(0).json()["provider"] == "cache"
    assert request(1).json()["source_text"] == calls[1]
    assert "".join(calls) == doc.content
    assert request(2).status_code == 422
    doc.status = "pending_review"
    doc.extracted_json = {"provider":"sarvam_document_ai_live"}
    ent_session.commit()
    assert request(0).status_code == 409
