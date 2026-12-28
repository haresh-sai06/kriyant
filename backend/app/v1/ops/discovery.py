"""Discovery review, confirmation, and machine profiles.

Only an explicit confirm writes assets, signals, and active bindings.
A changed live mapping retires the previous binding and invalidates pending
approvals. Samples and history stay. Rules are not activated here.
"""

from __future__ import annotations

import os
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.errors import V1Error
from app.v1.ops.dictionary import DICTIONARY_VERSION, METRICS, classify_tag, mark_collisions
from app.v1.ops.models import (
    AssetProfile,
    Candidate,
    Connection,
    DiscoveryRun,
    OpsApproval,
    OpsJob,
    SignalBinding,
    SimPreviewPoint,
)
from app.v1.ops.schema import AnalyzeIn, CandidatePatch, ConfirmIn, ProfilePatch
from app.v1.ops.service import (
    CURATE_ROLES,
    provenance,
    reject_foreign_site,
    require_capability,
    unavailable,
)
from app.v1.store import Actor, Asset, Line, Signal, Sample, as_utc, iso_z, new_id, record_audit, utcnow

PROFILE_FIELDS = (
    "machineClass",
    "purpose",
    "inputs",
    "outputs",
    "operatingModes",
    "cycleMarkers",
    "sensors",
    "approvedLimits",
    "sourceReferences",
    "technicianNotes",
)


def _detail(row: Candidate) -> dict:
    raw = row.detail_json if isinstance(row.detail_json, dict) else {}
    return dict(raw)


def _save_detail(row: Candidate, detail: dict) -> None:
    row.detail_json = dict(detail)


def annotate_candidate(row: Candidate, *, label: str, raw_path: str, cadence_s: int, data_type: str, unit: str | None) -> dict:
    """Classify one candidate. A reviewer correction in detail_json wins over the manifest unit."""
    detail = _detail(row)
    if row.mapping_state == "confirmed" and not detail.get("removed"):
        detail["band"] = "exact"
        detail["mappingState"] = "confirmed"
        _save_detail(row, detail)
        return detail
    if detail.get("ignoreReason"):
        detail["band"] = "unresolved"
        detail["mappingState"] = "rejected"
        _save_detail(row, detail)
        return detail
    declared = detail.get("correctedUnit", unit)
    classified = classify_tag(row.tag_key, declared if declared else None, detail.get("dataType") or data_type)
    detail.update(
        {
            "displayLabel": detail.get("displayLabel") or label,
            "rawPath": raw_path,
            "declaredUnit": declared,
            "dataType": detail.get("dataType") or data_type,
            "cadenceS": cadence_s,
            "band": classified["band"],
            "canonical": classified["canonical"],
            "canonicalUnit": classified["canonicalUnit"],
            "issues": list(classified["issues"]),
            "question": classified["question"],
            "reason": classified["reason"],
            "dictionaryVersion": DICTIONARY_VERSION,
            "include": detail.get("include", classified["band"] == "exact"),
            "removed": bool(detail.get("removed")),
            "examples": list(detail.get("examples") or []),
        }
    )
    if detail["removed"]:
        detail["issues"] = list(dict.fromkeys([*detail["issues"], "removed"]))
        detail["band"] = "unresolved"
    if classified["band"] == "exact" and row.mapping_state == "unmatched":
        row.mapping_state = "proposed"
    elif classified["band"] == "suggested" and row.mapping_state == "unmatched":
        row.mapping_state = "proposed"
    elif classified["band"] == "unresolved" and row.mapping_state == "proposed":
        row.mapping_state = "unmatched"
    detail["mappingState"] = row.mapping_state
    _save_detail(row, detail)
    return detail


def _manifest_index(document: dict) -> dict[tuple[str, str], dict]:
    index: dict[tuple[str, str], dict] = {}
    for device in document.get("devices") or []:
        for signal in device.get("signals") or []:
            index[(device["deviceKey"], signal["rawAlias"])] = {"device": device, "signal": signal}
    return index


