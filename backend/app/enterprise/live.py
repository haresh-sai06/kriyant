"""Continuous twin ingestion and incident automation, independent of browser sessions."""

from datetime import timezone
import logging
import os
from math import sin
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import JSON, ForeignKey, String, UniqueConstraint, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base, SessionLocal, get_db
from app.enterprise.auth import record_audit, require_permission, set_rls_org_context
from app.enterprise.models import (
    EnterpriseIncident as Incident,
    EnterpriseTelemetry as Reading,
    EnterpriseWorkflow as Workflow,
    KGEdge,
    KGNode,
    Organisation,
    UniversalConnector,
    WorkflowVersion,
    WorkspaceMember,
    new_id,
    utcnow,
)
from app.enterprise.sources import read, registry, MAX_GAP, Sample
from app.enterprise.predictive import DEFAULT_SIGNAL_LIMITS, evaluate_and_persist_forecast

router = APIRouter(prefix="/v1/enterprise/live", tags=["live"])
logger = logging.getLogger(__name__)


class Feed(Base):
    __tablename__ = "live_feeds"
    __table_args__ = (UniqueConstraint("org_id", "source", "external"),)
    asset: Mapped[str] = mapped_column(
        ForeignKey("kg_nodes.id", ondelete="CASCADE"), primary_key=True
    )
    org_id: Mapped[str] = mapped_column(String(64), index=True)
    connector: Mapped[str] = mapped_column(
        ForeignKey("universal_connectors.id", ondelete="CASCADE")
    )
    source: Mapped[str] = mapped_column(String(100))
    external: Mapped[str] = mapped_column(String(128))
    latest: Mapped[dict] = mapped_column(JSON, default=dict)
    timers: Mapped[dict] = mapped_column(JSON, default=dict)


def advance(timer, spec, ts, value):
    """Same state transition in isolated replay and live evaluation."""
    bad = value is None
    if bad or not (
        value > spec["threshold"]
        if spec["operator"] == "above"
        else value < spec["threshold"]
    ):
        return {}, False
    if not timer or ts - timer["last"] > MAX_GAP:
        timer = {"since": ts, "fired": False}
    fire = not timer["fired"] and ts - timer["since"] >= spec["duration_seconds"]
    return {**timer, "last": ts, "fired": fire or timer["fired"]}, fire


def replay(spec, history):
    def run(points):
        timer, count = {}, 0
        for ts, val in points:
            timer, fired = advance(timer, spec, ts, val)
            count += int(fired)
        return count

    limit = spec["threshold"]
    trip = limit + (1 if spec["operator"] == "above" else -1)
    end = spec["duration_seconds"]
    series = [(t, trip) for t in range(0, end, 10)] + [(end, trip)]
    sustained = run(series + [(end + 1, trip)])
    brief = run([(0, trip), (1, limit)])
    gap = run([(0, trip), (MAX_GAP + end, trip)])
    return dict(
        passed=(sustained == 1 and brief == gap == 0),
        sustained=sustained,
        brief=brief,
        gap=gap,
        history_matches=run(history),
        sample_count=len(history),
        simulated_at=utcnow().isoformat(),
        external_writes=0,
    )


