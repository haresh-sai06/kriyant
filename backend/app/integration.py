"""Transfer committed Studio events to the operational ledger exactly once."""
from datetime import datetime
from decimal import Decimal
from uuid import uuid5, NAMESPACE_URL

from sqlalchemy import select

from app import models as studio
from app.v1 import store as ops
from app.review import creation_event


def key(*parts):
    return str(uuid5(NAMESPACE_URL, "kriyant/" + "/".join(map(str, parts))))


def asset_key(machine):
    return ops.ASSET_M12_ID if machine == "M-12" else key("asset", machine)


def ensure(db, model, identifier, **values):
    row = db.get(model, identifier)
    if row is None:
        row = model(id=identifier, **values)
        db.add(row)
        db.flush()
    return row


def person(db, subject):
    return db.scalar(select(ops.User.id).where(ops.User.subject == subject))


def sync_lessons(source, db, asset, machine):
    for record in source.scalars(select(studio.ExperienceRecord).where(
            studio.ExperienceRecord.machine_id == machine)):
        identifier = key("experience", record.id)
        lesson = db.get(ops.Lesson, identifier)
        if not record.consent_granted or not record.reviewed_by or record.record_type == "retired_lesson":
            if lesson and not lesson.retired_at:
                lesson.status, lesson.retired_at = "retired", ops.utcnow()
            continue
        if lesson:
            continue
        author = creation_event(source, "experience_record", record.id, "lesson_captured")
        reviewer = creation_event(source, "experience_record", record.id, "lesson_reviewed")
        if not author or not reviewer:
            continue
        author_id = person(db, author.details_json.get("subject"))
        reviewer_id = person(db, reviewer.details_json.get("subject"))
        if not author_id or not reviewer_id or author_id == reviewer_id:
            continue
        ensure(db, ops.Lesson, identifier, site_id=asset.site_id, asset_id=asset.id,
               author_id=author_id, reviewer_id=reviewer_id, consent_at=author.created_at,
               revision=1, status="approved", body=record.title + ". " + record.summary,
               repair_refs=[{"repairId": record.id, "assetCode": asset.code, "summary": record.summary}])
    db.flush()


def dispatch(source, rule, payload):
    from worker.excursion import _apply_sample
    from app.routes.agent import version_digest

    machine = source.get(studio.Machine, rule.machine_id)
    if not rule.replay_passed or rule.replay_summary_json.get("digest") != version_digest(rule, machine):
        raise ValueError("Rule no longer matches reviewed replay.")
    author = creation_event(source, "monitoring_rule", rule.id, "rule_drafted")
    review = creation_event(source, "monitoring_rule", rule.id, "rule_approved_and_activated")
    if not author or not review:
        raise ValueError("Missing recorded approval.")
    with ops.init_v1()() as db, db.begin():
        author_id = person(db, author.details_json.get("subject"))
        reviewer_id = person(db, review.details_json.get("subject"))
        if not author_id or not reviewer_id or author_id == reviewer_id:
            raise ValueError("Review again with two mapped identities.")
        profile = source.get(studio.MachineScope, machine.id)
        site, line = (profile.site_id, profile.line_id) if profile else (ops.SITE1_ID, ops.LINE1_ID)
        asset = ensure(db, ops.Asset, asset_key(machine.id), site_id=site, line_id=line,
                       code=machine.id, state="nominal")
        signal_id = (ops.SIGNAL_S12_ID if machine.id == "M-12" and rule.metric == "vibration_mm_s"
                     else key("signal", machine.id, rule.metric))
        signal = ensure(db, ops.Signal, signal_id, site_id=site, asset_id=asset.id,
                        code=machine.id + "_" + rule.metric, metric=rule.metric,
                        unit=rule.unit, stale_after_s=rule.max_gap_seconds)
        limit = ensure(db, ops.Limit, key("limit", rule.id), site_id=site, signal_id=signal.id,
                       code="studio-" + str(rule.id), revision=rule.id + 1,
                       value=Decimal(str(rule.threshold)), approved_by=reviewer_id)
        agent = ensure(db, ops.Agent, key("agent", machine.id), site_id=site, asset_id=asset.id,
                       status="active")
        version = ensure(db, ops.Version, key("rule", rule.id), site_id=site, agent_id=agent.id,
                         number=rule.version, author_id=author_id, limit_id=limit.id,
                         duration_s=rule.duration_seconds, actions=list(rule.actions_json),
                         status="active")
        if agent.active_version_id and agent.active_version_id != version.id:
            db.get(ops.Version, agent.active_version_id).status = "retired"
        agent.active_version_id = version.id
        ensure(db, ops.Replay, key("replay", rule.id), site_id=site, version_id=version.id,
               fixture_id="suite", result="passed", evidence=rule.replay_summary_json)
        ensure(db, ops.Review, key("review", rule.id), site_id=site, version_id=version.id,
               reviewer_id=reviewer_id, decision="approve", reason=rule.rule_code, decided_at=rule.approved_at)
        ensure(db, ops.RuleState, key("state", rule.id), site_id=site, version_id=version.id, armed=True)
        state = db.scalar(select(ops.RuleState).where(ops.RuleState.version_id == version.id).with_for_update())
        sync_lessons(source, db, asset, machine.id)
        opened = False
        for index, event in enumerate(payload["events"]):
            sample_id = key("sample", machine.id, event["id"])
            if db.get(ops.Sample, sample_id):
                continue
            observed = ops.as_utc(datetime.fromisoformat(event["at"]))
            if payload.get("live_reading") and observed < ops.as_utc(rule.approved_at):
                continue
            if not payload.get("live_reading") and index == 0:
                state.high_since = state.last_event_at = None
            sample = ensure(db, ops.Sample, sample_id, site_id=site, signal_id=signal.id,
                            event_id=sample_id, observed_at=observed,
                            value=Decimal(str(event["value"])), quality=event["quality"])
            opened |= _apply_sample(db, state=state, asset=asset, signal=signal, version=version,
                                    limit=limit, sample=sample, previous_at=ops.as_utc(state.last_event_at)
                                    if state.last_event_at else None, inclusive=rule.operator == ">=")
        return {"evaluated": True, "triggered": opened, "rule_id": rule.id, "version_id": version.id}

def workspace_incidents(machine_id):
    with ops.init_v1()() as ledger:
        rows = ledger.execute(
            select(ops.Incident, ops.Signal, ops.User.display_name, ops.Ticket.external_id)
            .join(ops.Signal, ops.Signal.id == ops.Incident.signal_id)
            .outerjoin(ops.User, ops.User.id == ops.Incident.owner_id)
            .outerjoin(ops.Ticket, ops.Ticket.incident_id == ops.Incident.id)
            .where(ops.Incident.asset_id == asset_key(machine_id))
            .order_by(ops.Incident.opened_at.desc()).limit(100))
        return [{"id": incident.id, "status": "closed" if incident.state == "closed" else "open",
                 "state": incident.state, "metric": ("vibration_mm_s" if signal.id == ops.SIGNAL_S12_ID else signal.metric), "owner_name": owner or "Unassigned",
                 "alert_message": f"{machine_id} · {signal.metric} · {incident.state}",
                 "ticket": ticket or incident.ticket_status, "created_at": ops.iso_z(incident.opened_at)}
                for incident, signal, owner, ticket in rows]