def sync_discovery(db: Session, row: Connection, run: DiscoveryRun) -> dict:
    """Record added and removed tags. Confirmed history is not deleted."""
    document = row.manifest_json or {}
    index = _manifest_index(document)
    existing = list(
        db.scalars(select(Candidate).where(Candidate.site_id == row.site_id, Candidate.discovery_run_id == run.id))
    )
    by_key = {(item.external_device_key, item.tag_key): item for item in existing}
    added = 0
    removed = 0
    cadence = int(document.get("cadenceS") or 5)
    for key, spec in index.items():
        device = spec["device"]
        signal = spec["signal"]
        candidate = by_key.get(key)
        if candidate is None:
            candidate = Candidate(
                site_id=row.site_id,
                discovery_run_id=run.id,
                connection_id=row.id,
                external_device_key=key[0],
                tag_key=key[1],
                confidence=None,
                mapping_state="unmatched",
                revision=1,
            )
            db.add(candidate)
            db.flush()
            added += 1
        detail = annotate_candidate(
            candidate,
            label=device.get("label") or key[0],
            raw_path=f"{key[0]}/{key[1]}",
            cadence_s=int(signal.get("cadenceS") or cadence),
            data_type="number",
            unit=signal.get("unit"),
        )
        if detail.get("removed"):
            detail["removed"] = False
            detail["returnedOnRescan"] = True
            issues = [issue for issue in detail.get("issues") or [] if issue != "removed"]
            detail["issues"] = issues
            _save_detail(candidate, detail)
            annotate_candidate(
                candidate,
                label=device.get("label") or key[0],
                raw_path=f"{key[0]}/{key[1]}",
                cadence_s=int(signal.get("cadenceS") or cadence),
                data_type="number",
                unit=signal.get("unit"),
            )
    for key, candidate in by_key.items():
        if key in index:
            continue
        detail = _detail(candidate)
        if not detail.get("removed"):
            removed += 1
        detail["removed"] = True
        detail["absentOnRescan"] = True
        _save_detail(candidate, detail)
        annotate_candidate(
            candidate,
            label=detail.get("displayLabel") or key[0],
            raw_path=detail.get("rawPath") or f"{key[0]}/{key[1]}",
            cadence_s=int(detail.get("cadenceS") or cadence),
            data_type=detail.get("dataType") or "number",
            unit=detail.get("declaredUnit"),
        )
    db.flush()
    return {"added": added, "removed": removed, "dictionaryVersion": DICTIONARY_VERSION}


def _examples(db: Session, row: Connection, device_key: str, tag_key: str) -> list[dict]:
    points = list(
        db.scalars(
            select(SimPreviewPoint)
            .where(
                SimPreviewPoint.site_id == row.site_id,
                SimPreviewPoint.connection_id == row.id,
                SimPreviewPoint.device_key == device_key,
                SimPreviewPoint.tag_key == tag_key,
            )
            .order_by(SimPreviewPoint.seq.desc())
            .limit(8)
        )
    )
    points.reverse()
    values = []
    for point in points:
        values.append(
            {
                "seq": int(point.seq),
                "value": point.value_text,
                "unit": point.unit,
                "quality": point.quality,
                "observedAt": iso_z(point.observed_at),
                "demo": True,
                "source": "simulator-preview",
            }
        )
    return values


def _candidate_body(db: Session, connection: Connection, row: Candidate, device_class: str | None) -> dict:
    detail = _detail(row)
    if not detail.get("dictionaryVersion"):
        detail = annotate_candidate(
            row,
            label=detail.get("displayLabel") or row.external_device_key,
            raw_path=detail.get("rawPath") or f"{row.external_device_key}/{row.tag_key}",
            cadence_s=int(detail.get("cadenceS") or 5),
            data_type=detail.get("dataType") or "number",
            unit=detail.get("declaredUnit"),
        )
    examples = _examples(db, connection, row.external_device_key, row.tag_key)
    if examples:
        detail["examples"] = examples
    return {
        "candidateId": row.id,
        "revision": int(row.revision or 1),
        "deviceKey": row.external_device_key,
        "tagKey": row.tag_key,
        "displayLabel": detail.get("displayLabel") or row.external_device_key,
        "rawPath": detail.get("rawPath") or f"{row.external_device_key}/{row.tag_key}",
        "declaredUnit": detail.get("declaredUnit"),
        "canonical": detail.get("canonical"),
        "canonicalUnit": detail.get("canonicalUnit"),
        "dataType": detail.get("dataType") or "number",
        "cadenceS": detail.get("cadenceS"),
        "band": detail.get("band") or "unresolved",
        "issues": list(detail.get("issues") or []),
        "question": detail.get("question"),
        "reason": detail.get("reason"),
        "include": bool(detail.get("include")),
        "mappingState": row.mapping_state,
        "removed": bool(detail.get("removed")),
        "examples": examples,
        "dictionaryVersion": detail.get("dictionaryVersion") or DICTIONARY_VERSION,
        "suggestedClass": None if device_class in (None, "unclassified") else device_class,
        "evidence": "simulator-preview" if connection.kind == "simulator" else "declared",
    }


def _device_class(connection: Connection, device_key: str) -> str | None:
    document = connection.manifest_json or {}
    for device in document.get("devices") or []:
        if device.get("deviceKey") == device_key:
            return device.get("equipmentClass")
    return None


def _group(db: Session, connection: Connection, rows: list[Candidate]) -> list[dict]:
    grouped: dict[str, list[Candidate]] = {}
    for row in rows:
        grouped.setdefault(row.external_device_key, []).append(row)
    devices = []
    for device_key, items in grouped.items():
        equipment = _device_class(connection, device_key)
        bodies = [_candidate_body(db, connection, item, equipment) for item in items]
        mark_collisions(bodies)
        unresolved = [body["tagKey"] for body in bodies if body["band"] == "unresolved" and body["mappingState"] != "rejected"]
        mapped = [body["tagKey"] for body in bodies if body["mappingState"] == "confirmed"]
        devices.append(
            {
                "deviceKey": device_key,
                "displayLabel": bodies[0]["displayLabel"] if bodies else device_key,
                "suggestedClass": None if equipment in (None, "unclassified") else equipment,
                "classSource": "manifest" if equipment and equipment != "unclassified" else "unresolved",
                "mappedTags": mapped,
                "unresolvedIssues": unresolved,
                "candidates": bodies,
            }
        )
    return devices