def as_utc(dt):
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def collect(db, feed, rows):
    node = db.get(KGNode, feed.asset)
    conn = db.get(UniversalConnector, feed.connector)
    latest = dict(feed.latest or {})
    seen = {}
    updated_signals = []
    for (key, signal), sample in rows.items():
        if key != feed.external:
            continue
        prev = latest.get(signal)
        ts = sample.at.timestamp()
        if prev and (sample.unit != prev["unit"] or ts < prev["ts"]):
            continue
        if not prev or ts > prev["ts"]:
            db.add(
                Reading(
                    org_id=feed.org_id,
                    asset_id=feed.asset,
                    signal_name=signal,
                    value=sample.value,
                    unit=sample.unit,
                    protocol=conn.protocol,
                    connector_id=conn.id,
                    recorded_at=sample.at.astimezone(timezone.utc),
                )
            )
            latest[signal] = dict(value=sample.value, unit=sample.unit, ts=ts)
            updated_signals.append(signal)
        seen[signal] = sample
    feed.latest = {k: {**v, "available": k in seen} for k, v in latest.items()}
    node.status = "online" if seen else "unknown"
    conn.status = "connected" if seen else "offline"
    conn.last_tested_at = utcnow()
    conn.last_error = None if seen else "No valid current readings"
    conn.signal_map_json = [dict(name=k, unit=v["unit"]) for k, v in latest.items()]
    if updated_signals:
        db.flush()
        limits = (node.properties_json or {}).get("limits") or {}
        for signal in updated_signals:
            # Generated profiles may use the simulator's known reference bands.
            if signal in limits or (feed.source in {"sim", "twin_sim"} and signal in DEFAULT_SIGNAL_LIMITS):
                evaluate_and_persist_forecast(db, feed.org_id, feed.asset, signal)
    timers = {}
    rules = db.scalars(
        select(Workflow)
        .where(
            Workflow.org_id == feed.org_id,
            Workflow.asset_id == feed.asset,
            Workflow.status == "active",
            Workflow.id.startswith("monitor-"),
        )
        .with_for_update()
    ).all()
    for wf in rules:
        spec = wf.rule_spec_json
        signal = spec["signal"]
        row = seen.get(signal)
        if (
            not row
            or row.unit != spec["unit"]
            or wf.current_version != wf.active_version
        ):
            continue
        timer, fire = advance(
            (feed.timers or {}).get(wf.id), spec, row.at.timestamp(), row.value
        )
        timers[wf.id] = timer
        if not fire:
            continue
        existing = db.scalar(
            select(Incident.id).where(
                Incident.org_id == feed.org_id,
                Incident.asset_id == feed.asset,
                Incident.signal_name == signal,
                Incident.status.notin_(["closed", "resolved"]),
            )
        )
        if not existing:
            db.add(
                Incident(
                    id=new_id("inc"),
                    org_id=feed.org_id,
                    asset_id=feed.asset,
                    title=wf.name,
                    signal_name=signal,
                    peak_value=row.value,
                    shift_name="",
                    description=f"{node.label} reported {row.value:g} {row.unit}. {wf.description}",
                    evidence_json=[
                        {
                            "workflow_id": wf.id,
                            "version": wf.active_version,
                            "since": timer["since"],
                            "observed": timer["last"],
                            "value": row.value,
                            "connector": conn.id,
                            **spec,
                        }
                    ],
                )
            )
            db.flush()
    feed.timers = timers


def simulated_twin_rows(node, feed, now):
    simulation = node.properties_json.get("simulation") or {}
    if not simulation.get("running"):
        return {}
    elapsed = max(0, now.timestamp() - simulation["changed_at"])
    fault = simulation.get("fault")
    if fault == "sensor_gap":
        return {}
    wave = elapsed + simulation.get("phase", 0) * 4
    if simulation.get("it"):
        return {(feed.external, key): Sample(feed.external, node.label, key, "%", value, now)
                for key, value in (("CPU utilization", 41 + 15*sin(wave/5)),
                                   ("Memory utilization", 63 + 5*sin(wave/8)))}
    vibration = 2.4 + 0.12 * sin(wave / 3)
    temperature = 50 + 0.7 * sin(wave / 8)
    if fault == "bearing_drift":
        vibration += min(elapsed * 0.15, 6)
    elif fault == "brief_spike" and elapsed < 5:
        vibration += 6
    elif fault == "sustained_breach":
        vibration += 6
    elif fault == "thermal_runaway":
        temperature += min(elapsed * 1.4, 60)
    return {
        (feed.external, signal): Sample(feed.external, node.label, signal, unit, value, now)
        for signal, unit, value in (
            ("vibration_mm_s", "mm/s", vibration),
            ("temperature_c", "C", temperature),
        )
    }


# Template keys remain stable across retries and are scoped to a single line.
STARTERS = {
    "food": [("Mixing tank", "mixer"), ("Homogenizer", "homogenizer"),
             ("Bottle filler", "filler"), ("Carton packer", "packing"), ("Palletizer", "palletizer")],
    "assembly": [("CNC machining center", "cnc"), ("Transfer conveyor", "conveyor"),
                 ("Assembly robot", "robot"), ("Packing station", "packing")],
    "it": [("Edge switch", "network-switch"), ("Application server", "server"),
           ("Database server", "server")],
}


