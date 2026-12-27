"""Rich multi-industry seed data for the Kriyant Enterprise Platform.

Seeds two isolated organisations so multi-tenant isolation, RBAC, Knowledge Graph
blast-radius traversal, and all 9 3D equipment archetypes work out of the box:
- ``org-chennai-auto``: Chennai Automotive Plant (press, cnc, robot, conveyor, furnace, rack)
- ``org-pune-pharma``: Pune Pharma & Electronics Plant (reactor, turbine, loom, cnc, rack)
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.enterprise.models import (
    ApprovalPolicy,
    Department,
    EdgeGateway,
    EnterpriseHandover,
    EnterpriseIncident,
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
    Workstation,
    utcnow,
)
from app.enterprise.predictive import evaluate_and_persist_forecast

DEFAULT_ROLE_TEMPLATES: list[dict[str, Any]] = [
    {
        "role_key": "org_admin",
        "display_name": "Organisation Admin",
        "description": "Full tenant governance, roles, approval policies, onboarding, and read-only OT oversight.",
        "permissions": ["*"],
        "is_system": True,
    },
    {
        "role_key": "engineer",
        "display_name": "Reliability / Process Engineer",
        "description": "Designs digital twins, edits Knowledge Graph topology, reviews limits, approves workflows.",
        "permissions": [
            "org:read", "hierarchy:write", "graph:read", "graph:write",
            "connectors:read", "connectors:write", "twins:read", "twins:write",
            "experience:read", "experience:write", "experience:review",
            "workflows:read", "workflows:write", "workflows:approve", "workflows:activate",
            "incidents:read", "incidents:write", "handovers:read", "handovers:write",
            "inventory:read", "sap:read", "sap:write", "intelligence:read",
            "simulator:control", "terminal:ops", "ai:use",
        ],
        "is_system": True,
    },
    {
        "role_key": "supervisor",
        "display_name": "Shift Supervisor",
        "description": "Oversees shift operations, approves reviewed lessons and workflows, manages handovers and SAP drafts.",
        "permissions": [
            "org:read", "graph:read", "connectors:read", "twins:read",
            "experience:read", "experience:write", "experience:review",
            "workflows:read", "workflows:approve", "workflows:activate",
            "incidents:read", "incidents:write", "handovers:read", "handovers:write",
            "inventory:read", "sap:read", "sap:write", "intelligence:read",
            "simulator:control", "terminal:ops", "ai:use",
        ],
        "is_system": True,
    },
    {
        "role_key": "technician",
        "display_name": "Maintenance Technician",
        "description": "Executes diagnostics, logs repair lessons, acknowledges incidents, inspects spare parts.",
        "permissions": [
            "org:read", "graph:read", "connectors:read", "twins:read",
            "experience:read", "experience:write",
            "workflows:read", "incidents:read", "incidents:write",
            "handovers:read", "handovers:write", "inventory:read",
            "sap:read", "intelligence:read", "terminal:ops", "ai:use",
        ],
        "is_system": True,
    },
    {
        "role_key": "operator",
        "display_name": "Shop-Floor Operator",
        "description": "Views live machine twins, drafts voice workflows, records observations and shift notes.",
        "permissions": [
            "org:read", "graph:read", "twins:read",
            "experience:read", "experience:write",
            "workflows:read", "workflows:write",
            "incidents:read", "handovers:read", "inventory:read",
            "intelligence:read", "terminal:ops", "ai:use",
        ],
        "is_system": True,
    },
]

DEFAULT_APPROVAL_POLICIES: list[dict[str, Any]] = [
    {
        "policy_key": "workflow_activation",
        "name": "Workflow Approval & Activation",
        "resource_type": "workflow",
        "required_roles": ["org_admin", "engineer", "supervisor"],
        "min_approvers": 1,
        "prevent_self_approval": True,
        "require_simulation": True,
        "auto_escalate_minutes": 60,
    },
    {
        "policy_key": "operating_limit_change",
        "name": "Operating Limit Change Gate",
        "resource_type": "limit",
        "required_roles": ["org_admin", "engineer"],
        "min_approvers": 1,
        "prevent_self_approval": True,
        "require_simulation": True,
        "auto_escalate_minutes": 120,
    },
    {
        "policy_key": "sap_notification_dispatch",
        "name": "SAP Notification Dispatch Gate",
        "resource_type": "sap_notification",
        "required_roles": ["org_admin", "engineer", "supervisor"],
        "min_approvers": 1,
        "prevent_self_approval": False,
        "require_simulation": False,
        "auto_escalate_minutes": 30,
    },
]


def seed_org_governance(db: Session, org_id: str) -> None:
    for tpl in DEFAULT_ROLE_TEMPLATES:
        exists = db.scalar(
            select(OrgRole).where(OrgRole.org_id == org_id, OrgRole.role_key == tpl["role_key"])
        )
        if exists is None:
            db.add(
                OrgRole(
                    id=f"role-{org_id}-{tpl['role_key']}"[:64],
                    org_id=org_id,
                    role_key=tpl["role_key"],
                    display_name=tpl["display_name"],
                    description=tpl["description"],
                    permissions_json=list(tpl["permissions"]),
                    is_system=tpl["is_system"],
                )
            )
    for pol in DEFAULT_APPROVAL_POLICIES:
        exists = db.scalar(
            select(ApprovalPolicy).where(
                ApprovalPolicy.org_id == org_id,
                ApprovalPolicy.policy_key == pol["policy_key"],
            )
        )
        if exists is None:
            db.add(
                ApprovalPolicy(
                    id=f"pol-{org_id}-{pol['policy_key']}"[:64],
                    org_id=org_id,
                    policy_key=pol["policy_key"],
                    name=pol["name"],
                    resource_type=pol["resource_type"],
                    required_roles_json=list(pol["required_roles"]),
                    min_approvers=pol["min_approvers"],
                    prevent_self_approval=pol["prevent_self_approval"],
                    require_simulation=pol["require_simulation"],
                    auto_escalate_minutes=pol["auto_escalate_minutes"],
                    enabled=True,
                )
            )


def _add_node(db: Session, **kwargs: Any) -> None:
    if db.get(KGNode, kwargs["id"]) is None:
        db.add(KGNode(**kwargs))


def _add_edge(db: Session, org_id: str, edge_id: str, src: str, tgt: str, relation: str, weight: float = 1.0) -> None:
    if db.get(KGEdge, edge_id) is None:
        db.add(
            KGEdge(
                id=edge_id,
                org_id=org_id,
                source_id=src,
                target_id=tgt,
                relation=relation,
                weight=weight,
            )
        )


def seed_enterprise_data(db: Session) -> None:
    """Idempotently populate enterprise demo organisations, KG, connectors, and twin data."""
    if db.get(Organisation, "org-chennai-auto") is None:
        _seed_chennai_auto(db)
    if db.get(Organisation, "org-pune-pharma") is None:
        _seed_pune_pharma(db)
    db.commit()


def _seed_chennai_auto(db: Session) -> None:
    org_id = "org-chennai-auto"
    site_id = "chennai-auto"
    now = datetime.now(timezone.utc)

    db.add(
        Organisation(
            id=org_id,
            slug="chennai-automotive",
            name="Kriyant Chennai Automotive Plant",
            industry="automotive",
            region="Tamil Nadu, IN",
            default_language="ta-IN",
            operating_mode="local_dev",
            settings_json={"sap_plant": "1010", "currency": "INR", "shifts_per_day": 3},
        )
    )
    db.flush()
    seed_org_governance(db, org_id)

    # Departments, Workstations, Warehouses
    db.add_all(
        [
            Department(id="dept-ch-stamping", org_id=org_id, site_id=site_id, name="Stamping & Press Shop", code="STAMP", head_name="Karthik R."),
            Department(id="dept-ch-body", org_id=org_id, site_id=site_id, name="Body-in-White & Machining", code="BIW", head_name="Anitha S."),
            Workstation(id="ws-ch-l1-a", org_id=org_id, site_id=site_id, department_id="dept-ch-stamping", line_id="line-ev-chassis", name="Stamping Bay A", workstation_type="forming"),
            Workstation(id="ws-ch-l1-b", org_id=org_id, site_id=site_id, department_id="dept-ch-body", line_id="line-ev-chassis", name="CNC & Welding Cell B", workstation_type="machining"),
            Warehouse(id="wh-ch-spares", org_id=org_id, site_id=site_id, code="WH-CH-01", name="Chennai Critical Spares Store", warehouse_type="spares", sap_plant_code="1010", sap_sloc="0001"),
        ]
    )

    # Gateways & Universal Connectors (all 10 protocols represented across orgs)
    db.add(
        EdgeGateway(
            id="gw-chennai-01",
            org_id=org_id,
            site_id=site_id,
            name="Chennai Shop-Floor Edge Gateway 01",
            endpoint_url="http://127.0.0.1:8040",
            zone="OT-LAN-STAMP-01",
            status="online",
            buffer_depth=0,
            buffer_capacity=50000,
            last_heartbeat_at=now,
            metadata_json={"arch": "x86_64", "os": "Linux-Industrial", "tls_outbound": True},
        )
    )
    connectors_data = [
        ("conn-modbus-tcp", "Hydraulic Press Modbus TCP", "modbus_tcp", "127.0.0.1:5020", "live", ["m-press-12", "m-furnace-04"]),
        ("conn-opcua", "CNC & Robotics OPC UA", "opc_ua", "opc.tcp://127.0.0.1:4840/kriyant", "simulated", ["m-cnc-03", "m-robot-07"]),
        ("conn-s7", "Siemens S7-1500 Line PLC", "s7", "s7://10.12.4.15:102/rack0/slot1", "simulated", ["m-conv-01"]),
        ("conn-mtconnect", "CNC MTConnect Agent", "mtconnect", "http://127.0.0.1:8030/telemetry/latest", "simulated", ["m-cnc-03"]),
        ("conn-modbus-rtu", "RS-485 Oven Temp Bus", "modbus_rtu", "serial:///dev/ttyUSB0@9600", "simulated", ["m-furnace-04"]),
        ("conn-mqtt", "IIoT Vibration MQTT Broker", "mqtt", "mqtt://127.0.0.1:1883/factory/chennai/#", "simulated", ["m-press-12", "m-conv-01"]),
        ("conn-scada", "Ignition SCADA OPC Mirror", "scada_opcua", "opc.tcp://10.12.1.8:62541", "simulated", ["m-rack-01"]),
        ("conn-iot-gw", "Wireless LoRaWAN Gateway", "iot_gateway", "https://edge-gw.local/lora/v2", "simulated", ["m-robot-07"]),
        ("conn-csv-rest", "Legacy Historian REST/CSV", "csv_sql_rest", "http://127.0.0.1:8030/machines", "simulated", ["m-rack-01"]),
        ("conn-sap-api", "SAP S/4HANA OData Adapter", "sap_api", "http://127.0.0.1:8010/sap/opu/odata/sap", "live", []),
    ]
    for cid, name, proto, ep, mode, assets in connectors_data:
        db.add(
            UniversalConnector(
                id=cid,
                org_id=org_id,
                gateway_id="gw-chennai-01",
                name=name,
                protocol=proto,
                endpoint=ep,
                mode=mode,
                status="connected",
                read_only=True,
                polling_ms=1000,
                asset_bindings_json=assets,
                signal_map_json=[
                    {"source_tag": "db1.vib_rms", "target_signal": "vibration_mm_s", "unit": "mm/s"},
                    {"source_tag": "db1.bearing_temp", "target_signal": "temperature_c", "unit": "C"},
                ],
                last_tested_at=now,
            )
        )

    # Knowledge Graph Hierarchy & 6 Assets (press, cnc, robot, conveyor, furnace, rack)
    _add_node(db, id="org-node-chennai", org_id=org_id, node_type="org", label="Chennai Automotive Plant", site_id=site_id, pos_x=0, pos_y=0, pos_z=0)
    _add_node(db, id="line-ev-chassis", org_id=org_id, node_type="line", label="EV Chassis Line 1", parent_id="org-node-chennai", site_id=site_id, line_id="line-ev-chassis", pos_x=0, pos_y=120, pos_z=0)

    assets = [
        ("m-press-12", "Hydraulic Press 12", "press", "warning", 68.5, 34.0, -8, 0, 0, "conn-modbus-tcp",
         {"vibration_mm_s": {"nominal": 2.2, "warning": 4.5, "critical": 7.5}, "temperature_c": {"nominal": 55, "warning": 75, "critical": 90}, "pressure_bar": {"nominal": 6.2, "warning": 8.4, "critical": 9.8}}),
        ("m-cnc-03", "5-Axis CNC Mill 03", "cnc", "nominal", 92.0, 410.0, -4, 0, -2, "conn-opcua",
         {"vibration_mm_s": {"nominal": 1.8, "warning": 4.0, "critical": 6.8}, "temperature_c": {"nominal": 48, "warning": 68, "critical": 82}}),
        ("m-robot-07", "KUKA Spot-Weld Robot 07", "robot", "nominal", 89.0, 320.0, 0, 0, 2, "conn-opcua",
         {"vibration_mm_s": {"nominal": 2.0, "warning": 4.2, "critical": 7.0}, "current_a": {"nominal": 16, "warning": 24, "critical": 30}}),
        ("m-furnace-04", "Heat-Treat Furnace 04", "furnace", "nominal", 84.5, 190.0, 4, 0, -2, "conn-modbus-rtu",
         {"temperature_c": {"nominal": 62, "warning": 80, "critical": 95}, "pressure_bar": {"nominal": 5.5, "warning": 7.8, "critical": 9.0}}),
        ("m-conv-01", "Main Transfer Conveyor 01", "conveyor", "nominal", 94.0, 520.0, 8, 0, 0, "conn-s7",
         {"vibration_mm_s": {"nominal": 1.5, "warning": 3.8, "critical": 6.2}, "current_a": {"nominal": 12, "warning": 18, "critical": 25}}),
        ("m-rack-01", "AS/RS Buffer Rack 01", "rack", "nominal", 97.5, 720.0, 11, 0, 3, "conn-scada",
         {"temperature_c": {"nominal": 28, "warning": 40, "critical": 50}}),
    ]
    for idx, (aid, label, arch, status, health, rul, x, y, z, conn_id, limits) in enumerate(assets):
        _add_node(
            db,
            id=aid,
            org_id=org_id,
            node_type="asset",
            label=label,
            parent_id="line-ev-chassis",
            site_id=site_id,
            line_id="line-ev-chassis",
            archetype=arch,
            status=status,
            health_score=health,
            rul_hours=rul,
            pos_x=float(x),
            pos_y=float(y),
            pos_z=float(z),
            properties_json={
                "connector_id": conn_id,
                "protocol": "modbus_tcp" if "modbus" in conn_id else ("opc_ua" if "opcua" in conn_id else "s7"),
                "limits": limits,
                "serial_no": f"SN-CH-{1000 + idx}",
                "vendor": "Siemens / Bharat Forge / KUKA",
                "read_only": True,
                "downtime_cost_per_hour_inr": 185000 if aid == "m-press-12" else 95000,
            },
        )
        _add_edge(db, org_id, f"edge-contains-{aid}", "line-ev-chassis", aid, "contains")

    # Downstream dependency chain for realistic Blast-Radius traversal
    _add_edge(db, org_id, "edge-feed-1", "m-press-12", "m-cnc-03", "feeds")
    _add_edge(db, org_id, "edge-feed-2", "m-cnc-03", "m-robot-07", "feeds")
    _add_edge(db, org_id, "edge-feed-3", "m-robot-07", "m-furnace-04", "feeds")
    _add_edge(db, org_id, "edge-feed-4", "m-furnace-04", "m-conv-01", "feeds")
    _add_edge(db, org_id, "edge-feed-5", "m-conv-01", "m-rack-01", "feeds")

    # Spare Parts
    parts = [
        SparePart(id="part-skf-6205", org_id=org_id, sku="SKF-6205-2RS", name="SKF Deep Groove Bearing 6205", category="bearing", warehouse_id="wh-ch-spares", quantity_on_hand=2, reorder_point=3, lead_time_days=4, unit_cost_inr=1850.0, sap_material_no="MAT-100201", compatible_assets_json=["m-press-12", "m-conv-01"], last_sap_sync_at=now),
        SparePart(id="part-hyd-seal", org_id=org_id, sku="HYD-SEAL-88", name="Hydraulic Cylinder Seal Kit 88mm", category="hydraulics", warehouse_id="wh-ch-spares", quantity_on_hand=0, reorder_point=2, lead_time_days=7, unit_cost_inr=14200.0, sap_material_no="MAT-100202", compatible_assets_json=["m-press-12"], last_sap_sync_at=now),
        SparePart(id="part-servo-enc", org_id=org_id, sku="ENC-KUKA-5V", name="Servo Absolute Encoder Module", category="electronics", warehouse_id="wh-ch-spares", quantity_on_hand=5, reorder_point=2, lead_time_days=10, unit_cost_inr=28500.0, sap_material_no="MAT-100203", compatible_assets_json=["m-robot-07", "m-cnc-03"], last_sap_sync_at=now),
        SparePart(id="part-tc-ktype", org_id=org_id, sku="TC-K-1200", name="Type-K Thermocouple Probe 1200C", category="sensor", warehouse_id="wh-ch-spares", quantity_on_hand=8, reorder_point=4, lead_time_days=2, unit_cost_inr=3100.0, sap_material_no="MAT-100204", compatible_assets_json=["m-furnace-04"], last_sap_sync_at=now),
    ]
    db.add_all(parts)
    for part in parts:
        _add_node(db, id=part.id, org_id=org_id, node_type="part", label=part.name, site_id=site_id, pos_x=0, pos_y=0, pos_z=0, properties_json={"sku": part.sku, "qty": part.quantity_on_hand})
        for aid in part.compatible_assets_json:
            _add_edge(db, org_id, f"edge-part-{aid}-{part.id}"[:96], aid, part.id, "requires_part")

    # Production Orders
    db.add_all(
        [
            ProductionOrder(id="po-ch-4401", org_id=org_id, order_no="PO-2026-4401", line_id="line-ev-chassis", product_name="EV Battery Enclosure Frame Rev-C", target_qty=450, completed_qty=210, downtime_cost_per_hour=185000.0, due_at=now + timedelta(hours=18), status="in_progress", priority="critical", asset_ids_json=["m-press-12", "m-cnc-03", "m-robot-07"]),
            ProductionOrder(id="po-ch-4402", org_id=org_id, order_no="PO-2026-4402", line_id="line-ev-chassis", product_name="Rear Subframe Cross-Member", target_qty=300, completed_qty=120, downtime_cost_per_hour=110000.0, due_at=now + timedelta(hours=30), status="in_progress", priority="high", asset_ids_json=["m-furnace-04", "m-conv-01", "m-rack-01"]),
        ]
    )

    # Shifts
    db.add_all(
        [
            ShiftSchedule(
                id="shift-ch-a",
                org_id=org_id,
                site_id=site_id,
                line_id="line-ev-chassis",
                shift_name="Shift A (Morning)",
                start_time="06:00",
                end_time="14:00",
                lead_name="Meera Krishnan",
                on_shift_technicians_json=[
                    {"name": "Ravi Shankar", "role": "technician", "skills": ["press", "hydraulics", "mechanical", "maintenance"], "available": True},
                    {"name": "Priya Nair", "role": "engineer", "skills": ["cnc", "robot", "opc_ua", "instrumentation"], "available": True},
                    {"name": "Suresh Babu", "role": "technician", "skills": ["furnace", "conveyor", "electrical"], "available": True},
                ],
                qualifications_json=["hydraulic_l2", "loto_certified", "kuka_safety"],
                active_workflow_ids_json=["wf-ch-vib-press12"],
                is_current=True,
            ),
            ShiftSchedule(
                id="shift-ch-b",
                org_id=org_id,
                site_id=site_id,
                line_id="line-ev-chassis",
                shift_name="Shift B (Afternoon)",
                start_time="14:00",
                end_time="22:00",
                lead_name="Arjun Verma",
                on_shift_technicians_json=[
                    {"name": "Deepak Kumar", "role": "technician", "skills": ["press", "mechanical"], "available": True},
                ],
                qualifications_json=["loto_certified"],
                active_workflow_ids_json=["wf-ch-vib-press12"],
                is_current=False,
            ),
        ]
    )

    # Experience Twin Multilingual Lessons
    docs = [
        ExperienceDocument(
            id="exp-ch-press12-bearing",
            org_id=org_id,
            asset_id="m-press-12",
            doc_type="lesson",
            title="Hydraulic Press 12 Ram Bearing Micro-Vibration Signature",
            content="When vibration RMS rises smoothly from 2.2 mm/s past 4.5 mm/s over 4 hours on Press 12, check SKF 6205 bearing raceway lubrication and hydraulic seal kit HYD-SEAL-88 before inspecting die alignment. Isolate power via LOTO SOP-CH-04.",
            summary="Progressive Press 12 vibration drift indicates SKF-6205 lubrication starvation or seal wear; apply LOTO SOP-CH-04 and replace seal kit.",
            language_code="ta-IN",
            translations_json={
                "en-IN": "When vibration RMS rises past 4.5 mm/s on Press 12, inspect SKF 6205 bearing and hydraulic seal HYD-SEAL-88 after LOTO.",
                "ta-IN": "Press 12-ல் அதிர்வு 4.5 mm/s ஐத் தாண்டும்போது LOTO செய்து SKF 6205 பேரிங் மற்றும் HYD-SEAL-88 சீலைச் சரிபார்க்கவும்.",
                "hi-IN": "प्रेस 12 में वाइब्रेशन 4.5 mm/s से ऊपर जाने पर LOTO के बाद SKF 6205 बेयरिंग और HYD-SEAL-88 सील की जांच करें।",
            },
            extracted_json={
                "fault_codes": ["VIB-BRG-04", "HYD-DRIFT-12"],
                "repair_steps": ["Apply LOTO SOP-CH-04", "Check SKF-6205 grease film", "Inspect HYD-SEAL-88 for micro-weep", "Run 10-minute unloaded verification"],
                "spare_parts": ["SKF-6205-2RS", "HYD-SEAL-88"],
                "safety_warnings": ["Release accumulator pressure before opening manifold"],
            },
            tags_json=["press", "bearing", "vibration", "tamil"],
            consent_granted=True,
            status="approved",
            author_name="Ravi Shankar",
            reviewed_by="Meera Krishnan",
            reviewed_at=now - timedelta(days=3),
        ),
        ExperienceDocument(
            id="exp-ch-cnc-spindle",
            org_id=org_id,
            asset_id="m-cnc-03",
            doc_type="sop",
            title="CNC Mill 03 Thermal Compensation & Spindle Runout SOP",
            content="Monitor spindle housing temperature above 68C. Flush coolant heat exchanger filters and verify encoder feedback drift within 0.005mm.",
            summary="Flush coolant exchanger filters if CNC 03 spindle exceeds 68C.",
            language_code="en-IN",
            translations_json={
                "en-IN": "Flush coolant exchanger filters if CNC 03 spindle exceeds 68C.",
                "hi-IN": "यदि CNC 03 स्पिंडल तापमान 68C से अधिक हो तो कूलेंट हीट एक्सचेंजर फ़िल्टर साफ करें।",
            },
            extracted_json={"fault_codes": ["THM-SPN-03"], "repair_steps": ["Inspect coolant level", "Backflush exchanger filter"], "spare_parts": ["ENC-KUKA-5V"], "safety_warnings": ["Allow spindle full stop before opening guard"]},
            tags_json=["cnc", "spindle", "temperature"],
            consent_granted=True,
            status="approved",
            author_name="Priya Nair",
            reviewed_by="Karthik R.",
            reviewed_at=now - timedelta(days=7),
        ),
    ]
    db.add_all(docs)
    for doc in docs:
        _add_node(db, id=doc.id, org_id=org_id, node_type="experience", label=doc.title, site_id=site_id, pos_x=0, pos_y=0, pos_z=0, properties_json={"doc_type": doc.doc_type, "language_code": doc.language_code})
        if doc.asset_id:
            _add_edge(db, org_id, f"edge-doc-{doc.asset_id}-{doc.id}"[:96], doc.asset_id, doc.id, "documented_by")

    # Sample Workflow + Version
    wf_graph = {
        "nodes": [
            {"id": "n1", "type": "trigger", "position": {"x": 80, "y": 140}, "data": {"label": "Voice Trigger (ta-IN)", "agent": "VoiceAgent"}},
            {"id": "n2", "type": "condition", "position": {"x": 320, "y": 140}, "data": {"label": "Vibration > 4.5 mm/s (5m)", "agent": "MonitoringAgent"}},
            {"id": "n3", "type": "action", "position": {"x": 580, "y": 60}, "data": {"label": "Check SKF-6205 Stock", "agent": "InventoryAgent"}},
            {"id": "n4", "type": "action", "position": {"x": 580, "y": 210}, "data": {"label": "Draft SAP M2 Ticket", "agent": "ERPAgent"}},
            {"id": "n5", "type": "governance", "position": {"x": 840, "y": 140}, "data": {"label": "Human Approval Gate", "agent": "GovernanceAgent"}},
        ],
        "edges": [
            {"id": "e1", "source": "n1", "target": "n2", "label": "compile"},
            {"id": "e2", "source": "n2", "target": "n3", "label": "sustained_breach"},
            {"id": "e3", "source": "n2", "target": "n4", "label": "alert"},
            {"id": "e4", "source": "n3", "target": "n5", "label": "stock_checked"},
            {"id": "e5", "source": "n4", "target": "n5", "label": "draft_created"},
        ],
    }
    wf_rule = {
        "asset_id": "m-press-12",
        "signal": "vibration_mm_s",
        "operator": ">",
        "threshold": 4.5,
        "duration_seconds": 300,
        "actions": ["notify_maintenance", "check_spare_parts", "draft_sap_notification"],
        "requires_approval": True,
        "plc_write": False,
    }
    db.add(
        EnterpriseWorkflow(
            id="wf-ch-vib-press12",
            org_id=org_id,
            name="Press 12 Continuous Vibration Guard",
            description="Machine 12 vibration continuous ah five minutes limit cross panna maintenance team ku inform panni spare parts check panni SAP draft create pannu.",
            asset_id="m-press-12",
            language_code="ta-IN",
            status="active",
            current_version=1,
            active_version=1,
            created_by="local:operator",
            approved_by="local:supervisor",
            approved_at=now - timedelta(days=1),
            graph_json=wf_graph,
            rule_spec_json=wf_rule,
            last_simulation_json={
                "passed": True,
                "scenarios": {
                    "brief_spike": {"triggered": False, "verdict": "ignored_transient"},
                    "sustained_breach": {"triggered": True, "verdict": "draft_alert_opened"},
                    "sensor_gap": {"triggered": False, "verdict": "held_on_stale_data"},
                },
            },
        )
    )
    db.add(
        WorkflowVersion(
            id="wfv-ch-vib-press12-1",
            org_id=org_id,
            workflow_id="wf-ch-vib-press12",
            version=1,
            status="active",
            graph_json=wf_graph,
            rule_spec_json=wf_rule,
            simulation_json={"passed": True},
            created_by="local:operator",
            approved_by="local:supervisor",
            change_note="Initial Tamil/Tanglish voice-compiled monitoring pipeline.",
        )
    )

    # Seed telemetry curves and run predictive engine so RUL/drift/SAP draft are real
    for step in range(18):
        ts = now - timedelta(minutes=(17 - step) * 5)
        db.add(
            EnterpriseTelemetry(
                org_id=org_id,
                asset_id="m-press-12",
                signal_name="vibration_mm_s",
                value=round(2.4 + step * 0.16, 3),
                unit="mm/s",
                quality="good",
                protocol="modbus_tcp",
                connector_id="conn-modbus-tcp",
                gateway_id="gw-chennai-01",
                batch_id=f"seed-batch-press-{step}",
                recorded_at=ts,
            )
        )
        db.add(
            EnterpriseTelemetry(
                org_id=org_id,
                asset_id="m-cnc-03",
                signal_name="temperature_c",
                value=round(48.0 + (step % 3) * 0.4, 2),
                unit="C",
                quality="good",
                protocol="opc_ua",
                connector_id="conn-opcua",
                gateway_id="gw-chennai-01",
                batch_id=f"seed-batch-cnc-{step}",
                recorded_at=ts,
            )
        )
    db.flush()
    evaluate_and_persist_forecast(db, org_id, "m-press-12", "vibration_mm_s")
    evaluate_and_persist_forecast(db, org_id, "m-cnc-03", "temperature_c")

    # Seed Handover
    db.add(
        EnterpriseHandover(
            id="ho-ch-001",
            org_id=org_id,
            site_id=site_id,
            line_id="line-ev-chassis",
            from_shift="Shift C (Night)",
            to_shift="Shift A (Morning)",
            outgoing_lead="Arjun Verma",
            incoming_lead="Meera Krishnan",
            language_code="ta-IN",
            summary="Press 12 vibration showed gradual upward drift toward 5.1 mm/s. Draft SAP M2 notification generated; hydraulic seal kit HYD-SEAL-88 is out of stock (7d lead time). CNC 03 and Robot 07 nominal.",
            incident_ids_json=[],
            citations_json=[{"type": "asset", "id": "m-press-12", "label": "Hydraulic Press 12"}],
        )
    )


def _seed_pune_pharma(db: Session) -> None:
    org_id = "org-pune-pharma"
    site_id = "pune-pharma"
    now = datetime.now(timezone.utc)

    db.add(
        Organisation(
            id=org_id,
            slug="pune-pharma-electronics",
            name="Kriyant Pune Pharma & Electronics Plant",
            industry="pharmaceutical",
            region="Maharashtra, IN",
            default_language="mr-IN",
            operating_mode="enterprise",
            settings_json={"sap_plant": "2020", "currency": "INR", "gmp_validated": True},
        )
    )
    db.flush()
    seed_org_governance(db, org_id)

    db.add_all(
        [
            Department(id="dept-pu-bio", org_id=org_id, site_id=site_id, name="API Bio-Reactor Suite", code="BIO", head_name="Dr. Sneha Kulkarni"),
            Warehouse(id="wh-pu-gmp", org_id=org_id, site_id=site_id, code="WH-PU-01", name="Pune GMP Cold Spares", warehouse_type="cold_spares", sap_plant_code="2020", sap_sloc="0002"),
            EdgeGateway(id="gw-pune-01", org_id=org_id, site_id=site_id, name="Pune GMP Edge Gateway 01", endpoint_url="http://127.0.0.1:8041", zone="OT-GMP-VLAN-12", status="online", buffer_depth=12, buffer_capacity=50000, last_heartbeat_at=now),
            UniversalConnector(id="conn-pu-opcua", org_id=org_id, gateway_id="gw-pune-01", name="Reactor OPC UA GMP Mirror", protocol="opc_ua", endpoint="opc.tcp://10.24.2.10:4840", mode="simulated", status="connected", read_only=True, asset_bindings_json=["m-reactor-02", "m-turbine-01"], last_tested_at=now),
        ]
    )

    _add_node(db, id="org-node-pune", org_id=org_id, node_type="org", label="Pune Pharma & Electronics Plant", site_id=site_id, pos_x=0, pos_y=0, pos_z=0)
    _add_node(db, id="line-pu-api", org_id=org_id, node_type="line", label="Sterile API Synthesis Line", parent_id="org-node-pune", site_id=site_id, line_id="line-pu-api", pos_x=0, pos_y=120, pos_z=0)

    pune_assets = [
        ("m-reactor-02", "Jacketed Bio-Reactor 02", "reactor", "nominal", 93.0, 480.0, -6, 0, 0),
        ("m-turbine-01", "Clean-Steam Turbine 01", "turbine", "warning", 74.0, 82.0, -2, 0, 2),
        ("m-loom-05", "SMT Mesh Precision Loom 05", "loom", "nominal", 90.5, 360.0, 3, 0, -1),
        ("m-pu-rack-02", "GMP Cold Storage Rack 02", "rack", "nominal", 98.0, 720.0, 7, 0, 1),
    ]
    for aid, label, arch, status, health, rul, x, y, z in pune_assets:
        _add_node(
            db,
            id=aid,
            org_id=org_id,
            node_type="asset",
            label=label,
            parent_id="line-pu-api",
            site_id=site_id,
            line_id="line-pu-api",
            archetype=arch,
            status=status,
            health_score=health,
            rul_hours=rul,
            pos_x=float(x),
            pos_y=float(y),
            pos_z=float(z),
            properties_json={
                "connector_id": "conn-pu-opcua",
                "protocol": "opc_ua",
                "read_only": True,
                "limits": {"temperature_c": {"nominal": 37.0, "warning": 42.0, "critical": 48.0}},
            },
        )
        _add_edge(db, org_id, f"edge-pu-c-{aid}", "line-pu-api", aid, "contains")

    _add_edge(db, org_id, "edge-pu-f1", "m-reactor-02", "m-turbine-01", "feeds")
    _add_edge(db, org_id, "edge-pu-f2", "m-turbine-01", "m-loom-05", "feeds")
    _add_edge(db, org_id, "edge-pu-f3", "m-loom-05", "m-pu-rack-02", "feeds")

    db.add(
        SparePart(
            id="part-pu-gasket",
            org_id=org_id,
            sku="GMP-PTFE-40",
            name="PTFE Sanitary Flange Gasket 40mm",
            category="gasket",
            warehouse_id="wh-pu-gmp",
            quantity_on_hand=14,
            reorder_point=5,
            lead_time_days=3,
            unit_cost_inr=950.0,
            sap_material_no="MAT-200101",
            compatible_assets_json=["m-reactor-02"],
            last_sap_sync_at=now,
        )
    )
    db.add(
        ProductionOrder(
            id="po-pu-991",
            org_id=org_id,
            order_no="BATCH-PU-991",
            line_id="line-pu-api",
            product_name="Sterile Excipient Lot B-991",
            target_qty=1200,
            completed_qty=640,
            downtime_cost_per_hour=240000.0,
            due_at=now + timedelta(hours=12),
            status="in_progress",
            priority="critical",
            asset_ids_json=["m-reactor-02", "m-turbine-01"],
        )
    )
    db.add(
        ShiftSchedule(
            id="shift-pu-a",
            org_id=org_id,
            site_id=site_id,
            line_id="line-pu-api",
            shift_name="GMP Shift A",
            start_time="07:00",
            end_time="15:00",
            lead_name="Dr. Sneha Kulkarni",
            on_shift_technicians_json=[
                {"name": "Omkar Joshi", "role": "engineer", "skills": ["reactor", "turbine", "instrumentation"], "available": True},
            ],
            qualifications_json=["gmp_annex11"],
            active_workflow_ids_json=[],
            is_current=True,
        )
    )
    db.add(
        ExperienceDocument(
            id="exp-pu-reactor-clean",
            org_id=org_id,
            asset_id="m-reactor-02",
            doc_type="sop",
            title="Bio-Reactor 02 CIP Steam Validation Check",
            content="Verify clean-steam turbine pressure remains steady before releasing jacketed reactor 02.",
            summary="Confirm clean-steam pressure before CIP cycle.",
            language_code="mr-IN",
            translations_json={"en-IN": "Verify clean-steam turbine pressure before releasing Reactor 02."},
            tags_json=["reactor", "gmp", "turbine"],
            consent_granted=True,
            status="approved",
            author_name="Omkar Joshi",
            reviewed_by="Dr. Sneha Kulkarni",
            reviewed_at=now - timedelta(days=2),
        )
    )
    db.add(
        PredictiveForecast(
            id="pred-pune-turb-temp",
            org_id=org_id,
            asset_id="m-turbine-01",
            signal_name="temperature_c",
            health_score=74.0,
            rul_hours=82.0,
            rul_low_hours=64.0,
            rul_high_hours=102.0,
            drift_score=0.41,
            ewma_value=41.2,
            z_score=1.8,
            cusum_pos=3.4,
            trend_slope=0.14,
            confidence=0.82,
            estimator="linear_exponential_blend",
            severity="warning",
            excursion_state="drifting",
            recommended_action="Inspect steam trap condensation drain during next planned window.",
            computed_at=now,
        )
    )
    db.add(
        SAPNotification(
            id="sap-pu-001",
            org_id=org_id,
            idempotency_key="seed:pune:m-turbine-01",
            asset_id="m-turbine-01",
            notification_type="M2",
            priority="2",
            title="[DRAFT] Clean-Steam Turbine 01 temperature drift inspection",
            description="GMP preventive check recommended before batch lot switch.",
            source="predictive_engine",
            status="draft",
            sync_status="draft_local",
            payload_json={},
        )
    )
    db.add(
        EnterpriseIncident(
            id="inc-pu-001",
            org_id=org_id,
            asset_id="m-turbine-01",
            title="Steam turbine thermal drift warning",
            description="Gradual rise detected on Turbine 01 outlet sensor.",
            severity="warning",
            status="open",
            signal_name="temperature_c",
            peak_value=41.8,
            assigned_to="Omkar Joshi",
            shift_name="GMP Shift A",
            sap_notification_id="sap-pu-001",
        )
    )