def _owned_run(db: Session, actor: Actor, discovery_id: str) -> tuple[DiscoveryRun, Connection]:
    run = db.scalar(select(DiscoveryRun).where(DiscoveryRun.site_id == actor.site_id, DiscoveryRun.id == discovery_id))
    if run is None:
        unavailable(db, actor)
    connection = db.scalar(select(Connection).where(Connection.site_id == actor.site_id, Connection.id == run.connection_id))
    if connection is None or (actor.line_id and connection.line_id != actor.line_id):
        unavailable(db, actor)
    return run, connection


def get_discovery(db: Session, actor: Actor, discovery_id: str) -> dict:
    run, connection = _owned_run(db, actor, discovery_id)
    rows = list(
        db.scalars(
            select(Candidate).where(Candidate.site_id == actor.site_id, Candidate.discovery_run_id == run.id)
        )
    )
    devices = _group(db, connection, rows)
    report = _report(db, connection, run, devices)
    return {
        "discoveryRunId": run.id,
        "connectionId": connection.id,
        "scanKey": run.scan_key,
        "status": run.status,
        "identity": "simulator" if connection.kind == "simulator" else "external_gateway",
        "demo": connection.kind == "simulator",
        "dictionaryVersion": DICTIONARY_VERSION,
        "devices": devices,
        "bands": {
            "exact": sum(1 for device in devices for item in device["candidates"] if item["band"] == "exact"),
            "suggested": sum(1 for device in devices for item in device["candidates"] if item["band"] == "suggested"),
            "unresolved": sum(1 for device in devices for item in device["candidates"] if item["band"] == "unresolved"),
        },
        "report": report,
        "suggestedTopology": (connection.setup_json or {}).get("suggestedTopology"),
        "productionConnectionConfirmed": connection.production_confirmed_at is not None,
        "provenance": provenance("v1.discovery_runs"),
    }


def patch_candidate(db: Session, principal: Principal, actor: Actor, candidate_id: str, body: CandidatePatch) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.candidate.denied")
    row = db.scalar(select(Candidate).where(Candidate.site_id == actor.site_id, Candidate.id == candidate_id))
    if row is None:
        unavailable(db, actor)
    connection = db.scalar(select(Connection).where(Connection.site_id == actor.site_id, Connection.id == row.connection_id))
    if connection is None or (actor.line_id and connection.line_id != actor.line_id):
        unavailable(db, actor)
    if int(row.revision or 1) != body.expectedRevision:
        raise V1Error(409, "stale_revision", "The candidate revision is stale.")
    if row.mapping_state == "confirmed" and body.declaredUnit is not None:
        raise V1Error(409, "conflict", "A live mapping needs a new revision through confirm.")
    detail = _detail(row)
    if body.displayLabel is not None:
        detail["displayLabel"] = body.displayLabel.strip()
    if body.include is not None:
        detail["include"] = body.include
    if body.ignoreReason is not None:
        reason = body.ignoreReason.strip()
        if not reason:
            raise V1Error(422, "validation", "Invalid fields.")
        detail["ignoreReason"] = reason
        detail["include"] = False
        row.mapping_state = "rejected"
    if body.declaredUnit is not None:
        detail["correctedUnit"] = body.declaredUnit.strip()
        detail["correctionAuthor"] = actor.user_id
    _save_detail(row, detail)
    row.revision = int(row.revision or 1) + 1
    annotate_candidate(
        row,
        label=detail.get("displayLabel") or row.external_device_key,
        raw_path=detail.get("rawPath") or f"{row.external_device_key}/{row.tag_key}",
        cadence_s=int(detail.get("cadenceS") or 5),
        data_type=detail.get("dataType") or "number",
        unit=detail.get("correctedUnit", detail.get("declaredUnit")),
    )
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.candidate.patch",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    equipment = _device_class(connection, row.external_device_key)
    return _candidate_body(db, connection, row, equipment)


def _line(db: Session, connection: Connection) -> Line:
    line = db.get(Line, connection.line_id)
    if line is None or line.site_id != connection.site_id:
        raise V1Error(409, "conflict", "Connection line is missing.")
    return line


def _field(value, uncertainty: str, author: str, source: str) -> dict:
    return {
        "value": value,
        "uncertainty": uncertainty,
        "author": author,
        "provenance": {
            "source": source,
            "dictionaryVersion": DICTIONARY_VERSION,
            "untrusted": source == "manual_excerpt",
            "externalModel": False,
        },
    }


def _profile_body(profile: AssetProfile) -> dict:
    body = profile.body_json if isinstance(profile.body_json, dict) else {}
    return {
        "profileId": profile.id,
        "assetId": profile.asset_id,
        "label": profile.label,
        "revision": int(profile.revision or 1),
        "fields": {name: body.get(name) for name in PROFILE_FIELDS},
        "excerpts": list(body.get("excerpts") or []),
        "updatedAt": iso_z(profile.updated_at) if profile.updated_at else None,
        "externalModel": False,
        "provenance": provenance("v1.asset_profiles"),
    }