class Starter(BaseModel):
    dataset: Literal["food", "assembly", "it", "single"]
    line: str = Field(min_length=1, max_length=96)
    name: str = Field(default="", max_length=80)


def install_starter(db, org, body):
    from datetime import timedelta
    line = db.scalar(select(KGNode).where(
        KGNode.org_id == org.id, KGNode.node_type == "line", KGNode.id == body.line
    ).with_for_update())
    if not line:
        raise HTTPException(404, "Choose a line in this workspace.")
    it = org.industry == "it"
    if body.dataset == "single":
        if not body.name.strip():
            raise HTTPException(422, "Enter a name for this simulated asset.")
        items = [(body.name.strip(), "server" if it else "machine")]
    else:
        if it != (body.dataset == "it"):
            raise HTTPException(422, "Choose a dataset for this workspace type.")
        items = STARTERS[body.dataset]
    existing = db.scalars(select(KGNode).where(
        KGNode.org_id == org.id, KGNode.node_type == "asset"
    )).all()
    names = {n.label.casefold() for n in existing if n.line_id == line.id}
    if any(name.casefold() in names for name, _ in items):
        raise HTTPException(409, "An asset with this name already exists on this line.")
    if sum(bool((n.properties_json or {}).get("starter")) for n in existing) + len(items) > 20:
        raise HTTPException(409, "This workspace already has the maximum of 20 sample assets.")
    ids, connectors = [], []
    now = utcnow()
    for index, (label, kind) in enumerate(items):
        asset, connector = new_id("asset"), new_id("conn")
        node = KGNode(id=asset, org_id=org.id, node_type="asset", label=label,
                      parent_id=line.id, line_id=line.id, site_id=line.site_id, archetype=kind,
                      pos_x=index * 4, pos_z=len(existing) * 2,
                      properties_json={"starter":body.dataset, "synthesized":True,
                        "simulation":{"running":True, "changed_at":now.timestamp()-30,
                                      "phase":index+len(existing), "it":it}})
        db.add(node)
        db.add(UniversalConnector(id=connector, org_id=org.id, name="Simulated · " + label,
            protocol="simulator", endpoint="registry://twin_sim", mode="simulated",
            read_only=True, asset_bindings_json=[asset], polling_ms=2000))
        db.flush()
        db.add(KGEdge(id=new_id("edge"), org_id=org.id, source_id=line.id,
                      target_id=asset, relation="contains"))
        if ids:
            db.add(KGEdge(id=new_id("edge"), org_id=org.id, source_id=ids[-1],
                          target_id=asset, relation="feeds", properties_json={"source":"synthetic"}))
        feed = Feed(asset=asset, org_id=org.id, source="twin_sim", connector=connector, external=asset)
        db.add(feed)
        db.flush()
        # Backfill history in one batch. Only the current sample runs forecasting.
        for seconds in range(30, 0, -3):
            for (_, signal), sample in simulated_twin_rows(node, feed, now-timedelta(seconds=seconds)).items():
                db.add(Reading(org_id=org.id, asset_id=asset, signal_name=signal,
                               value=sample.value, unit=sample.unit, protocol="simulator",
                               connector_id=connector, recorded_at=sample.at))
        collect(db, feed, simulated_twin_rows(node, feed, now))
        ids.append(asset)
        connectors.append(connector)
    return ids, connectors


@router.post("/starter", status_code=201)
def starter(body: Starter, db=Depends(get_db), ctx=Depends(require_permission("twins:read"))):
    if ctx.auth_method != "public_demo" and not ctx.has_permission("connectors:manage"):
        raise HTTPException(403, "Connector management permission required.")
    org = db.scalar(select(Organisation).where(Organisation.id == ctx.org_id).with_for_update())
    if not org:
        raise HTTPException(409, "Select a workspace first.")
    ids, _ = install_starter(db, org, body)
    record_audit(db, ctx, org.id, "starter.created", "line", body.line,
                 details={"dataset": body.dataset, "assets": ids})
    db.commit()
    return ids


