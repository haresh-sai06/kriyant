"""Reviewed equipment topology.

Edges and placements are structural. Suggested discovery manifests are not
copied here, and sample values are not used to invent edges.
"""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.errors import V1Error
from app.v1.ops.models import AssetProfile, SignalBinding, TopologyEdge, TopologyHead, TopologyPlacement
from app.v1.ops.schema import TopologyPatch
from app.v1.ops.service import (
    CURATE_ROLES,
    _asset,
    _scoped_line,
    provenance,
    reject_foreign_site,
    require_capability,
)
from app.v1.store import Actor, Asset, Line, record_audit, utcnow

COORD_LIMIT = Decimal("100000")


def note_structural_change(db: Session, site_id: str, line_id: str) -> int:
    head = db.scalar(
        select(TopologyHead).where(TopologyHead.site_id == site_id, TopologyHead.line_id == line_id)
    )
    if head is None:
        head = TopologyHead(site_id=site_id, line_id=line_id, revision=1, updated_at=utcnow())
        db.add(head)
    else:
        head.revision = int(head.revision) + 1
        head.updated_at = utcnow()
    db.flush()
    return int(head.revision)


def _head_revision(db: Session, site_id: str, line_id: str) -> int:
    current = db.scalar(
        select(TopologyHead.revision).where(TopologyHead.site_id == site_id, TopologyHead.line_id == line_id)
    )
    return int(current or 0)


def _class_name(body: dict | None) -> str | None:
    if not isinstance(body, dict):
        return None
    raw = body.get("machineClass")
    if isinstance(raw, dict):
        value = raw.get("value")
    else:
        value = raw
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _line_for_read(db: Session, actor: Actor, line_id: str | None) -> Line | None:
    lines = list(db.scalars(select(Line).where(Line.site_id == actor.site_id).order_by(Line.code.asc())))
    if actor.line_id is not None:
        lines = [line for line in lines if line.id == actor.line_id]
    if line_id:
        return _scoped_line(db, actor, line_id)
    if len(lines) == 1:
        return lines[0]
    return None