def _upsert_profile(
    db: Session,
    connection: Connection,
    asset: Asset,
    *,
    author: str,
    machine_class: str | None,
    sensors: list[str],
    manifest_version: str | None,
) -> AssetProfile:
    profile = db.scalar(select(AssetProfile).where(AssetProfile.site_id == asset.site_id, AssetProfile.asset_id == asset.id))
    klass_known = bool(machine_class) and machine_class != "unclassified"
    fields = {
        "machineClass": _field(machine_class if klass_known else None, "declared" if klass_known else "unknown", author, "manifest" if klass_known else "unspecified"),
        "purpose": _field(None, "unknown", author, "unspecified"),
        "inputs": _field([], "unknown", author, "unspecified"),
        "outputs": _field([], "unknown", author, "unspecified"),
        "operatingModes": _field(["production"], "declared", author, "manifest"),
        "cycleMarkers": _field([], "unknown", author, "unspecified"),
        "sensors": _field(sensors, "declared", author, "confirmed_bindings"),
        "approvedLimits": _field(None, "unknown", author, "not_approved"),
        "sourceReferences": _field(
            [{"manifestVersion": manifest_version, "fictionalLimitsApproved": False}],
            "declared",
            author,
            "manifest",
        ),
        "technicianNotes": _field("", "unknown", author, "empty"),
    }
    if profile is None:
        profile = AssetProfile(
            site_id=asset.site_id,
            line_id=asset.line_id,
            asset_id=asset.id,
            label=asset.code,
            revision=1,
            body_json={**fields, "excerpts": []},
            updated_at=utcnow(),
        )
        db.add(profile)
    else:
        current = profile.body_json if isinstance(profile.body_json, dict) else {}
        fields["purpose"] = current.get("purpose") or fields["purpose"]
        fields["technicianNotes"] = current.get("technicianNotes") or fields["technicianNotes"]
        excerpts = list(current.get("excerpts") or [])
        profile.revision = int(profile.revision or 1) + 1
        profile.body_json = {**fields, "excerpts": excerpts}
        profile.updated_at = utcnow()
        profile.label = asset.code
    db.flush()
    return profile


def _enqueue_once(db: Session, connection: Connection, kind: str, dedup_key: str, payload: dict) -> tuple[OpsJob, bool]:
    existing = db.scalar(
        select(OpsJob).where(
            OpsJob.site_id == connection.site_id,
            OpsJob.dedup_key == dedup_key,
            OpsJob.status.in_(("queued", "leased", "succeeded")),
        )
    )
    if existing is not None:
        return existing, True
    job = OpsJob(
        site_id=connection.site_id,
        line_id=connection.line_id,
        kind=kind,
        status="queued",
        dedup_key=dedup_key,
        payload=payload,
        attempts=0,
        not_before=as_utc(utcnow()),
    )
    db.add(job)
    db.flush()
    return job, False


def _asset_code(connection: Connection, device_key: str) -> str:
    prefix = connection.code_prefix or "SIM"
    return f"{prefix}-{device_key}"[:64]


def _signal_code(asset_code: str, metric: str, revision: int) -> str:
    base = f"{asset_code}-{metric}"
    if revision <= 1:
        return base[:64]
    return f"{base}-r{revision}"[:64]


def _active_binding(db: Session, connection: Connection, device_key: str, tag_key: str) -> SignalBinding | None:
    return db.scalar(
        select(SignalBinding).where(
            SignalBinding.site_id == connection.site_id,
            SignalBinding.connection_id == connection.id,
            SignalBinding.external_device_key == device_key,
            SignalBinding.tag_key == tag_key,
            SignalBinding.status == "active",
        )
    )


def _invalidate(db: Session, site_id: str, asset_id: str, reason: str) -> int:
    rows = list(
        db.scalars(
            select(OpsApproval).where(
                OpsApproval.site_id == site_id,
                OpsApproval.asset_id == asset_id,
                OpsApproval.status == "pending",
            )
        )
    )
    for row in rows:
        row.status = "invalidated"
        row.reason = reason
    return len(rows)


def _persist_collisions(rows: list[Candidate]) -> None:
    groups: dict[tuple[str, str], list[Candidate]] = {}
    for row in rows:
        detail = _detail(row)
        metric = detail.get("canonical")
        if detail.get("band") != "exact" or not metric:
            continue
        groups.setdefault((row.external_device_key, str(metric)), []).append(row)
    for group in groups.values():
        if len(group) < 2:
            continue
        for row in group:
            detail = _detail(row)
            issues = list(detail.get("issues") or [])
            if "collision" not in issues:
                issues.append("collision")
            detail["issues"] = issues
            detail["band"] = "unresolved"
            detail["reason"] = "Two tags on this device propose the same canonical metric."
            _save_detail(row, detail)


