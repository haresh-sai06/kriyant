"""Phase 4: idempotent ERP delivery after a dropped reply (T06 / F16)."""

from __future__ import annotations

import importlib.util
import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_BACKEND = _ROOT / "backend"
for _path in (str(_ROOT), str(_BACKEND)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

_spec = importlib.util.spec_from_file_location("mock_erp_main", _ROOT / "mock-erp" / "main.py")
assert _spec is not None and _spec.loader is not None
mock_erp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mock_erp)

from sqlalchemy import func, select

from app.v1.store import (
    SIGNAL_S12_ID,
    SITE1_ID,
    Alert,
    Incident,
    Outbox,
    Run,
    Sample,
    Step,
    Ticket,
    as_utc,
    bootstrap,
    create_v1_engine,
    seed_demo,
    session_factory,
)
from worker.erp_delivery import AmbiguousWrite, ErpClient, deliver_ticket
from worker.excursion import run_once as evaluate_excursions
from worker.outbox import BACKOFF_S, LEASE_S, STEP_ALERT, STEP_ERP, process_available

ORIGIN = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)


def _db():
    engine = bootstrap(create_v1_engine("sqlite://"))
    factory = session_factory(engine)
    session = factory()
    seed_demo(session)
    return session


def _sample(db, *, at: datetime, value: str, event_id: str) -> None:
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
        _sample(db, at=at, value="8.4", event_id=f"p4-{step}")
        step += 1
        at += timedelta(seconds=10)
    assert evaluate_excursions(db) == 1


def _erp():
    app = mock_erp.create_app()
    return app, ErpClient(app=app)


def test_t06_drop_after_commit_reconciles_same_ticket_after_restart():
    db = _db()
    _open_one_incident(db)
    app, client = _erp()
    client.set_fault("drop_after_commit")
    start = datetime(2026, 1, 1, 18, 0, tzinfo=timezone.utc)

    def crash_after_commit(db_session, incident, payload):
        del db_session, payload
        try:
            client.create(
                {
                    "external_key": incident.id,
                    "site_id": incident.site_id,
                    "asset_id": incident.asset_id,
                    "summary": "dropped reply",
                    "priority": "high",
                    "evidence_refs": [],
                }
            )
        except AmbiguousWrite as exc:
            raise RuntimeError("worker crashed before reconcile") from exc
        raise AssertionError("ERP returned a body after drop_after_commit")

    try:
        process_available(
            db,
            worker_id="worker-1",
            now=start,
            erp_sender=crash_after_commit,
            lease_s=LEASE_S,
        )
        raise AssertionError("worker 1 should have crashed on the dropped reply")
    except RuntimeError as exc:
        assert "crashed" in str(exc)
        db.rollback()

    assert app.state.erp.commits == 1
    assert len(client.all_tickets()) == 1
    erp_id = client.all_tickets()[0]["id"]
    assert erp_id == "1"

    job = db.scalar(select(Outbox))
    assert job is not None
    assert job.state == "leased"
    assert job.leased_by == "worker-1"
    assert db.scalar(select(func.count()).select_from(Alert)) == 1
    assert db.scalar(select(Step).where(Step.name == STEP_ALERT)) is not None
    assert db.scalar(select(Step).where(Step.name == STEP_ERP)) is None
    assert db.scalar(select(func.count()).select_from(Ticket)) == 0

    # Lease still held. Worker 2 must wait until it expires.
    assert (
        process_available(
            db,
            worker_id="worker-2",
            now=start + timedelta(seconds=10),
            erp_sender=lambda session, incident, payload: deliver_ticket(
                session, incident, payload, client=client
            ),
        )
        == 0
    )
    assert app.state.erp.commits == 1

    assert (
        process_available(
            db,
            worker_id="worker-2",
            now=start + timedelta(seconds=LEASE_S + 1),
            erp_sender=lambda session, incident, payload: deliver_ticket(
                session, incident, payload, client=client
            ),
        )
        == 1
    )
    db.refresh(job)
    assert job.state == "done"
    incident = db.scalar(select(Incident))
    local = db.scalar(select(Ticket))
    assert incident is not None and local is not None
    assert local.external_id == erp_id
    assert incident.ticket_status == "delivered"
    step = db.scalar(select(Step).where(Step.name == STEP_ERP, Step.outcome == "committed"))
    assert step is not None
    assert step.evidence_refs[0]["externalId"] == erp_id
    assert app.state.erp.commits == 1
    assert len(client.all_tickets()) == 1
    assert client.all_tickets()[0]["external_key"] == incident.id
    db.close()
    client.close()


def test_transient_503_uses_backoff_then_one_ticket():
    db = _db()
    _open_one_incident(db)
    _app, client = _erp()
    client.set_fault("transient_error", times=len(BACKOFF_S))
    start = datetime(2026, 1, 1, 18, 0, tzinfo=timezone.utc)

    def sender(session, incident, payload):
        return deliver_ticket(session, incident, payload, client=client)

    moment = start
    for attempt, delay in enumerate(BACKOFF_S, start=1):
        assert process_available(db, worker_id="worker-1", now=moment, erp_sender=sender) == 1
        job = db.scalar(select(Outbox))
        incident = db.scalar(select(Incident))
        assert job is not None and incident is not None
        assert job.state == "pending"
        assert job.attempts == attempt
        assert as_utc(job.due_at) == moment + timedelta(seconds=delay)
        assert incident.ticket_status == "pending"
        assert db.get(Run, job.payload["runId"]).status == "Ticket pending"
        assert db.scalar(select(Alert)) is not None
        assert db.scalar(select(Step).where(Step.name == STEP_ALERT, Step.outcome == "committed")) is not None
        assert db.scalar(select(Step).where(Step.name == STEP_ERP)) is None
        assert client.all_tickets() == []
        moment = moment + timedelta(seconds=delay)

    assert BACKOFF_S == (2, 8, 30)
    assert process_available(db, worker_id="worker-1", now=moment, erp_sender=sender) == 1
    job = db.scalar(select(Outbox))
    incident = db.scalar(select(Incident))
    assert job is not None and incident is not None
    db.refresh(job)
    db.refresh(incident)
    assert job.state == "done"
    assert incident.ticket_status == "delivered"
    tickets = client.all_tickets()
    assert len(tickets) == 1
    assert _app.state.erp.commits == 1
    local = db.scalar(select(Ticket))
    assert local is not None
    assert local.external_id == tickets[0]["id"]
    step = db.scalar(select(Step).where(Step.name == STEP_ERP, Step.outcome == "committed"))
    assert step is not None
    assert step.evidence_refs[0]["externalId"] == tickets[0]["id"]
    db.close()
    client.close()