def poll_once():
    with SessionLocal() as db:
        groups = set(db.execute(select(Feed.org_id, Feed.source)).all())
    for org_id, source in groups:
        try:
            with SessionLocal() as db:
                set_rls_org_context(db, org_id)
                org = db.get(Organisation, org_id)
                spec = registry(org.id, org.industry).get(source)
            try:
                rows = read(spec) if spec else {}
            except Exception as exc:
                logger.warning("Source %s unavailable (%s)", source, type(exc).__name__)
                rows = {}
            with SessionLocal.begin() as db:
                set_rls_org_context(db, org_id)
                for feed in db.scalars(
                    select(Feed)
                    .where(Feed.org_id == org_id, Feed.source == source)
                    .with_for_update()
                ).all():
                    if source == "twin_sim":
                        node = db.get(KGNode, feed.asset)
                        now = utcnow()
                        simulation = node.properties_json.get("simulation") or {}
                        if (node.properties_json.get("starter") and simulation.get("running")
                                and now.timestamp() - simulation["changed_at"] > 3600):
                            node.properties_json = {**node.properties_json,
                                "simulation": {**simulation, "running": False}}
                        if not (node.properties_json.get("simulation") or {}).get("running") and not any(
                                s.get("available") for s in (feed.latest or {}).values()):
                            continue
                        if (os.getenv("RENDER_EXTERNAL_HOSTNAME") == "kriyant-dev-api.onrender.com"
                                and simulation.get("running") and now.timestamp() - simulation["changed_at"] > 600):
                            # Abandoned QA sessions must not generate readings indefinitely.
                            members = db.scalars(select(WorkspaceMember.email).where(
                                WorkspaceMember.org_id == org_id)).all()
                            if members and all(email.endswith("@example.test") for email in members):
                                node.properties_json = {**node.properties_json,
                                    "simulation": {**simulation, "running": False}}
                                continue
                        collect(db, feed, simulated_twin_rows(node, feed, now))
                    else:
                        collect(db, feed, rows)
        except Exception:
            logger.exception("Failed to process source %s", source)


def run_live(stop):
    while not stop.wait(2):
        try:
            poll_once()
        except Exception:
            logger.exception("Unable to poll live feeds")


def sources(db, ctx):
    org = db.get(Organisation, ctx.org_id)
    if not org:
        raise HTTPException(409, "Select a workspace first.")
    return registry(org.id, org.industry)


def probe(db, ctx, source):
    spec = sources(db, ctx).get(source)
    if not spec:
        raise HTTPException(404, "Source unavailable in this workspace.")
    try:
        return spec, read(spec)
    except Exception:
        raise HTTPException(
            503,
            "No fresh readings. Check source availability, time and signal mapping.",
        ) from None


@router.get("/discover/{source}")
def discover(
    source: str,
    db=Depends(get_db),
    ctx=Depends(require_permission("connectors:manage")),
):
    _, rows = probe(db, ctx, source)
    assets = {}
    for r in rows.values():
        assets.setdefault(r.key, dict(key=r.key, label=r.label, signals=[]))[
            "signals"
        ].append(dict(name=r.signal, value=r.value, unit=r.unit))
    return list(assets.values())


class Connect(BaseModel):
    source: str
    keys: list[str] = Field(min_length=1, max_length=200)
    line: str