def _apply_one(
    db: Session,
    connection: Connection,
    candidate: Candidate,
    *,
    author: str,
    acknowledge_remap: bool,
) -> dict:
    detail = _detail(candidate)
    if detail.get("band") != "exact" or not detail.get("include") or detail.get("removed"):
        return {"candidateId": candidate.id, "status": "skipped", "reason": "not_exact"}
    if candidate.mapping_state == "rejected":
        return {"candidateId": candidate.id, "status": "skipped", "reason": "ignored"}
    metric = detail.get("canonical")
    unit = detail.get("canonicalUnit")
    if not metric or metric not in METRICS or not unit:
        return {"candidateId": candidate.id, "status": "rejected", "reason": "unresolved"}
    if os.environ.get("OPS_CONFIRM_INTERRUPT") == "1":
        seen = int(os.environ.get("OPS_CONFIRM_SEEN") or "0")
        os.environ["OPS_CONFIRM_SEEN"] = str(seen + 1)
        if seen >= 1:
            raise RuntimeError("interrupted confirmation")
    line = _line(db, connection)
    code = _asset_code(connection, candidate.external_device_key)
    asset = db.scalar(select(Asset).where(Asset.site_id == connection.site_id, Asset.code == code))
    if asset is None:
        asset = Asset(
            site_id=connection.site_id,
            line_id=line.id,
            code=code,
            state="observing",
        )
        db.add(asset)
        db.flush()
    binding = _active_binding(db, connection, candidate.external_device_key, candidate.tag_key)
    target_unit = METRICS[metric]["unit"]
    if binding is not None:
        signal = db.get(Signal, binding.signal_id)
        declared = detail.get("correctedUnit") or detail.get("declaredUnit") or target_unit
        previous = detail.get("confirmedDeclaredUnit") or binding.unit
        same = signal is not None and signal.metric == metric and binding.unit == target_unit and previous == declared
        if same:
            candidate.mapping_state = "confirmed"
            candidate.proposed_asset_id = asset.id
            candidate.proposed_signal_id = signal.id
            return {"candidateId": candidate.id, "status": "already", "assetId": asset.id, "signalId": signal.id}
        if not acknowledge_remap:
            return {"candidateId": candidate.id, "status": "rejected", "reason": "remap_required"}
        binding.status = "retired"
        db.flush()
        invalidated = _invalidate(db, connection.site_id, asset.id, "mapping revision changed")
        revision = int(binding.revision or 1) + 1
    else:
        invalidated = 0
        revision = 1
    signal_code = _signal_code(asset.code, metric, revision)
    signal = db.scalar(select(Signal).where(Signal.site_id == connection.site_id, Signal.code == signal_code))
    if signal is None:
        signal = Signal(
            site_id=connection.site_id,
            asset_id=asset.id,
            code=signal_code,
            metric=metric,
            unit=target_unit,
            stale_after_s=max(int(detail.get("cadenceS") or 5) * 3, 15),
        )
        db.add(signal)
        db.flush()
    elif signal.unit != target_unit or signal.asset_id != asset.id:
        return {"candidateId": candidate.id, "status": "rejected", "reason": "signal_conflict"}
    created = SignalBinding(
        site_id=connection.site_id,
        connection_id=connection.id,
        asset_id=asset.id,
        signal_id=signal.id,
        candidate_id=candidate.id,
        external_device_key=candidate.external_device_key,
        tag_key=candidate.tag_key,
        unit=target_unit,
        status="active",
        revision=revision,
    )
    db.add(created)
    candidate.mapping_state = "confirmed"
    candidate.proposed_asset_id = asset.id
    candidate.proposed_signal_id = signal.id
    detail["mappingState"] = "confirmed"
    detail["confirmedDeclaredUnit"] = detail.get("correctedUnit") or detail.get("declaredUnit") or target_unit
    _save_detail(candidate, detail)
    db.flush()
    return {
        "candidateId": candidate.id,
        "status": "confirmed",
        "assetId": asset.id,
        "signalId": signal.id,
        "bindingRevision": revision,
        "invalidatedApprovals": invalidated,
    }


def _manual_candidates(db: Session, run: DiscoveryRun, connection: Connection, body: ConfirmIn) -> list[Candidate]:
    created: list[Candidate] = []
    for device in body.manualDevices:
        for tag in device.tags:
            if tag.canonical not in METRICS:
                continue
            if METRICS[tag.canonical]["unit"] != tag.unit:
                continue
            existing = db.scalar(
                select(Candidate).where(
                    Candidate.discovery_run_id == run.id,
                    Candidate.external_device_key == device.deviceKey.strip(),
                    Candidate.tag_key == tag.tagKey.strip(),
                )
            )
            if existing is None:
                existing = Candidate(
                    site_id=connection.site_id,
                    discovery_run_id=run.id,
                    connection_id=connection.id,
                    external_device_key=device.deviceKey.strip(),
                    tag_key=tag.tagKey.strip(),
                    mapping_state="proposed",
                    revision=1,
                )
                db.add(existing)
                db.flush()
            detail = _detail(existing)
            detail.update(
                {
                    "displayLabel": device.label.strip(),
                    "rawPath": f"manual/{device.deviceKey.strip()}/{tag.tagKey.strip()}",
                    "declaredUnit": tag.unit,
                    "correctedUnit": tag.unit,
                    "dataType": "number",
                    "cadenceS": 5,
                    "band": "exact",
                    "canonical": tag.canonical,
                    "canonicalUnit": tag.unit,
                    "issues": [],
                    "question": None,
                    "reason": "Technician entered this mapping.",
                    "include": True,
                    "dictionaryVersion": DICTIONARY_VERSION,
                    "machineClass": device.machineClass.strip(),
                    "classSource": "technician",
                }
            )
            _save_detail(existing, detail)
            existing.mapping_state = "proposed"
            created.append(existing)
    return created


