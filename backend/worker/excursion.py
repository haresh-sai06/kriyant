"""Continuous excursion timer for one active rule version.

Samples are applied in ``observed_at`` order per site, asset, signal and the
agent's active version. A reading counts only while it is strictly above the
approved limit and quality is ``good``. Equality, a lower value, any other
quality, or a gap of more than 15 seconds clears ``high_since``. The 300s
clock then has to start again.

Crossing the duration opens at most one incident for that asset and signal,
in the same transaction as the run, the first committed step and the outbox
job. The rule stays disarmed until that incident is closed and a later good
reading is at or below the limit.
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy import or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.v1.ops.models import OpsEvalClaim
from app.v1.store import (
    Actor,
    Agent,
    Asset,
    Incident,
    Limit,
    Membership,
    Outbox,
    RuleState,
    Run,
    Sample,
    Signal,
    Site,
    Step,
    Version,
    as_utc,
    new_id,
    resolve_duty,
    utcnow,
)

GAP_S = 15
MAX_SAMPLES_PER_TARGET = 240
EVAL_LEASE_S = 30
OUTBOX_KIND = "evidence_erp"
STEP_COMMIT = "commit"
STATUS_UNKNOWN = "Unknown"


def _system_actor(db: Session, site_id: str, line_id: str) -> Actor:
    site = db.get(Site, site_id)
    membership = db.scalar(
        select(Membership).where(
            Membership.site_id == site_id,
            Membership.line_id == line_id,
            Membership.role == "supervisor",
            Membership.active.is_(True),
        )
    )
    if site is None or membership is None:
        raise RuntimeError(f"No supervisor membership for site {site_id} line {line_id}")
    return Actor(
        user_id=membership.user_id,
        site_id=site_id,
        site_code=site.code,
        line_id=line_id,
        trace_id=f"worker-{new_id()}",
    )


def _open_incident(db: Session, site_id: str, asset_id: str, signal_id: str) -> Incident | None:
    return db.scalar(
        select(Incident).where(
            Incident.site_id == site_id,
            Incident.asset_id == asset_id,
            Incident.signal_id == signal_id,
            Incident.state != "closed",
        )
    )


def _lock_state(db: Session, state: RuleState) -> RuleState:
    stmt = select(RuleState).where(RuleState.id == state.id)
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    locked = db.scalar(stmt)
    if locked is None:
        raise RuntimeError(f"rule_state {state.id} disappeared")
    return locked


def _commit_excursion(
    db: Session,
    *,
    state: RuleState,
    asset: Asset,
    signal: Signal,
    version: Version,
    sample: Sample,
    threshold: Decimal,
) -> bool:
    """Open one incident plus run, step and outbox job. Return True if opened."""
    state = _lock_state(db, state)
    if not state.armed:
        return False
    existing = _open_incident(db, asset.site_id, asset.id, signal.id)
    if existing is not None:
        state.armed = False
        return False

    duty = resolve_duty(
        db,
        _system_actor(db, asset.site_id, asset.line_id),
        line_ref=asset.line_id,
        asset_ref=asset.id,
        at_time=as_utc(sample.observed_at),
    )
    opened_at = as_utc(sample.observed_at)
    incident = Incident(
        site_id=asset.site_id,
        asset_id=asset.id,
        signal_id=signal.id,
        version_id=version.id,
        queue_id=duty["queueId"],
        owner_id=duty["ownerId"],
        state="open",
        opened_at=opened_at,
        findings=None,
        closed_at=None,
    )
    db.add(incident)
    db.flush()

    run = Run(
        site_id=asset.site_id,
        version_id=version.id,
        incident_id=incident.id,
        status="committed",
        correlation_id=incident.id,
    )
    db.add(run)
    db.flush()

    db.add(
        Step(
            site_id=asset.site_id,
            run_id=run.id,
            name=STEP_COMMIT,
            attempt=1,
            outcome="committed",
            evidence_refs=[],
            finished_at=opened_at,
        )
    )
    db.add(
        Outbox(
            site_id=asset.site_id,
            dedupe_key=f"evidence:{incident.id}",
            kind=OUTBOX_KIND,
            payload={
                "incidentId": incident.id,
                "runId": run.id,
                "siteId": asset.site_id,
                "assetId": asset.id,
                "signalId": signal.id,
                "versionId": version.id,
                "actions": list(version.actions or []),
                "threshold": str(threshold),
                "durationS": int(version.duration_s),
                "metric": signal.metric,
                "unit": signal.unit,
                "assetCode": asset.code,
                "openedAt": opened_at.isoformat(),
            },
            attempts=0,
            due_at=opened_at,
            lease_until=None,
            state="pending",
        )
    )
    state.armed = False
    db.flush()
    return True


def _apply_sample(
    db: Session,
    *,
    state: RuleState,
    asset: Asset,
    signal: Signal,
    version: Version,
    limit: Limit,
    sample: Sample,
    previous_at: datetime | None,
    inclusive: bool = False,
) -> bool:
    """Apply one sample. Return True when a new incident is opened."""
    observed = as_utc(sample.observed_at)
    if previous_at is not None and observed <= previous_at:
        return False

    gap = previous_at is not None and (observed - previous_at) > timedelta(seconds=GAP_S)
    if gap:
        # The previous run is void. This sample may start a new clock.
        state.high_since = None
        asset.state = STATUS_UNKNOWN

    good = sample.quality == "good"
    value = Decimal(sample.value)
    limit_value = Decimal(limit.value)
    above = good and (value >= limit_value if inclusive else value > limit_value)
    normal = good and not above

    if not above:
        state.high_since = None

    state.last_event_at = observed

    open_incident = _open_incident(db, asset.site_id, asset.id, signal.id)
    if open_incident is not None:
        state.armed = False
    elif normal:
        # Rearm only after closure (no open incident) and a fresh normal reading.
        state.armed = True
        state.high_since = None
        if not gap and asset.state == STATUS_UNKNOWN:
            asset.state = "nominal"

    if not above:
        return False

    if state.high_since is None:
        state.high_since = observed
    if not gap:
        asset.state = "high"

    if not state.armed or open_incident is not None:
        return False

    elapsed = (observed - as_utc(state.high_since)).total_seconds()
    if elapsed < version.duration_s:
        return False
    return _commit_excursion(
        db,
        state=state,
        asset=asset,
        signal=signal,
        version=version,
        sample=sample,
        threshold=Decimal(limit.value),
    )


def _active_targets(db: Session) -> list[tuple[Version, RuleState, Limit, Signal, Asset]]:
    rows = db.execute(
        select(Version, RuleState, Limit, Signal, Asset)
        .join(Agent, Agent.id == Version.agent_id)
        .join(RuleState, RuleState.version_id == Version.id)
        .join(Limit, Limit.id == Version.limit_id)
        .join(Signal, Signal.id == Limit.signal_id)
        .join(Asset, Asset.id == Signal.asset_id)
        .where(
            Version.status == "active",
            Agent.status == "active",
            Agent.active_version_id == Version.id,
        )
    ).all()
    return [(version, state, limit, signal, asset) for version, state, limit, signal, asset in rows]


def _worker_id(worker_id: str | None) -> str:
    if worker_id:
        return worker_id
    env = os.environ.get("WORKER_ID", "").strip()
    if env:
        return env
    return f"excursion-{os.getpid()}"


def _try_claim(db: Session, *, version_id: str, site_id: str, worker_id: str, now: datetime, lease_s: float) -> bool:
    """Take the version lease, or skip when another worker still holds it."""
    moment = as_utc(now)
    expires = moment + timedelta(seconds=lease_s)
    updated = db.execute(
        update(OpsEvalClaim)
        .where(OpsEvalClaim.version_id == version_id)
        .where(or_(OpsEvalClaim.lease_until <= moment, OpsEvalClaim.worker_id == worker_id))
        .values(worker_id=worker_id, lease_until=expires, site_id=site_id)
    )
    if updated.rowcount:
        db.commit()
        return True
    if db.get(OpsEvalClaim, version_id) is not None:
        return False
    db.add(OpsEvalClaim(version_id=version_id, site_id=site_id, worker_id=worker_id, lease_until=expires))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    return True


def run_once(
    db: Session,
    *,
    worker_id: str | None = None,
    now: datetime | None = None,
    max_samples: int = MAX_SAMPLES_PER_TARGET,
    lease_s: float = EVAL_LEASE_S,
) -> int:
    """Evaluate samples not yet applied. One commit per claimed target."""
    worker = _worker_id(worker_id)
    moment = as_utc(now or utcnow())
    opened = 0
    targets = [
        (version.id, state.id, limit.id, signal.id, asset.id)
        for version, state, limit, signal, asset in _active_targets(db)
    ]
    for version_id, state_id, limit_id, signal_id, asset_id in targets:
        asset = db.get(Asset, asset_id)
        if asset is None:
            continue
        if not _try_claim(
            db,
            version_id=version_id,
            site_id=asset.site_id,
            worker_id=worker,
            now=moment,
            lease_s=lease_s,
        ):
            continue
        version = db.get(Version, version_id)
        state = db.get(RuleState, state_id)
        limit = db.get(Limit, limit_id)
        signal = db.get(Signal, signal_id)
        asset = db.get(Asset, asset_id)
        agent = db.get(Agent, version.agent_id) if version is not None else None
        if (
            version is None
            or state is None
            or limit is None
            or signal is None
            or asset is None
            or agent is None
            or version.status != "active"
            or agent.status != "active"
            or agent.active_version_id != version.id
        ):
            continue
        previous = as_utc(state.last_event_at) if state.last_event_at else None
        stmt = select(Sample).where(Sample.site_id == signal.site_id, Sample.signal_id == signal.id)
        if previous is not None:
            stmt = stmt.where(Sample.observed_at > previous)
        stmt = stmt.order_by(Sample.observed_at.asc(), Sample.id.asc()).limit(max(1, int(max_samples)))
        for sample in db.scalars(stmt):
            if _apply_sample(
                db,
                state=state,
                asset=asset,
                signal=signal,
                version=version,
                limit=limit,
                sample=sample,
                previous_at=previous,
            ):
                opened += 1
            if state.last_event_at is not None:
                previous = as_utc(state.last_event_at)
        db.commit()
    return opened
