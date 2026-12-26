"""Demo simulator. Synthetic readings stay in preview rows until bindings exist.

This module does not write ``samples``, incidents, or approved limits. A
failed or paused emitter does not invent success. The clock is injectable.
Restart advances the checkpoint to the current instant and emits one
observation, never a catch-up burst.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from hashlib import sha256
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.errors import V1Error
from app.v1.ops.models import (
    Candidate,
    Connection,
    DiscoveryRun,
    OpsJob,
    SimEmitter,
    SimPreviewPoint,
)
from app.v1.store import as_utc, iso_z, new_id, utcnow

MANIFEST_PACK = "sim-manifest-1"
CADENCE_S = 5
PREVIEW_CAP = 6
SCENARIOS = (
    "normal",
    "gradual_rise",
    "sustained_high",
    "bad_quality",
    "dropout",
    "recovery",
    "mode_change",
)
INDUSTRIES = ("automotive", "robotics", "other")
UNSUPPORTED_TRANSPORT = "Unsupported transport. Only Simulation is selectable until a later phase."


def _signal(tag: str, alias: str, unit: str | None, canonical: str, *, ambiguous: bool = False) -> dict:
    return {
        "tag": tag,
        "rawAlias": alias,
        "unit": unit,
        "canonical": canonical,
        "mode": "production",
        "cadenceS": CADENCE_S,
        "ambiguous": ambiguous,
        "unitMissing": unit is None,
    }


def _device(key: str, label: str, kind: str, signals: list[dict], *, optional: bool = False) -> dict:
    return {
        "deviceKey": key,
        "label": label,
        "equipmentClass": kind,
        "optional": optional,
        "unclassified": kind == "unclassified",
        "signals": signals,
    }


def automotive_manifest() -> dict:
    return {
        "version": "automotive-1",
        "pack": MANIFEST_PACK,
        "industry": "automotive",
        "demo": True,
        "identity": "simulator",
        "cadenceS": CADENCE_S,
        "fictionalLimits": {
            "approved": False,
            "label": "Fictional demo references. Not approved runtime limits.",
            "vibrationRmss": "8 mm/s",
            "oilTemperatureC": "65 C",
            "pressureBar": "180 bar",
        },
        "devices": [
            _device(
                "FDR-1",
                "Feeder",
                "feeder",
                [
                    _signal("throughput", "FEED_THRU", "pcs/min", "throughput"),
                    _signal("motor_current", "FDR_I_MOT", "A", "motor_current"),
                ],
            ),
            _device(
                "PRS-1",
                "Hydraulic press",
                "hydraulic_press",
                [
                    _signal("vibration_rms", "PRS_VIB_RMS", "mm/s", "vibration_rms"),
                    _signal("oil_temperature", "PRS_OIL_T", "C", "oil_temperature"),
                    _signal("pressure", "PRS_HYD_P", "bar", "pressure"),
                ],
            ),
            _device(
                "CNV-1",
                "Conveyor",
                "conveyor",
                [
                    _signal("speed", "CNV_SPD", "m/min", "speed"),
                    _signal("current", "CNV_I", "A", "current"),
                ],
            ),
            _device(
                "AX2",
                "Unclassified device",
                "unclassified",
                [_signal("AX2_X", "AX2_X", None, "unresolved", ambiguous=True)],
                optional=True,
            ),
        ],
    }


def robotics_manifest() -> dict:
    return {
        "version": "robotics-1",
        "pack": MANIFEST_PACK,
        "industry": "robotics",
        "demo": True,
        "identity": "simulator",
        "cadenceS": CADENCE_S,
        "fictionalLimits": {
            "approved": False,
            "label": "Fictional demo references. Not approved runtime limits.",
            "jointTorqueNm": "40 N·m",
            "positionErrorMm": "1.5 mm",
        },
        "devices": [
            _device(
                "ARM-1",
                "Robot arm",
                "robot_arm",
                [
                    _signal("joint_torque", "ARM_TQ_J2", "N·m", "joint_torque"),
                    _signal("position_error", "ARM_POS_ERR", "mm", "position_error"),
                    _signal("servo_current", "ARM_I_SRV", "A", "servo_current"),
                    _signal("cycle_duration", "ARM_CYC_S", "s", "cycle_duration"),
                ],
            ),
            _device(
                "INS-1",
                "Inspection station",
                "inspection_station",
                [
                    _signal("reject_count", "INS_REJ_N", "count", "reject_count"),
                    _signal("cycle_duration", "INS_CYC_S", "s", "cycle_duration"),
                ],
            ),
            _device(
                "RX7",
                "Unclassified device",
                "unclassified",
                [_signal("RX7_SIG", "RX7_SIG", None, "unresolved", ambiguous=True)],
                optional=True,
            ),
        ],
    }


def other_manifest() -> dict:
    """Industry hint Other. One unclassified device. No guessed machine class."""
    return {
        "version": "other-1",
        "pack": MANIFEST_PACK,
        "industry": "other",
        "demo": True,
        "identity": "simulator",
        "cadenceS": CADENCE_S,
        "fictionalLimits": {
            "approved": False,
            "label": "Fictional demo references. Not approved runtime limits.",
        },
        "devices": [
            _device(
                "UNK-1",
                "Unclassified device",
                "unclassified",
                [_signal("UNK_TAG", "UNK_TAG", None, "unresolved", ambiguous=True)],
                optional=True,
            ),
        ],
    }


def manifest_for(industry: str | None) -> dict:
    hint = (industry or "other").strip().lower()
    if hint == "automotive":
        return automotive_manifest()
    if hint == "robotics":
        return robotics_manifest()
    if hint == "other":
        return other_manifest()
    raise V1Error(422, "validation", "Industry hint must be automotive, robotics, or other.")


def code_prefix(connection_id: str, industry: str | None) -> str:
    hint = (industry or "other").strip().lower()
    token = {"automotive": "AUTO", "robotics": "ROB", "other": "OTH"}.get(hint, "OTH")
    return f"SIM-{token}-{connection_id.replace('-', '')[:8].upper()}"


def _unit_float(seed: str, device: str, tag: str, seq: int) -> float:
    digest = sha256(f"{seed}|{device}|{tag}|{seq}".encode()).digest()
    return digest[0] / 255.0


def observe(seed: str, device: str, tag: str, seq: int, scenario: str, unit: str | None) -> dict | None:
    """One deterministic observation. Dropout returns None. Values stay finite."""
    if scenario not in SCENARIOS:
        raise V1Error(422, "validation", "Unknown simulator scenario.")
    wobble = _unit_float(seed, device, tag, seq)
    baseline = 10 + (int(sha256(f"{device}|{tag}".encode()).hexdigest()[:2], 16) % 20)
    high = baseline * 2
    if scenario == "dropout":
        return None
    if scenario == "gradual_rise":
        value = baseline + min(seq, 20) * 0.5 + wobble
    elif scenario == "sustained_high":
        value = high + wobble
    elif scenario == "recovery":
        value = high + wobble if seq < 2 else baseline + wobble
    else:
        value = baseline + wobble
    if scenario == "bad_quality" or (scenario == "recovery" and seq < 2):
        quality = "bad"
    else:
        quality = "good"
    if scenario == "mode_change":
        mode = "idle" if seq % 4 == 0 else "production"
    else:
        mode = "production"
    if unit is None:
        quality = "uncertain"
    number = Decimal(str(round(value, 4)))
    if not number.is_finite():
        raise V1Error(422, "validation", "Simulator produced a non-finite value.")
    return {
        "value": format(number, "f"),
        "unit": unit,
        "quality": quality,
        "mode": mode,
    }


def _load_connection(db: Session, site_id: str, line_id: str | None, connection_id: str) -> Connection:
    row = db.scalar(select(Connection).where(Connection.site_id == site_id, Connection.id == connection_id))
    if row is None or (line_id and row.line_id != line_id):
        from app.v1.store import unavailable as deny
        from app.v1.store import Actor

        deny(db, Actor(user_id="", site_id=site_id, site_code="", line_id=line_id, trace_id=""))
    return row


def require_simulation(row: Connection) -> None:
    if row.kind != "simulator":
        raise V1Error(422, "validation", UNSUPPORTED_TRANSPORT)


def ensure_emitter(db: Session, row: Connection, *, now: datetime | None = None) -> tuple[SimEmitter, bool]:
    """One emitter per connection. A second call returns the same row."""
    existing = db.scalar(
        select(SimEmitter).where(SimEmitter.site_id == row.site_id, SimEmitter.connection_id == row.id)
    )
    if existing is not None:
        return existing, False
    moment = as_utc(now or utcnow())
    emitter = SimEmitter(
        site_id=row.site_id,
        connection_id=row.id,
        status="idle",
        seed=row.id,
        scenario="normal",
        scenario_run_id=new_id(),
        scenario_at=moment,
        seq=0,
        next_observed_at=None,
        clock_mode="live",
        cadence_s=CADENCE_S,
    )
    db.add(emitter)
    db.flush()
    return emitter, True


def _active_job(db: Session, site_id: str, dedup_key: str) -> OpsJob | None:
    return db.scalar(
        select(OpsJob).where(
            OpsJob.site_id == site_id,
            OpsJob.dedup_key == dedup_key,
            OpsJob.status.in_(("queued", "leased")),
        )
    )


def enqueue(db: Session, row: Connection, kind: str, dedup_key: str, payload: dict, *, not_before: datetime | None = None) -> tuple[OpsJob, bool]:
    existing = _active_job(db, row.site_id, dedup_key)
    if existing is not None:
        return existing, True
    job = OpsJob(
        site_id=row.site_id,
        line_id=row.line_id,
        kind=kind,
        status="queued",
        dedup_key=dedup_key,
        payload=payload,
        attempts=0,
        not_before=as_utc(not_before or utcnow()),
    )
    db.add(job)
    db.flush()
    return job, False


def apply_manifest(db: Session, row: Connection) -> dict:
    document = manifest_for(row.industry_hint)
    row.manifest_version = document["version"]
    row.manifest_json = document
    row.code_prefix = row.code_prefix or code_prefix(row.id, row.industry_hint)
    return document


def discover(db: Session, row: Connection) -> dict:
    """Store the versioned manifest and candidates. Idempotent on scan key."""
    require_simulation(row)
    document = apply_manifest(db, row)
    scan_key = f"sim:{document['version']}"
    run = db.scalar(
        select(DiscoveryRun).where(
            DiscoveryRun.site_id == row.site_id,
            DiscoveryRun.connection_id == row.id,
            DiscoveryRun.scan_key == scan_key,
        )
    )
    created = False
    if run is None:
        run = DiscoveryRun(
            site_id=row.site_id,
            connection_id=row.id,
            scan_key=scan_key,
            status="completed",
        )
        db.add(run)
        db.flush()
        created = True
        for device in document["devices"]:
            for signal in device["signals"]:
                db.add(
                    Candidate(
                        site_id=row.site_id,
                        discovery_run_id=run.id,
                        connection_id=row.id,
                        external_device_key=device["deviceKey"],
                        tag_key=signal["rawAlias"],
                        confidence=None if signal["unitMissing"] or signal["ambiguous"] else Decimal("1.0000"),
                        mapping_state="unmatched",
                    )
                )
        db.flush()
    from app.v1.ops.discovery import sync_discovery

    sync_discovery(db, row, run)
    candidates = list(
        db.scalars(select(Candidate).where(Candidate.discovery_run_id == run.id, Candidate.site_id == row.site_id))
    )
    row.lifecycle = "discovered"
    row.last_error = None
    row.transport_state = "reachable"
    return {
        "discoveryRunId": run.id,
        "scanKey": run.scan_key,
        "created": created,
        "status": run.status,
        "deviceCount": len(document["devices"]),
        "signalCount": len(candidates),
        "unclassified": sum(1 for device in document["devices"] if device["unclassified"]),
        "manifestVersion": document["version"],
    }


def _point_exists(db: Session, emitter: SimEmitter, device: str, tag: str, seq: int) -> bool:
    found = db.scalar(
        select(SimPreviewPoint.id).where(
            SimPreviewPoint.connection_id == emitter.connection_id,
            SimPreviewPoint.device_key == device,
            SimPreviewPoint.tag_key == tag,
            SimPreviewPoint.seq == seq,
        )
    )
    return found is not None


def emit_one(db: Session, row: Connection, emitter: SimEmitter, *, now: datetime, replay_run_id: str | None = None) -> int:
    """Emit the next checkpoint only. A late restart does not backfill."""
    if emitter.status == "paused":
        return 0
    if int(emitter.seq or 0) >= PREVIEW_CAP and replay_run_id is None:
        emitter.status = "preview_complete"
        return 0
    moment = as_utc(now)
    if emitter.clock_mode == "virtual":
        if emitter.virtual_now is None or as_utc(emitter.virtual_now) > moment:
            row.last_error = "Virtual clock is ahead of the server clock."
            return 0
        stamp = as_utc(emitter.virtual_now)
    else:
        due = as_utc(emitter.next_observed_at) if emitter.next_observed_at else moment
        # Skip any gap. One observation at the current instant.
        if due < moment - timedelta(seconds=CADENCE_S):
            due = moment
        if due > moment:
            return 0
        stamp = due
    if stamp > moment:
        row.last_error = "Refusing a future-dated simulator event."
        return 0
    document = row.manifest_json or manifest_for(row.industry_hint)
    seq = int(emitter.seq or 0)
    written = 0
    run_id = replay_run_id or emitter.scenario_run_id
    for device in document["devices"]:
        for signal in device["signals"]:
            if _point_exists(db, emitter, device["deviceKey"], signal["rawAlias"], seq):
                continue
            reading = observe(emitter.seed, device["deviceKey"], signal["rawAlias"], seq, emitter.scenario, signal["unit"])
            if reading is None:
                continue
            db.add(
                SimPreviewPoint(
                    site_id=row.site_id,
                    connection_id=row.id,
                    emitter_id=emitter.id,
                    device_key=device["deviceKey"],
                    tag_key=signal["rawAlias"],
                    seq=seq,
                    value_text=reading["value"],
                    unit=reading["unit"],
                    quality=reading["quality"],
                    mode=reading["mode"],
                    observed_at=stamp,
                    scenario=emitter.scenario,
                    run_id=run_id,
                    demo=True,
                )
            )
            written += 1
    emitter.seq = seq + 1
    emitter.next_observed_at = stamp + timedelta(seconds=CADENCE_S)
    emitter.status = "preview" if emitter.seq < PREVIEW_CAP or replay_run_id else "preview_complete"
    row.last_sample_at = stamp
    row.last_contact_at = moment
    row.last_error = None
    db.flush()
    return written


def preview_tick(db: Session, row: Connection, *, now: datetime | None = None) -> int:
    emitter, _created = ensure_emitter(db, row, now=now)
    if row.manifest_json is None:
        apply_manifest(db, row)
    return emit_one(db, row, emitter, now=now or utcnow())


def set_scenario(db: Session, emitter: SimEmitter, scenario: str, *, now: datetime) -> None:
    if scenario not in SCENARIOS:
        raise V1Error(422, "validation", "Unknown simulator scenario.")
    emitter.scenario = scenario
    emitter.scenario_run_id = new_id()
    emitter.scenario_at = as_utc(now)
    # Keep seq. Past preview points stay under the previous run id.


def replay_isolated(db: Session, row: Connection, steps: int, *, now: datetime) -> dict:
    """Write replay points on a private sequence band so live checkpoints stay put."""
    require_simulation(row)
    if steps < 1 or steps > 12:
        raise V1Error(422, "validation", "Replay steps must be from 1 to 12.")
    if row.manifest_json is None:
        apply_manifest(db, row)
    emitter, _created = ensure_emitter(db, row, now=now)
    moment = as_utc(now)
    run_id = new_id()
    document = row.manifest_json
    written = 0
    base = 1000 + int(emitter.seq or 0) * 0
    for offset in range(steps):
        stamp = moment - timedelta(seconds=CADENCE_S * (steps - offset))
        if stamp > moment:
            continue
        seq = base + offset
        for device in document["devices"]:
            for signal in device["signals"]:
                if _point_exists(db, emitter, device["deviceKey"], signal["rawAlias"], seq):
                    continue
                reading = observe(
                    emitter.seed,
                    device["deviceKey"],
                    signal["rawAlias"],
                    offset,
                    emitter.scenario,
                    signal["unit"],
                )
                if reading is None:
                    continue
                db.add(
                    SimPreviewPoint(
                        site_id=row.site_id,
                        connection_id=row.id,
                        emitter_id=emitter.id,
                        device_key=device["deviceKey"],
                        tag_key=signal["rawAlias"],
                        seq=seq,
                        value_text=reading["value"],
                        unit=reading["unit"],
                        quality=reading["quality"],
                        mode=reading["mode"],
                        observed_at=stamp,
                        scenario=emitter.scenario,
                        run_id=run_id,
                        demo=True,
                    )
                )
                written += 1
    db.flush()
    return {
        "runId": run_id,
        "points": written,
        "steps": steps,
        "futureDated": False,
        "cadenceS": CADENCE_S,
        "liveCheckpoint": int(emitter.seq or 0),
    }


def preview_summary(db: Session, row: Connection) -> dict:
    points = list(
        db.scalars(
            select(SimPreviewPoint).where(
                SimPreviewPoint.site_id == row.site_id,
                SimPreviewPoint.connection_id == row.id,
            )
        )
    )
    emitter = db.scalar(
        select(SimEmitter).where(SimEmitter.site_id == row.site_id, SimEmitter.connection_id == row.id)
    )
    return {
        "emitterStatus": emitter.status if emitter else "absent",
        "scenario": emitter.scenario if emitter else None,
        "scenarioRunId": emitter.scenario_run_id if emitter else None,
        "scenarioAt": iso_z(emitter.scenario_at) if emitter and emitter.scenario_at else None,
        "seq": int(emitter.seq or 0) if emitter else 0,
        "cadenceS": CADENCE_S,
        "previewCap": PREVIEW_CAP,
        "pointCount": len(points),
        "incidentsCreated": 0,
        "writesSamples": False,
        "demo": True,
        "clockMode": emitter.clock_mode if emitter else "live",
    }


def job_progress(db: Session, row: Connection) -> dict:
    jobs = list(
        db.scalars(
            select(OpsJob)
            .where(OpsJob.site_id == row.site_id, OpsJob.line_id == row.line_id, OpsJob.kind.in_(("sim.discover", "sim.preview")))
            .order_by(OpsJob.created_at.desc())
        )
    )
    related = [job for job in jobs if (job.payload or {}).get("connectionId") == row.id][:5]
    return {
        "jobs": [
            {
                "jobId": job.id,
                "kind": job.kind,
                "status": job.status,
                "lastError": job.last_error,
                "attempts": job.attempts,
            }
            for job in related
        ]
    }


def handle_discover(db: Session, job: OpsJob) -> None:
    payload = dict(job.payload or {})
    if payload.get("completed") is True:
        return
    row = db.scalar(select(Connection).where(Connection.site_id == job.site_id, Connection.id == payload.get("connectionId")))
    if row is None:
        raise RuntimeError("connection missing")
    summary = discover(db, row)
    payload.update(summary)
    payload["completed"] = True
    job.payload = payload
    emitter, _created = ensure_emitter(db, row)
    if emitter.status != "paused":
        emitter.status = "preview"
        enqueue(
            db,
            row,
            "sim.preview",
            f"sim.preview:{row.id}:{int(emitter.seq or 0)}",
            {"connectionId": row.id},
        )


def handle_preview(db: Session, job: OpsJob) -> None:
    payload = dict(job.payload or {})
    if payload.get("completed") is True:
        return
    row = db.scalar(select(Connection).where(Connection.site_id == job.site_id, Connection.id == payload.get("connectionId")))
    if row is None:
        raise RuntimeError("connection missing")
    moment = utcnow()
    if payload.get("now"):
        moment = as_utc(datetime.fromisoformat(str(payload["now"]).replace("Z", "+00:00")))
    written = preview_tick(db, row, now=moment)
    emitter = db.scalar(select(SimEmitter).where(SimEmitter.connection_id == row.id))
    payload["written"] = written
    payload["seq"] = int(emitter.seq or 0) if emitter else 0
    payload["completed"] = True
    job.payload = payload
    if emitter and emitter.status == "preview" and int(emitter.seq or 0) < PREVIEW_CAP:
        enqueue(
            db,
            row,
            "sim.preview",
            f"sim.preview:{row.id}:{int(emitter.seq or 0)}",
            {"connectionId": row.id},
            not_before=as_utc(emitter.next_observed_at or moment),
        )


def register_handlers() -> None:
    from worker.ops_jobs import register

    from app.v1.ops.discovery import register_handlers as register_discovery

    register("sim.discover", handle_discover)
    register("sim.preview", handle_preview)
    register_discovery()