def _remember_topology(connection: Connection) -> None:
    document = connection.manifest_json or {}
    devices = [device.get("deviceKey") for device in document.get("devices") or [] if not device.get("unclassified")]
    edges = []
    for source, target in zip(devices, devices[1:]):
        edges.append({"fromDeviceKey": source, "toDeviceKey": target, "relation": "feeds", "reviewed": False})
    setup = dict(connection.setup_json or {})
    if "suggestedTopology" not in setup:
        setup["suggestedTopology"] = {
            "reviewed": False,
            "source": "manifest",
            "identity": "simulator" if connection.kind == "simulator" else "declared",
            "edges": edges,
        }
    connection.setup_json = setup


def confirm_discovery(
    db: Session,
    principal: Principal,
    actor: Actor,
    discovery_id: str,
    body: ConfirmIn,
) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.discovery.confirm.denied")
    run, connection = _owned_run(db, actor, discovery_id)
    if body.productionConnectionConfirmed:
        connection.production_confirmed_at = utcnow()
    _remember_topology(connection)
    manual = _manual_candidates(db, run, connection, body)
    manual_ids = {row.id for row in manual}
    rows = list(
        db.scalars(select(Candidate).where(Candidate.site_id == actor.site_id, Candidate.discovery_run_id == run.id))
    )
    selected: list[Candidate] = []
    wanted = set(body.candidateIds)
    for row in rows:
        detail = _detail(row)
        explicit = row.id in wanted or row.id in manual_ids
        exact = body.confirmExact and detail.get("band") == "exact" and detail.get("include") and not detail.get("removed")
        if not explicit and not exact:
            continue
        if row.mapping_state == "rejected":
            continue
        expected = body.expectedRevisions.get(row.id)
        if expected is not None and int(expected) != int(row.revision or 1):
            raise V1Error(409, "stale_revision", "The candidate revision is stale.")
        if explicit and detail.get("band") != "exact":
            selected.append(row)
            continue
        selected.append(row)
    _persist_collisions(selected)
    results = []
    confirmed_assets: set[str] = set()
    for row in selected:
        detail = _detail(row)
        if detail.get("band") != "exact":
            results.append({"candidateId": row.id, "status": "rejected", "reason": detail.get("issues") or ["not_exact"]})
            continue
        outcome = _apply_one(
            db,
            connection,
            row,
            author=actor.user_id,
            acknowledge_remap=body.acknowledgeRemap,
        )
        results.append(outcome)
        if outcome.get("assetId") and outcome["status"] in ("confirmed", "already"):
            confirmed_assets.add(outcome["assetId"])
    profiles = []
    jobs = []
    for asset_id in sorted(confirmed_assets):
        asset = db.get(Asset, asset_id)
        if asset is None:
            continue
        bound = list(
            db.scalars(
                select(SignalBinding).where(
                    SignalBinding.site_id == actor.site_id,
                    SignalBinding.asset_id == asset.id,
                    SignalBinding.status == "active",
                )
            )
        )
        equipment = _device_class(connection, bound[0].external_device_key) if bound else None
        manual_class = None
        for row in manual:
            if row.proposed_asset_id == asset.id:
                manual_class = _detail(row).get("machineClass")
        profile = _upsert_profile(
            db,
            connection,
            asset,
            author=actor.user_id,
            machine_class=manual_class or equipment,
            sensors=[item.tag_key for item in bound],
            manifest_version=connection.manifest_version,
        )
        profiles.append(profile.asset_id)
        job, duplicate = _enqueue_once(
            db,
            connection,
            "asset.analyze",
            f"asset.analyze:{asset.id}:{int(profile.revision or 1)}",
            {
                "assetId": asset.id,
                "profileRevision": int(profile.revision or 1),
                "connectionId": connection.id,
                "externalModel": False,
            },
        )
        jobs.append({"jobId": job.id, "assetId": asset.id, "deduplicated": duplicate, "kind": job.kind})
    if confirmed_assets:
        observe, observe_dup = _enqueue_once(
            db,
            connection,
            "sim.observe",
            f"sim.observe:{connection.id}",
            {"connectionId": connection.id, "discoveryRunId": run.id},
        )
        connection.lifecycle = "observing"
        jobs.append({"jobId": observe.id, "deduplicated": observe_dup, "kind": observe.kind})
    elif body.candidateIds or body.confirmExact or body.manualDevices:
        connection.lifecycle = "needs_mapping"
    unresolved = [
        row.external_device_key
        for row in rows
        if row.mapping_state not in ("confirmed", "rejected")
    ]
    applied = [item for item in results if item["status"] in ("confirmed", "already")]
    rejected = [item for item in results if item["status"] == "rejected"]
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.discovery.confirm",
        resource_id=run.id,
        result="ok" if not rejected else "partial",
        trace_id=actor.trace_id,
    )
    devices = _group(db, connection, rows)
    report = _report(db, connection, run, devices)
    report["analysisQueued"] = len([job for job in jobs if job["kind"] == "asset.analyze"])
    return {
        "discoveryRunId": run.id,
        "partial": bool(rejected) and bool(applied),
        "results": results,
        "profiles": profiles,
        "jobs": jobs,
        "unresolvedDevices": sorted(set(unresolved)),
        "productionConnectionConfirmed": connection.production_confirmed_at is not None,
        "report": report,
        "suggestedTopologyReviewed": False,
        "provenance": provenance("v1.discovery_runs"),
    }


