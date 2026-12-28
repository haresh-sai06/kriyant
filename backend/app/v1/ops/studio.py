"""Opt-in Studio fixture boundary. Disabled unless OPS_STUDIO_BRIDGE=fixture.

This module does not call Studio, Sarvam, or any network client. A Studio
``approved`` field is stored only as ignored evidence. Runtime authorization
stays on the local replay and review path.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.errors import V1Error
from app.v1.ops.models import (
    AssetProfile,
    Pipeline,
    PipelineRevision,
    StudioImport,
    StudioIncidentRef,
    StudioProposal,
)
from app.v1.ops.planner import digest_proposal
from app.v1.ops.service import CURATE_ROLES, provenance, require_capability
from app.v1.store import Actor, Asset, Incident, Lesson, Membership, Sample, Signal, User, iso_z, record_audit

CONTRACT = "kriyant.studio.export"
CONTRACT_VERSION = "0"
FLAG = "OPS_STUDIO_BRIDGE"
REVISION_RE = re.compile(r"^[A-Za-z0-9._:-]{1,80}$")
TOP_LEVEL = {
    "contract",
    "contractVersion",
    "fixture",
    "externalRevision",
    "exportedAt",
    "machine",
    "rule",
    "consent",
    "signals",
    "identity",
    "mapping",
    "incident",
}
PRIVATE_KEYS = {
    "lessonbody",
    "lesson_body",
    "summary",
    "transcript",
    "raw_transcript",
    "corrected_transcript",
    "audio",
    "audiobase64",
    "audio_base64",
    "phone",
    "email",
    "password",
    "token",
    "secret",
    "authorization",
}
MAX_BYTES = 32_000


def bridge_mode() -> str:
    raw = os.environ.get(FLAG, "off").strip().lower()
    if raw in {"", "off", "disabled", "0", "false"}:
        return "off"
    if raw == "fixture":
        return "fixture"
    return "refused"


def bridge_status() -> dict:
    mode = bridge_mode()
    return {
        "mode": mode,
        "importEnabled": mode == "fixture",
        "liveStudioBridgeConnected": False,
        "fixtureImportVerified": False,
        "studioExportsInRepository": False,
        "flag": FLAG,
        "contract": CONTRACT,
        "contractVersion": CONTRACT_VERSION,
        "provenance": provenance("v1.ops.studio"),
    }


def _issue(code: str, message: str) -> dict:
    return {"code": code, "message": message}


def _scrub(value: Any, stripped: list[str]) -> Any:
    if isinstance(value, dict):
        kept = {}
        for key, item in value.items():
            if str(key).lower() in PRIVATE_KEYS:
                stripped.append(str(key))
                continue
            kept[key] = _scrub(item, stripped)
        return kept
    if isinstance(value, list):
        return [_scrub(item, stripped) for item in value]
    return value


def _require_mapping(payload: dict) -> dict:
    mapping = payload.get("mapping")
    if not isinstance(mapping, dict) or mapping.get("reviewed") is not True:
        raise V1Error(422, "mapping_unreviewed", "Import requires a reviewed mapping revision.")
    revision = mapping.get("revision")
    if not isinstance(revision, str) or not REVISION_RE.fullmatch(revision):
        raise V1Error(422, "validation", "Mapping revision is not a stable id.")
    if not isinstance(mapping.get("assetId"), str):
        raise V1Error(422, "validation", "Mapping asset id is required.")
    signals = mapping.get("signals")
    account = mapping.get("account")
    if not isinstance(signals, list) or not signals:
        raise V1Error(422, "validation", "Mapping needs at least one signal row.")
    if not isinstance(account, dict):
        raise V1Error(422, "validation", "Mapping needs an explicit account row.")
    return mapping


def parse_fixture(payload: dict) -> tuple[dict, list[dict]]:
    """Validate a fictional export. Raises on shape errors. Issues stay visible."""
    if not isinstance(payload, dict):
        raise V1Error(422, "validation", "Studio export must be an object.")
    raw = json.dumps(payload, default=str)
    if len(raw.encode("utf-8")) > MAX_BYTES:
        raise V1Error(422, "validation", "Studio export is too large.")
    unknown = sorted(set(payload) - TOP_LEVEL)
    if unknown:
        raise V1Error(422, "validation", "Studio export contains an unknown field.", details={"fields": unknown})
    if payload.get("contract") != CONTRACT or payload.get("contractVersion") != CONTRACT_VERSION:
        raise V1Error(422, "validation", "Studio export contract is not the agreed fixture.")
    if payload.get("fixture") is not True:
        raise V1Error(422, "validation", "Only an explicit fictional fixture can be imported.")
    revision = payload.get("externalRevision")
    if not isinstance(revision, str) or not REVISION_RE.fullmatch(revision):
        raise V1Error(422, "validation", "External revision is not stable.")
    exported = payload.get("exportedAt")
    if not isinstance(exported, str):
        raise V1Error(422, "validation", "exportedAt must be a UTC timestamp.")
    try:
        parsed = datetime.fromisoformat(exported.replace("Z", "+00:00"))
    except ValueError as exc:
        raise V1Error(422, "validation", "exportedAt must be a UTC timestamp.") from exc
    if parsed.utcoffset() is None:
        raise V1Error(422, "validation", "exportedAt must include a timezone.")
    rule = payload.get("rule")
    consent = payload.get("consent")
    identity = payload.get("identity")
    signals = payload.get("signals")
    if not isinstance(rule, dict) or not isinstance(consent, dict) or not isinstance(identity, dict):
        raise V1Error(422, "validation", "Rule, consent, and identity are required.")
    if not isinstance(signals, list) or not signals:
        raise V1Error(422, "validation", "At least one Studio signal is required.")
    for key in ("metric", "unit", "operator", "languageCode", "ruleCode", "status"):
        if not isinstance(rule.get(key), str) or not rule[key].strip():
            raise V1Error(422, "validation", "Rule fields are incomplete.")
    if not isinstance(rule.get("threshold"), (int, float)) or isinstance(rule.get("threshold"), bool):
        raise V1Error(422, "validation", "Rule threshold must be a finite number.")
    if rule["threshold"] != rule["threshold"] or abs(rule["threshold"]) == float("inf"):
        raise V1Error(422, "validation", "Rule threshold must be a finite number.")
    if not isinstance(rule.get("version"), int) or isinstance(rule.get("version"), bool):
        raise V1Error(422, "validation", "Rule version must be an integer.")
    mapping = _require_mapping(payload)
    stripped: list[str] = []
    clean = _scrub(payload, stripped)
    issues: list[dict] = []
    if stripped:
        issues.append(_issue("private_field_omitted", "Private lesson, audio, or contact fields were dropped."))
    if "siteId" in mapping or "site_id" in mapping:
        issues.append(_issue("site_payload_ignored", "A site id in the export was ignored. Membership decides the site."))
    if rule.get("status") == "approved" or rule.get("approved") is True:
        issues.append(
            _issue(
                "studio_approval_ignored",
                "A Studio approved field is not runtime authorization. Local replay and review still apply.",
            )
        )
    if consent.get("required") is True and consent.get("granted") is not True:
        issues.append(_issue("missing_consent", "Consent is required and was not granted. No lesson text was stored."))
    clean["rule"] = {key: clean["rule"][key] for key in ("ruleCode", "version", "metric", "operator", "threshold", "unit", "durationSeconds", "languageCode", "status") if key in clean["rule"]}
    return clean, issues


def _asset_on_line(db: Session, actor: Actor, asset_id: str) -> Asset:
    asset = db.get(Asset, asset_id)
    if asset is None or asset.site_id != actor.site_id or (actor.line_id and asset.line_id != actor.line_id):
        raise V1Error(404, "not_found", "Mapped asset is not on this line.")
    return asset


def _identity_issues(db: Session, actor: Actor, payload: dict) -> list[dict]:
    identity = payload["identity"]
    account = payload["mapping"]["account"]
    studio_id = str(identity.get("studioAccountId") or "").strip()
    display = str(identity.get("displayName") or "").strip()
    mapped_user = str(account.get("userId") or "").strip()
    mapped_studio = str(account.get("studioAccountId") or "").strip()
    issues: list[dict] = []
    if not studio_id or not display or studio_id != mapped_studio or not mapped_user:
        issues.append(_issue("conflicting_identity", "The Studio account is not explicitly paired on the reviewed mapping."))
        return issues
    users = list(
        db.scalars(
            select(User)
            .join(Membership, Membership.user_id == User.id)
            .where(Membership.site_id == actor.site_id, Membership.active.is_(True))
        )
    )
    if any(studio_id == user.id or studio_id == user.subject for user in users):
        issues.append(
            _issue(
                "identity_namespace_mismatch",
                "A Studio cookie id is not a /v1 membership, even when the text matches.",
            )
        )
    same_name = {user.id: user for user in users if user.display_name == display}
    if len(same_name) != 1 or mapped_user not in same_name:
        issues.append(
            _issue(
                "conflicting_identity",
                "Display name does not authorize this mapping. The paired membership does not match that name on this site.",
            )
        )
    return issues


def _signal_issues(db: Session, actor: Actor, asset: Asset, payload: dict) -> list[dict]:
    issues: list[dict] = []
    rows = payload["mapping"]["signals"]
    by_studio: dict[str, str] = {}
    for row in rows:
        if not isinstance(row, dict):
            issues.append(_issue("unknown_signal", "A mapping row is not a signal pair."))
            continue
        studio_signal = str(row.get("studioSignalId") or "")
        signal_id = str(row.get("signalId") or "")
        if not studio_signal or not signal_id:
            issues.append(_issue("unknown_signal", "A mapping row is missing a signal id."))
            continue
        by_studio[studio_signal] = signal_id
    rule_unit = str(payload["rule"].get("unit") or "")
    rule_metric = str(payload["rule"].get("metric") or "")
    for item in payload["signals"]:
        if not isinstance(item, dict):
            issues.append(_issue("unknown_signal", "A Studio signal is not an object."))
            continue
        studio_signal = str(item.get("studioSignalId") or "")
        signal_id = by_studio.get(studio_signal)
        if signal_id is None:
            issues.append(_issue("unknown_signal", f"Studio signal {studio_signal or '(blank)'} has no reviewed mapping."))
            continue
        signal = db.get(Signal, signal_id)
        if signal is None or signal.site_id != actor.site_id or signal.asset_id != asset.id:
            issues.append(_issue("unknown_signal", "Mapped signal is not on the mapped asset."))
            continue
        export_unit = str(item.get("unit") or "")
        if export_unit != signal.unit or rule_unit != signal.unit:
            issues.append(_issue("wrong_unit", f"Unit {export_unit or rule_unit} does not match {signal.unit}. No conversion was applied."))
        if str(item.get("metric") or "") != signal.metric or rule_metric != signal.metric:
            issues.append(_issue("unknown_signal", "Metric does not match the mapped signal."))
    return issues


def _store_proposal(db: Session, actor: Actor, asset: Asset, row: StudioImport, issues: list[dict]) -> StudioProposal:
    pipeline = db.scalar(select(Pipeline).where(Pipeline.site_id == actor.site_id, Pipeline.asset_id == asset.id))
    if pipeline is None:
        pipeline = Pipeline(site_id=actor.site_id, line_id=asset.line_id, asset_id=asset.id, activated_revision=None)
        db.add(pipeline)
        db.flush()
    current = db.scalar(
        select(PipelineRevision.revision)
        .where(PipelineRevision.site_id == actor.site_id, PipelineRevision.pipeline_id == pipeline.id)
        .order_by(PipelineRevision.revision.desc())
    )
    number = int(current or 0) + 1
    profile = db.scalar(select(AssetProfile).where(AssetProfile.site_id == actor.site_id, AssetProfile.asset_id == asset.id))
    body = {
        "plannerVersion": "studio-fixture-0",
        "plannerLabel": "Studio fixture import",
        "selectionBasis": "studio_fixture",
        "status": "needs_clarification",
        "nodes": [],
        "edges": [],
        "inputs": [],
        "parameters": {},
        "ruleCandidates": [],
        "explanations": [
            "Imported from a fictional Studio export. Nothing is activated.",
            "Local replay and an independent review are still required.",
        ],
        "unsupportedRequirements": [{"code": issue["code"], "message": issue["message"]} for issue in issues],
        "validationFailures": [{"code": issue["code"], "message": issue["message"]} for issue in issues],
        "questions": ["Replay this draft on the local gate before review."],
        "nextSteps": ["Replay draft", "Approve only after an independent supervisor reviews this revision."],
        "blockedActions": ["plc_write", "machine_control", "auto_approve"],
        "sourceIdentity": "studio_fixture",
        "demo": True,
        "externalModel": False,
        "activated": False,
        "execution": "none",
        "deployable": False,
        "studioApprovalIgnored": True,
        "runtimeAuthorized": False,
        "externalRevision": row.external_revision,
        "profileRevision": int(profile.revision or 1) if profile is not None else 0,
        "evidenceCutoff": row.external_revision[:64],
    }
    body["contentDigest"] = digest_proposal(body)
    revision = PipelineRevision(
        site_id=actor.site_id,
        pipeline_id=pipeline.id,
        asset_id=asset.id,
        revision=number,
        status="needs_clarification",
        profile_revision=int(body["profileRevision"]),
        evidence_cutoff=body["evidenceCutoff"],
        planner_version="studio-fixture-0",
        author=actor.user_id,
        content_digest=body["contentDigest"],
        body_json=body,
    )
    db.add(revision)
    pipeline.head_revision = number
    proposal = StudioProposal(
        site_id=actor.site_id,
        import_id=row.id,
        pipeline_id=pipeline.id,
        pipeline_revision=number,
        status="inactive",
        runtime_authorized=0,
        replay_passed=0,
        local_review="pending",
    )
    db.add(proposal)
    db.flush()
    return proposal


def _link_incident(db: Session, actor: Actor, payload: dict, row: StudioImport, issues: list[dict]) -> str | None:
    incident = payload.get("incident")
    if not isinstance(incident, dict):
        return None
    key = str(incident.get("studioIncidentKey") or "").strip()
    if not key or not REVISION_RE.fullmatch(key):
        issues.append(_issue("unknown_signal", "Studio incident key is missing."))
        return None
    existing = db.scalar(
        select(StudioIncidentRef).where(
            StudioIncidentRef.site_id == actor.site_id,
            StudioIncidentRef.studio_incident_key == key,
        )
    )
    if existing is not None:
        issues.append(_issue("duplicate_incident", "This Studio incident key is already linked. A second incident was not created."))
        return existing.incident_id
    wanted = incident.get("v1IncidentId")
    found = None
    if isinstance(wanted, str) and wanted:
        candidate = db.get(Incident, wanted)
        asset = db.get(Asset, candidate.asset_id) if candidate is not None else None
        if candidate is None or candidate.site_id != actor.site_id or asset is None or (actor.line_id and asset.line_id != actor.line_id):
            issues.append(_issue("unknown_signal", "The named v1 incident is not on this line. Nothing was created."))
        else:
            found = candidate.id
    db.add(
        StudioIncidentRef(
            site_id=actor.site_id,
            studio_incident_key=key,
            incident_id=found,
            import_id=row.id,
        )
    )
    return found


def _document(row: StudioImport, proposal: StudioProposal | None, incident_id: str | None, *, duplicate: bool) -> dict:
    issues = json.loads(row.issues_json)
    return {
        "importId": row.id,
        "externalRevision": row.external_revision,
        "duplicate": duplicate,
        "fixture": True,
        "liveStudioBridgeConnected": False,
        "issues": issues,
        "proposal": None
        if proposal is None
        else {
            "proposalId": proposal.id,
            "pipelineId": proposal.pipeline_id,
            "revision": proposal.pipeline_revision,
            "status": proposal.status,
            "localReview": proposal.local_review,
            "replayPassed": False,
            "runtimeAuthorized": False,
            "activated": False,
        },
        "incidentId": incident_id,
        "incidentCreated": False,
        "provenance": provenance("v1.ops.studio.fixture"),
    }


def import_fixture(db: Session, principal: Principal, actor: Actor, payload: dict) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.studio.import.denied")
    mode = bridge_mode()
    if mode == "off":
        raise V1Error(409, "studio_bridge_disabled", "Studio import is off.")
    if mode != "fixture":
        raise V1Error(409, "studio_bridge_refused", "A live Studio bridge is not connected.")
    clean, issues = parse_fixture(payload)
    before_incidents = db.scalar(select(func.count()).select_from(Incident).where(Incident.site_id == actor.site_id))
    before_lessons = db.scalar(select(func.count()).select_from(Lesson).where(Lesson.site_id == actor.site_id))
    existing = db.scalar(
        select(StudioImport).where(
            StudioImport.site_id == actor.site_id,
            StudioImport.external_revision == clean["externalRevision"],
        )
    )
    if existing is not None:
        issues = json.loads(existing.issues_json)
        if not any(item.get("code") == "duplicate_revision" for item in issues):
            issues.append(_issue("duplicate_revision", "This external revision was already imported. No second proposal was stored."))
            existing.issues_json = json.dumps(issues)
        proposal = db.scalar(select(StudioProposal).where(StudioProposal.site_id == actor.site_id, StudioProposal.import_id == existing.id))
        record_audit(db, site_id=actor.site_id, actor_id=actor.user_id, action="ops.studio.import", resource_id=existing.id, result="duplicate", trace_id=actor.trace_id)
        document = _document(existing, proposal, None, duplicate=True)
        document["incidentCountUnchanged"] = True
        return document
    asset = _asset_on_line(db, actor, str(clean["mapping"]["assetId"]))
    issues.extend(_identity_issues(db, actor, clean))
    issues.extend(_signal_issues(db, actor, asset, clean))
    encoded = json.dumps(clean, sort_keys=True, separators=(",", ":"), default=str)
    row = StudioImport(
        site_id=actor.site_id,
        line_id=asset.line_id,
        external_revision=clean["externalRevision"],
        contract_version=CONTRACT_VERSION,
        importer_id=actor.user_id,
        issues_json=json.dumps(issues),
        payload_sha256=hashlib.sha256(encoded.encode("utf-8")).hexdigest(),
        fixture=1,
        live_connected=0,
    )
    db.add(row)
    db.flush()
    incident_id = _link_incident(db, actor, clean, row, issues)
    row.issues_json = json.dumps(issues)
    proposal = _store_proposal(db, actor, asset, row, issues)
    after_incidents = db.scalar(select(func.count()).select_from(Incident).where(Incident.site_id == actor.site_id))
    after_lessons = db.scalar(select(func.count()).select_from(Lesson).where(Lesson.site_id == actor.site_id))
    if after_incidents != before_incidents or after_lessons != before_lessons:
        raise V1Error(409, "conflict", "Import refused to write incidents or lessons.")
    record_audit(db, site_id=actor.site_id, actor_id=actor.user_id, action="ops.studio.import", resource_id=row.id, result="ok", trace_id=actor.trace_id)
    document = _document(row, proposal, incident_id, duplicate=False)
    document["incidentCountUnchanged"] = True
    return document


def incident_summary(db: Session, actor: Actor, incident_id: str) -> dict:
    incident = db.get(Incident, incident_id)
    asset = db.get(Asset, incident.asset_id) if incident is not None else None
    if incident is None or incident.site_id != actor.site_id or asset is None or (actor.line_id and asset.line_id != actor.line_id):
        raise V1Error(404, "not_found", "Incident not found.")
    signal = db.get(Signal, incident.signal_id)
    samples = list(
        db.scalars(
            select(Sample)
            .where(Sample.site_id == actor.site_id, Sample.signal_id == incident.signal_id)
            .order_by(Sample.observed_at.desc())
            .limit(5)
        )
    )
    membership = None
    if incident.owner_id:
        membership = db.scalar(
            select(Membership).where(
                Membership.site_id == actor.site_id,
                Membership.user_id == incident.owner_id,
                Membership.active.is_(True),
            )
        )
    return {
        "incidentId": incident.id,
        "assetId": incident.asset_id,
        "assetCode": asset.code,
        "lineId": asset.line_id,
        "signalId": incident.signal_id,
        "signalCode": None if signal is None else signal.code,
        "metric": None if signal is None else signal.metric,
        "unit": None if signal is None else signal.unit,
        "state": incident.state,
        "openedAt": iso_z(incident.opened_at),
        "closedAt": iso_z(incident.closed_at) if incident.closed_at else None,
        "ownerId": incident.owner_id,
        "ownerRole": None if membership is None else membership.role,
        "sourceIds": {"versionId": incident.version_id, "queueId": incident.queue_id},
        "observed": [
            {
                "sampleId": sample.id,
                "observedAt": iso_z(sample.observed_at),
                "value": str(sample.value),
                "quality": sample.quality,
            }
            for sample in samples
        ],
        "ticketStatus": incident.ticket_status,
        "omitted": ["findings", "lessonBody", "voiceRecording", "contact"],
        "published": False,
        "liveStudioBridgeConnected": False,
        "provenance": provenance("v1.ops.studio.summary"),
    }
