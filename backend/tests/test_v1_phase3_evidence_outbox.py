"""Phase 3: concurrent evidence (T12) and crash-safe outbox resume (F14)."""

from __future__ import annotations

import asyncio
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_BACKEND = _ROOT / "backend"
for _path in (str(_ROOT), str(_BACKEND)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from sqlalchemy import func, select

from app.v1.store import (
    LESSON_APPROVED_ID,
    LESSON_RETIRED_ID,
    SIGNAL_S12_ID,
    SITE1_ID,
    Alert,
    Incident,
    Outbox,
    Step,
    Ticket,
    as_utc,
    bootstrap,
    create_v1_engine,
    seed_demo,
    session_factory,
)
from worker.excursion import run_once as evaluate_excursions
from worker.main import run_once
from worker.outbox import LEASE_S, STEP_ALERT, STEP_ERP, STEP_EVIDENCE, process_available

ORIGIN = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)


def _db():
    engine = bootstrap(create_v1_engine("sqlite://"))
    factory = session_factory(engine)
    session = factory()
    seed_demo(session)
    return session


def _sample(db, *, at: datetime, value: str, event_id: str) -> None:
    from app.v1.store import Sample

    db.add(
        Sample(
            site_id=SITE1_ID,
            signal_id=SIGNAL_S12_ID,
            event_id=event_id,
            observed_at=at,
            value=Decimal(value),
            quality="good",
        )
    )
    db.commit()


def _open_one_incident(db) -> None:
    at = ORIGIN
    end = ORIGIN + timedelta(seconds=360)
    step = 0
    while at <= end:
        _sample(db, at=at, value="8.4", event_id=f"p3-{step}")
        step += 1
        at += timedelta(seconds=10)
    assert evaluate_excursions(db) == 1


def _evidence_bundle(db) -> dict:
    step = db.scalar(select(Step).where(Step.name == STEP_EVIDENCE))
    assert step is not None
    assert step.outcome == "committed"
    assert step.evidence_refs
    return step.evidence_refs[0]


def test_t12_inventory_timeout_keeps_lessons_and_still_alerts():
    db = _db()
    _open_one_incident(db)
    calls = {"n": 0}

    async def slow_inventory(site_id: str, asset_id: str, signal_id: str):
        del site_id, asset_id, signal_id
        calls["n"] += 1
        await asyncio.sleep(1.0)
        return {"quantity": 0, "stock": 0}

    opened = run_once(
        db,
        worker_id="duty-worker",
        timeout_s=0.05,
        inventory_fetcher=slow_inventory,
        now=datetime(2026, 1, 1, 18, 0, tzinfo=timezone.utc),
    )
    assert opened == 0
    assert calls["n"] == 1

    bundle = _evidence_bundle(db)
    inventory = bundle["sources"]["inventory"]
    lessons = bundle["sources"]["lessons"]
    repairs = bundle["sources"]["repairs"]
    assert inventory["status"] == "unavailable"
    assert "unavailable" in inventory["label"].lower()
    assert "quantity" not in inventory
    assert "stock" not in inventory
    assert "zero stock" in inventory["label"]

    lesson_ids = {row["id"] for row in lessons["records"]}
    assert lessons["status"] == "ok"
    assert LESSON_APPROVED_ID in lesson_ids
    assert LESSON_RETIRED_ID not in lesson_ids
    assert repairs["status"] == "ok"
    assert any(row.get("repairId") == "REP-M12-BEARING" for row in repairs["records"])

    alert = db.scalar(select(Alert))
    assert alert is not None
    assert alert.delivered_at is not None
    alert_step = db.scalar(select(Step).where(Step.name == STEP_ALERT))
    assert alert_step is not None
    summaries = alert_step.evidence_refs[0]["summaries"]
    assert "ta" in summaries and "en" in summaries
    assert "அதிர்வு" in summaries["ta"]
    assert "vibration" in summaries["en"].lower()
    incident = db.scalar(select(Incident))
    assert incident is not None
    assert summaries["ta"] in (incident.findings or "")
    assert db.scalar(select(func.count()).select_from(Alert)) == 1
    job = db.scalar(select(Outbox))
    assert job is not None
    assert job.state == "done"
    assert db.scalar(select(Step).where(Step.name == STEP_ERP)) is not None
    db.close()


def test_f14_expired_lease_resumes_without_duplicating_alert():
    db = _db()
    _open_one_incident(db)
    calls = {"n": 0}

    async def inventory(site_id: str, asset_id: str, signal_id: str):
        del site_id, asset_id, signal_id
        calls["n"] += 1
        return {"parts": [{"sku": "BRG-LOCKNUT", "available": True}]}

    start = datetime(2026, 1, 1, 18, 0, tzinfo=timezone.utc)
    assert (
        process_available(
            db,
            worker_id="worker-1",
            now=start,
            inventory_fetcher=inventory,
            stop_after=STEP_EVIDENCE,
            lease_s=LEASE_S,
        )
        == 1
    )
    job = db.scalar(select(Outbox))
    assert job is not None
    assert job.state == "leased"
    assert job.leased_by == "worker-1"
    assert as_utc(job.lease_expires_at) == start + timedelta(seconds=LEASE_S)
    assert calls["n"] == 1
    assert db.scalar(select(func.count()).select_from(Step).where(Step.name == STEP_EVIDENCE)) == 1
    assert db.scalar(select(func.count()).select_from(Alert)) == 0

    # Lease still held. A second worker must not take the job.
    assert (
        process_available(
            db,
            worker_id="worker-2",
            now=start + timedelta(seconds=10),
            inventory_fetcher=inventory,
        )
        == 0
    )
    assert calls["n"] == 1

    assert (
        process_available(
            db,
            worker_id="worker-2",
            now=start + timedelta(seconds=LEASE_S + 1),
            inventory_fetcher=inventory,
        )
        == 1
    )
    db.refresh(job)
    assert job.state == "done"
    assert job.leased_by is None
    assert calls["n"] == 1
    assert db.scalar(select(func.count()).select_from(Step).where(Step.name == STEP_EVIDENCE)) == 1
    assert db.scalar(select(func.count()).select_from(Alert)) == 1
    assert db.scalar(select(func.count()).select_from(Step).where(Step.name == STEP_ALERT)) == 1
    assert db.scalar(select(func.count()).select_from(Ticket)) == 1

    assert process_available(db, worker_id="worker-2", now=start + timedelta(seconds=120)) == 0
    assert db.scalar(select(func.count()).select_from(Alert)) == 1
    db.close()