def _report(db: Session, connection: Connection, run: DiscoveryRun, devices: list[dict]) -> dict:
    bindings = list(
        db.scalars(
            select(SignalBinding).where(
                SignalBinding.site_id == connection.site_id,
                SignalBinding.connection_id == connection.id,
                SignalBinding.status == "active",
            )
        )
    )
    streaming = 0
    awaiting = 0
    for binding in bindings:
        sample = db.scalar(
            select(Sample.id).where(Sample.site_id == connection.site_id, Sample.signal_id == binding.signal_id).limit(1)
        )
        if sample is None:
            awaiting += 1
        else:
            streaming += 1
    needs = 0
    for device in devices:
        for item in device["candidates"]:
            if item["mappingState"] not in ("confirmed", "rejected"):
                needs += 1
    queued = db.scalar(
        select(OpsJob).where(
            OpsJob.site_id == connection.site_id,
            OpsJob.kind == "asset.analyze",
            OpsJob.status.in_(("queued", "leased")),
        )
    )
    queued_count = len(
        [
            job
            for job in db.scalars(
                select(OpsJob).where(
                    OpsJob.site_id == connection.site_id,
                    OpsJob.line_id == connection.line_id,
                    OpsJob.kind == "asset.analyze",
                    OpsJob.status.in_(("queued", "leased")),
                )
            )
            if (job.payload or {}).get("connectionId") == connection.id
        ]
    )
    del queued
    return {
        "streaming": streaming,
        "awaitingData": awaiting,
        "needsMapping": needs,
        "analysisQueued": queued_count,
        "profiles": len({binding.asset_id for binding in bindings}),
        "productionConnectionConfirmed": connection.production_confirmed_at is not None,
        "plantPath": f"/ops/plant?discovery={run.id}&bucket=streaming",
        "identity": "simulator" if connection.kind == "simulator" else "external_gateway",
        "demo": connection.kind == "simulator",
    }


def get_profile(db: Session, actor: Actor, asset_id: str) -> dict:
    asset = db.get(Asset, asset_id)
    if asset is None or asset.site_id != actor.site_id or (actor.line_id and asset.line_id != actor.line_id):
        unavailable(db, actor)
    profile = db.scalar(select(AssetProfile).where(AssetProfile.site_id == actor.site_id, AssetProfile.asset_id == asset.id))
    if profile is None:
        raise V1Error(404, "validation", "Profile was not found.")
    return _profile_body(profile)


def patch_profile(db: Session, principal: Principal, actor: Actor, asset_id: str, body: ProfilePatch) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.profile.denied")
    asset = db.get(Asset, asset_id)
    if asset is None or asset.site_id != actor.site_id or (actor.line_id and asset.line_id != actor.line_id):
        unavailable(db, actor)
    profile = db.scalar(select(AssetProfile).where(AssetProfile.site_id == actor.site_id, AssetProfile.asset_id == asset.id))
    if profile is None:
        raise V1Error(404, "validation", "Profile was not found.")
    if int(profile.revision or 1) != body.expectedRevision:
        raise V1Error(409, "stale_revision", "The profile revision is stale.")
    current = dict(profile.body_json or {})
    if body.purpose is not None:
        current["purpose"] = _field(body.purpose.strip(), "asserted", actor.user_id, "technician")
    if body.technicianNotes is not None:
        current["technicianNotes"] = _field(body.technicianNotes.strip(), "asserted", actor.user_id, "technician")
    if body.excerpt is not None:
        excerpts = list(current.get("excerpts") or [])
        excerpts.append(
            {
                "title": body.excerpt.title.strip(),
                "page": body.excerpt.page.strip(),
                "text": body.excerpt.text.strip(),
                "untrusted": True,
                "author": actor.user_id,
                "externalModel": False,
            }
        )
        current["excerpts"] = excerpts
        current["sourceReferences"] = _field(list((current.get("sourceReferences") or {}).get("value") or []) + [{"title": body.excerpt.title, "page": body.excerpt.page, "untrusted": True}], "untrusted", actor.user_id, "manual_excerpt")
    profile.revision = int(profile.revision or 1) + 1
    profile.body_json = current
    profile.updated_at = utcnow()
    connection = db.scalar(
        select(Connection).where(Connection.site_id == actor.site_id, Connection.line_id == asset.line_id, Connection.status == "active")
    )
    if connection is not None:
        _enqueue_once(
            db,
            connection,
            "asset.analyze",
            f"asset.analyze:{asset.id}:{int(profile.revision or 1)}",
            {"assetId": asset.id, "profileRevision": int(profile.revision or 1), "connectionId": connection.id, "externalModel": False},
        )
        _invalidate(db, actor.site_id, asset.id, "profile revision changed")
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.profile.patch",
        resource_id=profile.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return _profile_body(profile)


