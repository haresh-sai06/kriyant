from datetime import timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app import auth
from app.database import get_db
from app.engine import build_simulated_telemetry, record_audit
from app.models import AssetProfile, DurableJob, Machine, MonitoringRule, SensorReading, utcnow
from app.queue import enqueue_job, process_one_job
from app.schemas import SimulateTelemetryRequest, SimulateTelemetryResponse, TelemetryEvent

router = APIRouter()


@router.post("/api/twins/{machine_id}/machine/samples", status_code=202)
@router.post("/api/twins/{machine_id}/machine/readings", status_code=202)
def ingest_reading(machine_id: str, event: TelemetryEvent, db: Session = Depends(get_db)) -> dict[str, Any]:
    machine = db.scalar(select(Machine).where(Machine.id == machine_id).with_for_update())
    if machine is None:
        raise HTTPException(status_code=404, detail="Machine not found.")
    profile = db.get(AssetProfile, machine_id)
    if profile and profile.source != "gateway":
        raise HTTPException(409, "Simulation assets cannot ingest gateway readings.")
    metric = machine.approved_limits_json.get(event.metric)
    if not metric or event.unit != metric.get("unit"):
        raise HTTPException(status_code=422, detail="Unknown metric or incorrect unit for this machine.")
    key = f"reading:{machine_id}:{event.event_id}"
    existing = db.scalar(select(DurableJob).where(DurableJob.dedupe_key == key))
    if existing is not None:
        return {"job_id": existing.id, "duplicate": True}
    if event.recorded_at > utcnow() + timedelta(seconds=5):
        raise HTTPException(status_code=422, detail="Reading time is in the future.")
    reading = SensorReading(machine_id=machine_id, metric=event.metric, value=event.value,
                         recorded_at=event.recorded_at, source=f"sensor:{event.sensor_id}" if event.quality == "good" else event.quality)
    db.add(reading)
    db.flush()
    active = db.scalar(select(MonitoringRule).where(
        MonitoringRule.machine_id == machine_id, MonitoringRule.metric == event.metric,
        MonitoringRule.status == "active",
    ))
    job = enqueue_job(db, job_type="evaluate_rule", dedupe_key=key, payload={
        "machine_id": machine_id, "rule_id": active.id if active else None,
        "events": [{"id": key, "at": event.recorded_at.isoformat(), "value": event.value, "quality": event.quality}],
        "metric": event.metric, "recorded_at": event.recorded_at.isoformat(), "live_reading": True,
    })
    db.commit()
    return {"job_id": job.id, "duplicate": False}


@router.post("/api/simulator/telemetry", response_model=SimulateTelemetryResponse)
def simulate_telemetry(
    req: SimulateTelemetryRequest,
    db: Session = Depends(get_db),
) -> SimulateTelemetryResponse:
    machine = db.get(Machine, req.machine_id)
    if machine is None:
        raise HTTPException(status_code=404, detail=f"Machine '{req.machine_id}' not found.")

    profile = db.get(AssetProfile, req.machine_id)
    if profile and profile.source != "simulation":
        raise HTTPException(409, "Simulation is disabled for gateway assets.")
    active_rule = db.scalar(
        select(MonitoringRule)
        .where(MonitoringRule.machine_id == req.machine_id, MonitoringRule.status == "active")
        .order_by(MonitoringRule.version.desc())
    )
    metric = (active_rule.metric if active_rule and active_rule.metric else next(iter(machine.approved_limits_json)))
    threshold = float(active_rule.threshold if active_rule and active_rule.threshold is not None else machine.approved_limits_json[metric]["default_approved"])

    if req.clear_previous_readings and req.scenario != "recovery_repeat":
        db.execute(
            delete(SensorReading).where(
                SensorReading.machine_id == req.machine_id,
                SensorReading.metric == metric,
                SensorReading.source == "simulator",
            )
        )

    readings = build_simulated_telemetry(
        machine_id=req.machine_id,
        metric=metric,
        scenario=req.scenario,
        threshold=threshold,
    )
    db.add_all(readings)

    job = enqueue_job(
        db,
        job_type="evaluate_rule",
        payload={
            "machine_id": req.machine_id,
            "rule_id": active_rule.id if active_rule else None,
            "scenario": req.scenario,
            "events": [{"id": "sim:" + item.recorded_at.isoformat(), "at": item.recorded_at.isoformat(),
                        "value": item.value, "quality": "good"} for item in readings],
        },
    )
    record_audit(
        db,
        actor="telemetry-simulator",
        role="system",
        action="telemetry_injected",
        entity_type="machine",
        entity_id=req.machine_id,
        details={"scenario": req.scenario, "readings": len(readings), "job_id": job.id},
    )
    db.commit()

    worker_result: dict[str, Any] | None = None
    if req.process_immediately and not auth.INTEGRATED:
        worker_result = process_one_job(db, worker_id="api-inline-tick")

    return SimulateTelemetryResponse(
        machine_id=req.machine_id,
        scenario=req.scenario,
        readings_inserted=len(readings),
        job_id=job.id,
        worker_result=worker_result,
    )


@router.post("/api/worker/tick", dependencies=[Depends(auth.supervisor)])
def worker_tick(db: Session = Depends(get_db)) -> dict[str, Any]:
    if auth.INTEGRATED:
        raise HTTPException(409, "The independent runtime owns this queue.")
    result = process_one_job(db, worker_id="manual-worker-tick")
    if result is None:
        return {"processed": False, "message": "No pending durable jobs in queue."}
    return {"processed": True, "result": result}