def get_topology(db: Session, principal: Principal, actor: Actor, line_id: str | None) -> dict:
    reject_foreign_site(db, actor, None)
    visible = list(db.scalars(select(Line).where(Line.site_id == actor.site_id).order_by(Line.code.asc())))
    if actor.line_id is not None:
        visible = [line for line in visible if line.id == actor.line_id]
    line = _line_for_read(db, actor, line_id)
    catalog = [{"lineId": item.id, "code": item.code, "name": item.name} for item in visible]
    if line is None:
        return {
            "lineId": None,
            "needsLine": True,
            "lines": catalog,
            "structuralRevision": None,
            "reviewed": False,
            "suggested": False,
            "nodes": [],
            "edges": [],
            "placements": [],
            "unlinkedAssetIds": [],
            "provenance": provenance("v1.topology_edges"),
        }
    assets = list(
        db.scalars(
            select(Asset)
            .where(Asset.site_id == actor.site_id, Asset.line_id == line.id)
            .order_by(Asset.code.asc())
        )
    )
    asset_ids = [asset.id for asset in assets]
    profiles: dict[str, AssetProfile] = {}
    bindings: dict[str, int] = {}
    if asset_ids:
        for profile in db.scalars(
            select(AssetProfile).where(AssetProfile.site_id == actor.site_id, AssetProfile.asset_id.in_(asset_ids))
        ):
            profiles[profile.asset_id] = profile
        counted = db.execute(
            select(SignalBinding.asset_id, func.count())
            .where(
                SignalBinding.site_id == actor.site_id,
                SignalBinding.asset_id.in_(asset_ids),
                SignalBinding.status == "active",
            )
            .group_by(SignalBinding.asset_id)
        ).all()
        bindings = {asset_id: int(count) for asset_id, count in counted}
    edge_rows = list(
        db.scalars(
            select(TopologyEdge)
            .where(TopologyEdge.site_id == actor.site_id, TopologyEdge.line_id == line.id)
            .order_by(TopologyEdge.revision.desc(), TopologyEdge.id.asc())
        )
    )
    latest: dict[tuple[str, str, str], TopologyEdge] = {}
    for edge in edge_rows:
        key = (edge.from_asset_id, edge.to_asset_id, edge.relation)
        if key not in latest:
            latest[key] = edge
    linked: set[str] = set()
    edges = []
    for edge in latest.values():
        linked.add(edge.from_asset_id)
        linked.add(edge.to_asset_id)
        edges.append(
            {
                "edgeId": edge.id,
                "fromAssetId": edge.from_asset_id,
                "toAssetId": edge.to_asset_id,
                "relation": edge.relation,
                "revision": int(edge.revision),
            }
        )
    edges.sort(key=lambda item: (item["fromAssetId"], item["toAssetId"], item["relation"]))
    revision = _head_revision(db, actor.site_id, line.id)
    placements = []
    if revision:
        for row in db.scalars(
            select(TopologyPlacement).where(
                TopologyPlacement.site_id == actor.site_id,
                TopologyPlacement.line_id == line.id,
                TopologyPlacement.revision == revision,
            )
        ):
            placements.append(
                {"assetId": row.asset_id, "x": float(row.x), "y": float(row.y)}
            )
    nodes = []
    for asset in assets:
        profile = profiles.get(asset.id)
        nodes.append(
            {
                "assetId": asset.id,
                "code": asset.code,
                "lineId": asset.line_id,
                "machineClass": _class_name(profile.body_json) if profile is not None else None,
                "profileRevision": int(profile.revision) if profile is not None else None,
                "activeBindings": bindings.get(asset.id, 0),
                "linked": asset.id in linked,
            }
        )
    return {
        "lineId": line.id,
        "lineCode": line.code,
        "needsLine": False,
        "lines": catalog,
        "structuralRevision": revision,
        "reviewed": revision > 0,
        "suggested": False,
        "nodes": nodes,
        "edges": edges,
        "placements": placements,
        "unlinkedAssetIds": [asset.id for asset in assets if asset.id not in linked],
        "timeAboveLimit": None,
        "forecastReady": False,
        "provenance": provenance("v1.topology_edges"),
    }


def _coord(value: float) -> Decimal:
    if value != value or value in (float("inf"), float("-inf")):
        raise V1Error(422, "validation", "Invalid fields.")
    number = Decimal(str(value)).quantize(Decimal("0.01"))
    if abs(number) > COORD_LIMIT:
        raise V1Error(422, "validation", "Invalid fields.")
    return number


def patch_topology(db: Session, principal: Principal, actor: Actor, body: TopologyPatch) -> dict:
    reject_foreign_site(db, actor, body.siteId)
    require_capability(db, principal, actor, CURATE_ROLES, "ops.topology.denied")
    line = _scoped_line(db, actor, body.lineId)
    current = _head_revision(db, actor.site_id, line.id)
    if body.expectedRevision != current:
        raise V1Error(409, "stale_revision", "The topology revision is stale.")
    seen: set[str] = set()
    prepared: list[tuple[str, Decimal, Decimal]] = []
    for item in body.placements:
        asset = _asset(db, actor, item.assetId, line)
        if asset.id in seen:
            raise V1Error(422, "validation", "Invalid fields.")
        seen.add(asset.id)
        prepared.append((asset.id, _coord(item.x), _coord(item.y)))
    revision = note_structural_change(db, actor.site_id, line.id)
    for asset_id, x_value, y_value in prepared:
        db.add(
            TopologyPlacement(
                site_id=actor.site_id,
                line_id=line.id,
                revision=revision,
                asset_id=asset_id,
                x=x_value,
                y=y_value,
            )
        )
    db.flush()
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.topology.place",
        resource_id=line.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return {
        "lineId": line.id,
        "structuralRevision": revision,
        "placements": [{"assetId": asset_id, "x": float(x_value), "y": float(y_value)} for asset_id, x_value, y_value in prepared],
        "provenance": provenance("v1.topology_placements"),
    }