def analyze_fleet(db: Session, principal: Principal, actor: Actor, body: AnalyzeIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.analyze.denied")
    reject_foreign_site(db, actor, None)
    if body.lineId and actor.line_id and body.lineId not in (actor.line_id,):
        line = db.scalar(select(Line).where(Line.site_id == actor.site_id, Line.id == body.lineId))
        if line is None or (actor.line_id and line.id != actor.line_id):
            unavailable(db, actor)
    stmt = select(AssetProfile).where(AssetProfile.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(AssetProfile.line_id == actor.line_id)
    elif body.lineId:
        stmt = stmt.where(AssetProfile.line_id == body.lineId)
    profiles = list(db.scalars(stmt))
    jobs = []
    for profile in profiles:
        connection = db.scalar(
            select(Connection).where(
                Connection.site_id == actor.site_id,
                Connection.line_id == profile.line_id,
                Connection.status != "disabled",
            )
        )
        if connection is None:
            continue
        job, duplicate = _enqueue_once(
            db,
            connection,
            "asset.analyze",
            f"asset.analyze:{profile.asset_id}:{int(profile.revision or 1)}",
            {
                "assetId": profile.asset_id,
                "profileRevision": int(profile.revision or 1),
                "connectionId": connection.id,
                "externalModel": False,
            },
        )
        jobs.append({"jobId": job.id, "assetId": profile.asset_id, "deduplicated": duplicate})
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.analyze.fleet",
        resource_id=actor.line_id or actor.site_id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return {
        "queued": len([job for job in jobs if not job["deduplicated"]]),
        "jobs": jobs,
        "externalModel": False,
        "provenance": provenance("v1.ops_jobs"),
    }


def handle_analyze(db: Session, job: OpsJob) -> None:
    from app.v1.ops.analysis import accept_analyze_job

    accept_analyze_job(db, job)


def handle_observe(db: Session, job: OpsJob) -> None:
    """Write one sample per confirmed binding. Does not evaluate rules."""
    from app.v1.ops.schema import TelemetryBatchIn, TelemetryEventIn
    from app.v1.ops.ingest import accept_simulator_batch
    from app.v1.ops.simulator import observe

    payload = dict(job.payload or {})
    if payload.get("completed") is True:
        return
    connection = db.scalar(select(Connection).where(Connection.site_id == job.site_id, Connection.id == payload.get("connectionId")))
    if connection is None or connection.kind != "simulator":
        payload["completed"] = True
        payload["written"] = 0
        payload["reason"] = "not_simulator"
        job.payload = payload
        return
    bindings = list(
        db.scalars(
            select(SignalBinding).where(
                SignalBinding.site_id == connection.site_id,
                SignalBinding.connection_id == connection.id,
                SignalBinding.status == "active",
            )
        )
    )
    events = []
    moment = utcnow()
    for binding in bindings:
        signal = db.get(Signal, binding.signal_id)
        if signal is None:
            continue
        reading = observe(connection.id, binding.external_device_key, binding.tag_key, 0, "normal", binding.unit)
        if reading is None or reading.get("unit") is None:
            continue
        events.append(
            TelemetryEventIn(
                eventId=f"obs:{binding.id}:0",
                deviceKey=binding.external_device_key,
                tag=binding.tag_key,
                value=reading["value"],
                unit=reading["unit"],
                quality=reading["quality"] if reading["quality"] in ("good", "bad", "uncertain") else "uncertain",
                observedAt=iso_z(moment),
                mode=reading["mode"] if reading["mode"] in ("production", "idle", "maintenance", "unknown") else "production",
            )
        )
    written = 0
    if events:
        # Keep batches inside the intake limit.
        for offset in range(0, len(events), 50):
            chunk = events[offset : offset + 50]
            result = accept_simulator_batch(
                db,
                connection.id,
                TelemetryBatchIn(connectionId=connection.id, events=chunk),
                now=moment,
            )
            written += sum(1 for item in result["results"] if item["status"] in ("accepted", "duplicate"))
    payload["completed"] = True
    payload["written"] = written
    payload["rulesActivated"] = False
    job.payload = payload
    if written and connection is not None:
        from app.v1.ops.analysis import release_waiting_baselines

        release_waiting_baselines(db, connection)


def register_handlers() -> None:
    from worker.ops_jobs import register
    from app.v1.ops.analysis import handle_asset_plan, handle_fleet

    register("asset.analyze", handle_analyze)
    register("sim.observe", handle_observe)
    register("fleet.analyze", handle_fleet)
    register("asset.plan", handle_asset_plan)
