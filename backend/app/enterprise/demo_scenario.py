"""Isolated, synthetic three-twin scenario for the dev deployment."""
from datetime import timezone
from math import sin

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db, SessionLocal
from app.enterprise.auth import require_permission, set_rls_org_context
from app.enterprise.models import (
    EnterpriseIncident, EnterpriseTelemetry, ExperienceDocument, KGNode,
    Organisation, ProductionOrder, ShiftSchedule, utcnow,
)
from app.enterprise.predictive import evaluate_and_persist_forecast

router = APIRouter(prefix="/v1/enterprise/demo-scenario")
PREFIX = "demo-cnc-"


def snapshot(node):
    if node is None:
        return {"loaded": False, "running": False}
    return {"loaded": True, "asset_id": node.id, **node.properties_json["scenario"]}


class Command(BaseModel):
    action: str


@router.get("")
def status(ctx=Depends(require_permission("twins:read")), db: Session = Depends(get_db)):
    return snapshot(db.get(KGNode, PREFIX + ctx.org_id))


@router.post("")
def control(body: Command, ctx=Depends(require_permission("twins:write")), db: Session = Depends(get_db)):
    org = db.scalar(select(Organisation).where(Organisation.id == ctx.org_id).with_for_update())
    if org is None:
        raise HTTPException(409, "Select a workspace first.")
    asset_id = PREFIX + org.id
    node = db.scalar(select(KGNode).where(KGNode.id == asset_id).with_for_update())
    if body.action == "load" and node is None:
        line = db.scalar(select(KGNode).where(KGNode.org_id == org.id, KGNode.node_type == "line").limit(1))
        if line is None or not line.site_id:
            raise HTTPException(409, "Create a site and line before loading the scenario.")
        suffix = org.id
        links = {"sop_id": f"demo-sop-{suffix}", "order_id": f"demo-order-{suffix}",
                 "incident_id": None, "running": False, "drift": False, "tick": 0}
        node = KGNode(id=asset_id, org_id=org.id, node_type="asset", label="Demo CNC Mill",
                      parent_id=line.id, line_id=line.id, site_id=line.site_id, archetype="cnc",
                      properties_json={"scenario": links})
        db.add(node)
        db.add(ExperienceDocument(id=links["sop_id"], org_id=org.id, asset_id=asset_id,
            title="Demo CNC bearing inspection SOP", doc_type="sop",
            content="[Page 1] Review the simulated vibration trend. Record the reading and inspection findings.",
            summary="Demo bearing inspection and documentation", status="approved",
            author_name="Synthetic demo", reviewed_by="Demo reference", reviewed_at=utcnow()))
        db.add(ProductionOrder(id=links["order_id"], org_id=org.id, line_id=line.id,
            order_no="DEMO-CNC-01", product_name="Demo CNC bracket", asset_ids_json=[asset_id]))
        for index, (start, end) in enumerate((("06:00", "14:00"), ("14:00", "22:00")), 1):
            db.add(ShiftSchedule(id=f"demo-shift-{index}-{suffix}", org_id=org.id,
                site_id=line.site_id, line_id=line.id, shift_name=f"Demo Shift {index}",
                start_time=start, end_time=end, lead_name=f"Demo Lead {index}", is_current=index == 1))
    elif body.action != "load":
        if node is None:
            raise HTTPException(409, "Load the demo scenario first.")
        state = dict(node.properties_json["scenario"])
        if body.action in {"start", "stop"}:
            state["running"] = body.action == "start"
            if state["running"]:
                state["remaining_ticks"] = 150
        elif body.action in {"process_on", "process_off", "experience_on", "experience_off"}:
            twin, value = body.action.split("_")
            if body.action == "process_on":
                order = db.get(ProductionOrder, state["order_id"])
                if order.completed_qty >= order.target_qty:
                    order.completed_qty = state["completed"] = 0
            state[twin] = value == "on"
            state[twin + "_ticks"] = 150
        elif body.action == "drift" and state["running"]:
            state["drift"] = True
        else:
            raise HTTPException(422, "Start the demo before injecting bearing drift.")
        node.properties_json = {**node.properties_json, "scenario": state}
    db.commit()
    return snapshot(node)


def advance_scenarios():
    with SessionLocal() as db:
        org_ids = list(db.scalars(select(Organisation.id)))
    for org_id in org_ids:
        with SessionLocal.begin() as db:
            set_rls_org_context(db, org_id)
            node = db.scalar(select(KGNode).where(KGNode.id == PREFIX + org_id).with_for_update())
            if node is None:
                continue
            state = dict(node.properties_json.get("scenario", {}))
            for twin in ("process", "experience"):
                if not state.get(twin):
                    continue
                state[twin + "_ticks"] -= 1
                state[twin] = state[twin + "_ticks"] > 0
                if twin == "process":
                    order = db.get(ProductionOrder, state["order_id"])
                    order.completed_qty = min(order.target_qty, order.completed_qty + 1)
                    state["completed"] = order.completed_qty
                    if order.completed_qty >= order.target_qty:
                        state[twin] = False
                else:
                    sop = db.get(ExperienceDocument, state["sop_id"])
                    state["consultations"] = state.get("consultations", 0) + 1
                    sop.extracted_json = {**sop.extracted_json, "simulated_consultations": state["consultations"]}
                node.properties_json = {**node.properties_json, "scenario": state}
            if not state.get("running"):
                continue
            state["tick"] += 1
            state["remaining_ticks"] -= 1
            if state["remaining_ticks"] == 0:
                state["running"] = False
            value = 2.4 + .15 * sin(state["tick"])
            if state["drift"]:
                state["drift_steps"] = state.get("drift_steps", 0) + 1
                value += min(6, state["drift_steps"] * .75)
            now = utcnow()
            state["last_reading_at"] = now.isoformat()
            db.add(EnterpriseTelemetry(org_id=org_id, asset_id=node.id, signal_name="vibration",
                   value=value, unit="mm/s", protocol="simulation", recorded_at=now))
            db.flush()
            evaluate_and_persist_forecast(db, org_id, node.id, "vibration", forecast_only=True)
            if value >= 7.5 and not state["incident_id"]:
                incident_id = f"demo-incident-{org_id}"
                db.add(EnterpriseIncident(id=incident_id, org_id=org_id, asset_id=node.id,
                    title="Demo CNC bearing vibration", description="Synthetic bearing drift crossed the demo limit.",
                    signal_name="vibration", peak_value=value, shift_name="Demo Shift 1",
                    evidence_json=[{"sop_id": state["sop_id"], "order_id": state["order_id"], "source": "simulation"}]))
                order = db.get(ProductionOrder, state["order_id"])
                order.status = "at_risk"
                state["incident_id"] = incident_id
                sop = db.get(ExperienceDocument, state["sop_id"])
                sop.extracted_json = {**sop.extracted_json, "demo_incident_id": incident_id}
            node.properties_json = {**node.properties_json, "scenario": state}