@router.post("/connect", status_code=201)
def connect(
    body: Connect,
    db=Depends(get_db),
    ctx=Depends(require_permission("connectors:manage")),
):
    line = db.get(KGNode, body.line)
    if not line or line.org_id != ctx.org_id or line.node_type != "line":
        raise HTTPException(404, "Line or cluster unavailable.")
    spec, rows = probe(db, ctx, body.source)
    labels = {r.key: r.label for r in rows.values()}
    ids = []
    offset = len(
        db.scalars(
            select(KGNode.id).where(
                KGNode.org_id == ctx.org_id, KGNode.node_type == "asset"
            )
        ).all()
    )
    for key in dict.fromkeys(body.keys):
        if key not in labels:
            raise HTTPException(
                409, "A selected asset stopped reporting. Discover again."
            )
        asset = new_id("asset")
        conn = UniversalConnector(
            id=new_id("conn"),
            org_id=ctx.org_id,
            name=spec["name"],
            endpoint="registry://" + body.source,
            mode="simulated" if spec["kind"] == "simulator" else "live",
            protocol=spec["kind"],
            read_only=True,
            asset_bindings_json=[asset],
            polling_ms=2000,
        )
        db.add(conn)
        db.add(
            KGNode(
                id=asset,
                org_id=ctx.org_id,
                label=labels[key],
                node_type="asset",
                parent_id=line.id,
                line_id=line.id,
                site_id=line.site_id,
                archetype="server" if spec["industry"] == "it" else "machine",
                pos_x=((offset + len(ids)) % 5) * 5,
                pos_z=((offset + len(ids)) // 5) * 5,
                properties_json={
                    "external_id": key,
                    "read_only": True,
                    "industry": spec["industry"],
                },
            )
        )
        db.flush()
        db.add(
            KGEdge(
                id=new_id("edge"),
                org_id=ctx.org_id,
                source_id=line.id,
                target_id=asset,
                relation="contains",
                weight=1.0,
            )
        )
        feed = Feed(
            asset=asset,
            org_id=ctx.org_id,
            source=body.source,
            connector=conn.id,
            external=key,
        )
        db.add(feed)
        try:
            db.flush()
        except IntegrityError:
            raise HTTPException(409, "Asset already connected.") from None
        collect(db, feed, rows)
        record_audit(
            db,
            ctx,
            ctx.org_id,
            "live.connected",
            "asset",
            asset,
            details={"source": body.source},
        )
        ids.append(asset)
    db.commit()
    return ids


def history(db, feed, signal, limit=90):
    records = db.scalars(
        select(Reading)
        .where(
            Reading.org_id == feed.org_id,
            Reading.asset_id == feed.asset,
            Reading.signal_name == signal,
            Reading.connector_id == feed.connector,
        )
        .order_by(Reading.recorded_at.desc())
        .limit(limit)
    ).all()
    return [(as_utc(r.recorded_at).timestamp(), r.value) for r in reversed(records)]


def fresh(signal):
    return signal["available"] and utcnow().timestamp() - signal["ts"] <= MAX_GAP


class Draft(BaseModel):
    asset: str
    signal: str
    operator: Literal["above", "below"]
    threshold: float = Field(allow_inf_nan=False, ge=-1e12, le=1e12)
    duration_seconds: int = Field(ge=1, le=86400)


@router.post("/rules", status_code=201)
def draft(
    body: Draft, db=Depends(get_db), ctx=Depends(require_permission("workflows:create"))
):
    feed = db.get(Feed, body.asset)
    if not feed or feed.org_id != ctx.org_id or body.signal not in feed.latest:
        raise HTTPException(404, "Unknown signal.")
    signal = feed.latest[body.signal]
    if not fresh(signal):
        raise HTTPException(409, "A fresh reading is required.")
    spec = dict(
        **body.model_dump(),
        unit=signal["unit"],
        action="open_incident",
        plc_write=False,
    )
    simulation = replay(spec, history(db, feed, body.signal, 1000))
    if not simulation["passed"]:
        raise HTTPException(409, "Replay failed.")
    description = f"{body.signal} {body.operator} {body.threshold:g} {signal['unit']} for {body.duration_seconds}s"
    wf = Workflow(
        id=new_id("monitor"),
        org_id=ctx.org_id,
        asset_id=feed.asset,
        name=description[:200],
        description=description,
        created_by=ctx.user_id,
        status="pending_approval",
        rule_spec_json=spec,
        last_simulation_json=simulation,
    )
    db.add(wf)
    db.flush()
    db.add(
        WorkflowVersion(
            id=new_id("version"),
            org_id=ctx.org_id,
            workflow_id=wf.id,
            version=1,
            status=wf.status,
            rule_spec_json=spec,
            simulation_json=simulation,
            created_by=ctx.user_id,
        )
    )
    record_audit(
        db, ctx, ctx.org_id, "live.replayed", "workflow", wf.id, details=simulation
    )
    db.commit()
    return {"id": wf.id, "simulation": simulation}


@router.post("/pause/{rule_id}")
def pause(
    rule_id: str,
    db=Depends(get_db),
    ctx=Depends(require_permission("workflows:approve")),
):
    wf = db.get(Workflow, rule_id)
    if not wf or wf.org_id != ctx.org_id or not wf.id.startswith("monitor-"):
        raise HTTPException(404, "Unknown monitor.")
    feed = db.scalar(select(Feed).where(Feed.asset == wf.asset_id).with_for_update())
    if wf.status != "active":
        raise HTTPException(409, "Rule is not active.")
    feed.timers = {k: v for k, v in feed.timers.items() if k != rule_id}
    wf.status = "approved"
    wf.active_version = None
    record_audit(db, ctx, ctx.org_id, "live.paused", "workflow", wf.id)
    db.commit()
    return {"id": wf.id}


@router.get("/workspace")
def workspace(
    asset: str = "",
    signal: str = "",
    db=Depends(get_db),
    ctx=Depends(require_permission("twins:read")),
):
    catalog = sources(db, ctx)
    lines = db.scalars(
        select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.node_type == "line")
    ).all()
    assets, chart = [], []
    feeds = db.execute(
        select(Feed, KGNode, UniversalConnector)
        .join(KGNode, KGNode.id == Feed.asset)
        .join(UniversalConnector, UniversalConnector.id == Feed.connector)
        .where(Feed.org_id == ctx.org_id)
        .order_by(KGNode.label, Feed.asset)
    ).all()
    for feed, node, conn in feeds:
        # Disposable preview databases are outside the persistent polling worker.
        if ctx.auth_method == "public_demo" and feed.source == "twin_sim":
            now = utcnow()
            if now.timestamp() - max((v["ts"] for v in feed.latest.values()), default=0) >= 2:
                collect(db, feed, simulated_twin_rows(node, feed, now))
        signals = [
            dict(**v, name=k, fresh=fresh(v)) for k, v in sorted(feed.latest.items())
        ]
        assets.append(
            dict(
                id=node.id,
                label=node.label,
                source=feed.source,
                key=feed.external,
                line=node.line_id,
                mode=conn.mode,
                name=conn.name,
                signals=signals,
                has_model=bool(node.geometry_spec),
            )
        )
        if (asset or feeds[0][0].asset) == feed.asset and signals:
            name = signal if signal in feed.latest else signals[0]["name"]
            chart = history(db, feed, name)
    if ctx.auth_method == "public_demo":
        db.commit()
    rules = db.scalars(
        select(Workflow)
        .where(Workflow.org_id == ctx.org_id, Workflow.id.startswith("monitor-"))
        .order_by(Workflow.created_at.desc())
    ).all()
    incidents = db.scalars(
        select(Incident)
        .where(
            Incident.org_id == ctx.org_id,
            Incident.asset_id.in_(select(Feed.asset).where(Feed.org_id == ctx.org_id)),
        )
        .order_by(Incident.created_at.desc())
        .limit(100)
    ).all()
    return dict(
        sources=[
            dict(id=k, name=v["name"], kind=v["kind"]) for k, v in catalog.items()
        ],
        lines=[dict(id=line.id, label=line.label) for line in lines],
        assets=assets,
        chart=chart,
        gap=MAX_GAP,
        rules=[
            dict(
                id=w.id,
                name=w.name,
                asset=w.asset_id,
                author=w.created_by,
                status=w.status,
                replay=w.last_simulation_json,
                spec=w.rule_spec_json,
            )
            for w in rules
        ],
        incidents=[
            dict(
                id=i.id,
                asset=i.asset_id,
                text=i.description,
                status=i.status,
                created=as_utc(i.created_at),
            )
            for i in incidents
        ],
    )


class AddMember(BaseModel):
    email: str
    role: Literal["supervisor", "engineer", "operator", "technician"]


@router.post("/members", status_code=201)
def add_member(
    body: AddMember, db=Depends(get_db), ctx=Depends(require_permission("org:manage"))
):
    from app.models import Account

    email = body.email.strip().lower()
    if not ctx.org_id or ctx.auth_method != "session_cookie" or ctx.role != "org_admin":
        raise HTTPException(403, "Workspace administrator required.")
    if not db.get(Account, email):
        raise HTTPException(
            404, "Ask your teammate to register on this installation first."
        )
    if db.get(WorkspaceMember, (ctx.org_id, email)):
        raise HTTPException(409, "Already a member of this workspace.")
    db.add(WorkspaceMember(org_id=ctx.org_id, email=email, role=body.role))
    record_audit(
        db,
        ctx,
        ctx.org_id,
        "member.added",
        "account",
        email,
        details={"role": body.role},
    )
    db.commit()
    return {"role": body.role}
