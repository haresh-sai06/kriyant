"""Phase 2 headless excursion worker: T04 sustained breach and T05 gaps."""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_BACKEND = _ROOT / "backend"
for _path in (str(_ROOT), str(_BACKEND)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

import pytest
from sqlalchemy import func, select

from app.v1.store import (
    LIMIT_L7_ID,
    QUEUE_SUP1_ID,
    SIGNAL_S12_ID,
    SITE1_ID,
    USER_LEAD_B_ID,
    Asset,
    Incident,
    Outbox,
    RuleState,
    Run,
    Sample,
    Step,
    Version,
    bootstrap,
    create_v1_engine,
    seed_demo,
    session_factory,
)
from worker.excursion import GAP_S, STATUS_UNKNOWN, run_once

# After the seeded 09:00 samples so the first new point is a fresh window.
ORIGIN = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
THRESHOLD = Decimal("7.5")


@pytest.fixture()
def db():
    engine = bootstrap(create_v1_engine("sqlite://"))
    factory = session_factory(engine)
    with factory() as session:
        seed_demo(session)
        yield session


def _sample(db, *, at: datetime, value: str, quality: str = "good", event_id: str) -> None:
    db.add(
        Sample(
            site_id=SITE1_ID,
            signal_id=SIGNAL_S12_ID,
            event_id=event_id,
            observed_at=at,
            value=Decimal(value),
            quality=quality,
        )
    )
    db.commit()


def _series(db, *, start: datetime, seconds: int, value: str, quality: str = "good", prefix: str) -> datetime:
    """Insert a 10s grid from start through start+seconds inclusive. Return the last timestamp."""
    step = 0
    at = start
    end = start + timedelta(seconds=seconds)
    while at <= end:
        _sample(db, at=at, value=value, quality=quality, event_id=f"{prefix}-{step}")
        step += 1
        at += timedelta(seconds=10)
    return end


def _counts(db):
    incidents = db.scalar(select(func.count()).select_from(Incident)) or 0
    open_incidents = db.scalar(select(func.count()).select_from(Incident).where(Incident.state != "closed")) or 0
    jobs = db.scalar(select(func.count()).select_from(Outbox)) or 0
    runs = db.scalar(select(func.count()).select_from(Run)) or 0
    steps = db.scalar(select(func.count()).select_from(Step)) or 0
    return incidents, open_incidents, jobs, runs, steps


def _rule(db) -> RuleState:
    state = db.scalar(select(RuleState).where(RuleState.site_id == SITE1_ID))
    assert state is not None
    db.refresh(state)
    return state


def test_t04_brief_spike_then_sustained_excursion_and_rearm(db):
    version = db.get(Version, db.scalar(select(Version.id).where(Version.limit_id == LIMIT_L7_ID)))
    assert version is not None
    assert version.duration_s == 300

    # Four minutes strictly above the limit, then a normal reading. No incident.
    spike_end = _series(db, start=ORIGIN, seconds=240, value="9.0", prefix="spike")
    _sample(db, at=spike_end + timedelta(seconds=10), value="4.0", event_id="spike-normal")
    assert run_once(db) == 0
    assert _counts(db) == (0, 0, 0, 0, 0)
    assert _rule(db).armed is True
    assert _rule(db).high_since is None

    # Six minutes strictly above the limit opens exactly one incident and one job.
    start = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    _series(db, start=start, seconds=360, value="8.4", prefix="hold")
    assert run_once(db) == 1
    incidents, open_incidents, jobs, runs, steps = _counts(db)
    assert (incidents, open_incidents, jobs, runs, steps) == (1, 1, 1, 1, 1)

    incident = db.scalar(select(Incident))
    assert incident is not None
    assert incident.state == "open"
    assert incident.signal_id == SIGNAL_S12_ID
    assert incident.owner_id == USER_LEAD_B_ID
    job = db.scalar(select(Outbox))
    assert job is not None
    assert job.state == "pending"
    assert job.kind == "evidence_erp"
    assert job.payload["incidentId"] == incident.id
    step = db.scalar(select(Step))
    assert step is not None
    assert step.outcome == "committed"
    assert _rule(db).armed is False

    # Continued high readings stay on the same incident.
    _series(db, start=start + timedelta(seconds=370), seconds=120, value="11.0", prefix="still")
    assert run_once(db) == 0
    assert _counts(db) == (1, 1, 1, 1, 1)
    assert _rule(db).armed is False

    # Closure alone does not rearm. A fresh normal reading does.
    incident.state = "closed"
    incident.closed_at = start + timedelta(seconds=500)
    db.commit()
    _series(db, start=start + timedelta(seconds=510), seconds=60, value="9.5", prefix="after-close")
    assert run_once(db) == 0
    assert _rule(db).armed is False
    assert _counts(db)[1] == 0

    normal_at = start + timedelta(seconds=600)
    _sample(db, at=normal_at, value="7.5", event_id="rearm-equal")
    assert run_once(db) == 0
    assert _rule(db).armed is True

    _series(db, start=normal_at + timedelta(seconds=10), seconds=360, value="8.0", prefix="rearmed")
    assert run_once(db) == 1
    incidents, open_incidents, jobs, runs, steps = _counts(db)
    assert (incidents, open_incidents, jobs, runs, steps) == (2, 1, 2, 2, 2)


def test_t05_gap_marks_unknown_and_restarts_the_timer(db):
    start = ORIGIN
    mid = _series(db, start=start, seconds=120, value="9.2", prefix="pre-gap")
    assert run_once(db) == 0
    assert _rule(db).high_since is not None

    # Skip two 10s slots: 20s between valid samples, which is more than 15s.
    resumed = mid + timedelta(seconds=20)
    assert resumed - mid > timedelta(seconds=GAP_S)
    _sample(db, at=resumed, value="9.2", event_id="after-gap")
    assert run_once(db) == 0
    asset = db.scalar(select(Asset).where(Asset.site_id == SITE1_ID, Asset.code == "M12"))
    assert asset is not None
    db.refresh(asset)
    assert asset.state == STATUS_UNKNOWN
    assert _counts(db) == (0, 0, 0, 0, 0)

    # 290s after the recovery sample is still short of a fresh 300s window.
    short_end = _series(db, start=resumed + timedelta(seconds=10), seconds=280, value="9.2", prefix="short")
    assert short_end == resumed + timedelta(seconds=290)
    assert run_once(db) == 0
    assert _counts(db) == (0, 0, 0, 0, 0)

    _sample(db, at=resumed + timedelta(seconds=300), value="9.2", event_id="qualified")
    assert run_once(db) == 1
    assert _counts(db) == (1, 1, 1, 1, 1)


def test_equality_and_bad_quality_reset_the_timer(db):
    start = ORIGIN
    equal_at = _series(db, start=start, seconds=200, value="9.0", prefix="before-eq")
    _sample(db, at=equal_at + timedelta(seconds=10), value="7.5", event_id="equal-limit")
    after_equal = _series(db, start=equal_at + timedelta(seconds=20), seconds=200, value="9.0", prefix="after-eq")
    assert run_once(db) == 0
    assert _counts(db) == (0, 0, 0, 0, 0)
    assert _rule(db).high_since is not None

    _sample(db, at=after_equal + timedelta(seconds=10), value="12.0", quality="bad", event_id="bad-quality")
    _series(db, start=after_equal + timedelta(seconds=20), seconds=200, value="9.0", prefix="after-bad")
    assert run_once(db) == 0
    assert _counts(db) == (0, 0, 0, 0, 0)

    # The clock that starts after the bad sample has not reached 300s.
    state = _rule(db)
    assert state.high_since is not None
    elapsed = state.last_event_at - state.high_since
    assert elapsed < timedelta(seconds=300)

    # Unowned shift falls back to the supervisor queue.
    night = datetime(2026, 1, 1, 18, 0, tzinfo=timezone.utc)
    _series(db, start=night, seconds=300, value="8.8", prefix="night")
    assert run_once(db) == 1
    incident = db.scalar(select(Incident))
    assert incident is not None
    assert incident.owner_id is None
    assert incident.queue_id == QUEUE_SUP1_ID
