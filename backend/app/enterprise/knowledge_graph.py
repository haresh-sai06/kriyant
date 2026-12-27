"""Factory Knowledge Graph CRUD + BFS/DFS Blast-Radius & What-If Impact Engine."""

from __future__ import annotations

from collections import deque
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.enterprise.models import (
    ExperienceDocument,
    KGEdge,
    KGNode,
    ProductionOrder,
    ShiftSchedule,
    SparePart,
    new_id,
)

DOWNSTREAM_RELATIONS = frozenset({"feeds", "supplies", "depends_on", "drives", "outputs_to"})


def serialize_node(node: KGNode) -> dict[str, Any]:
    return {
        "id": node.id,
        "org_id": node.org_id,
        "node_type": node.node_type,
        "label": node.label,
        "parent_id": node.parent_id,
        "site_id": node.site_id,
        "line_id": node.line_id,
        "archetype": node.archetype,
        "status": node.status,
        "health_score": round(float(node.health_score), 1) if node.health_score is not None else None,
        "rul_hours": round(float(node.rul_hours), 1) if node.rul_hours is not None else None,
        "position": {"x": node.pos_x, "y": node.pos_y, "z": node.pos_z},
        "geometry_spec": node.geometry_spec,
        "properties": node.properties_json or {},
    }


def serialize_edge(edge: KGEdge) -> dict[str, Any]:
    return {
        "id": edge.id,
        "org_id": edge.org_id,
        "source": edge.source_id,
        "target": edge.target_id,
        "relation": edge.relation,
        "weight": edge.weight,
        "properties": edge.properties_json or {},
    }


def get_graph(db: Session, org_id: str, node_type: str | None = None) -> dict[str, Any]:
    node_q = select(KGNode).where(KGNode.org_id == org_id)
    if node_type:
        node_q = node_q.where(KGNode.node_type == node_type)
    nodes = list(db.scalars(node_q).all())
    node_ids = {n.id for n in nodes}
    edges = list(db.scalars(select(KGEdge).where(KGEdge.org_id == org_id)).all())
    if node_type:
        edges = [e for e in edges if e.source_id in node_ids or e.target_id in node_ids]
    return {
        "org_id": org_id,
        "nodes": [serialize_node(n) for n in nodes],
        "edges": [serialize_edge(e) for e in edges],
        "stats": {
            "node_count": len(nodes),
            "edge_count": len(edges),
            "asset_count": sum(1 for n in nodes if n.node_type == "asset"),
        },
    }


def create_edge(
    db: Session,
    org_id: str,
    source_id: str,
    target_id: str,
    relation: str,
    weight: float = 1.0,
    properties: dict[str, Any] | None = None,
) -> KGEdge:
    existing = db.scalar(
        select(KGEdge).where(
            KGEdge.org_id == org_id,
            KGEdge.source_id == source_id,
            KGEdge.target_id == target_id,
            KGEdge.relation == relation,
        )
    )
    if existing is not None:
        existing.weight = weight
        if properties:
            existing.properties_json = {**(existing.properties_json or {}), **properties}
        db.commit()
        db.refresh(existing)
        return existing

    edge = KGEdge(
        id=new_id("edge"),
        org_id=org_id,
        source_id=source_id,
        target_id=target_id,
        relation=relation,
        weight=weight,
        properties_json=properties or {},
    )
    db.add(edge)
    db.commit()
    db.refresh(edge)
    return edge


def update_layout(
    db: Session,
    org_id: str,
    positions: list[dict[str, Any]],
) -> int:
    updated = 0
    for item in positions:
        node = db.scalar(select(KGNode).where(KGNode.org_id == org_id, KGNode.id == item["id"]))
        if node is None:
            continue
        if "x" in item:
            node.pos_x = float(item["x"])
        if "y" in item:
            node.pos_y = float(item["y"])
        if "z" in item:
            node.pos_z = float(item["z"])
        updated += 1
    db.commit()
    return updated


def compute_blast_radius(db: Session, org_id: str, asset_id: str) -> dict[str, Any]:
    """Run BFS/DFS traversal on the Knowledge Graph to estimate What-If failure impact."""
    all_nodes = {
        n.id: n for n in db.scalars(select(KGNode).where(KGNode.org_id == org_id)).all()
    }
    all_edges = list(db.scalars(select(KGEdge).where(KGEdge.org_id == org_id)).all())

    if asset_id not in all_nodes:
        return {
            "found": False,
            "asset_id": asset_id,
            "downstream_assets": [],
            "upstream_assets": [],
            "impacted_lines": [],
            "impacted_orders": [],
            "downtime_cost_per_hour_inr": 0.0,
            "qualified_technicians": [],
            "spare_parts": [],
            "repair_lessons": [],
            "highlighted_node_ids": [],
            "highlighted_edge_ids": [],
            "risk_score": 0,
            "severity": "low",
        }

    adj_out: dict[str, list[KGEdge]] = {}
    adj_in: dict[str, list[KGEdge]] = {}
    for edge in all_edges:
        adj_out.setdefault(edge.source_id, []).append(edge)
        adj_in.setdefault(edge.target_id, []).append(edge)

    # BFS downstream traversal along production/process dependency edges
    visited_down: set[str] = {asset_id}
    down_edges: list[str] = []
    down_depth: dict[str, int] = {asset_id: 0}
    queue: deque[tuple[str, int]] = deque([(asset_id, 0)])
    while queue:
        curr, depth = queue.popleft()
        for edge in adj_out.get(curr, []):
            if edge.relation not in DOWNSTREAM_RELATIONS:
                continue
            target = all_nodes.get(edge.target_id)
            if target is None or target.node_type not in {"asset", "line", "workstation"}:
                continue
            down_edges.append(edge.id)
            if target.id not in visited_down:
                visited_down.add(target.id)
                down_depth[target.id] = depth + 1
                queue.append((target.id, depth + 1))

    # DFS upstream discovery (immediate & transitive feeders)
    visited_up: set[str] = set()
    up_edges: list[str] = []
    stack = [asset_id]
    seen_up = {asset_id}
    while stack:
        curr = stack.pop()
        for edge in adj_in.get(curr, []):
            if edge.relation not in DOWNSTREAM_RELATIONS:
                continue
            src = all_nodes.get(edge.source_id)
            if src is None or src.node_type not in {"asset", "line", "workstation"}:
                continue
            up_edges.append(edge.id)
            if src.id not in seen_up:
                seen_up.add(src.id)
                visited_up.add(src.id)
                stack.append(src.id)

    origin = all_nodes[asset_id]
    downstream_assets = [
        {
            **serialize_node(all_nodes[nid]),
            "hop_distance": down_depth[nid],
            "impact_type": "direct_downstream" if down_depth[nid] == 1 else "cascade_downstream",
        }
        for nid in visited_down
        if nid != asset_id and all_nodes[nid].node_type == "asset"
    ]
    downstream_assets.sort(key=lambda item: (item["hop_distance"], item["id"]))

    upstream_assets = [
        serialize_node(all_nodes[nid])
        for nid in visited_up
        if all_nodes[nid].node_type == "asset"
    ]

    impacted_asset_ids = {asset_id} | {a["id"] for a in downstream_assets}
    impacted_lines = sorted(
        {
            line
            for nid in impacted_asset_ids
            if (line := all_nodes[nid].line_id)
        }
    )

    # Impacted Production Orders & Downtime Cost/Hr
    orders = list(db.scalars(select(ProductionOrder).where(ProductionOrder.org_id == org_id)).all())
    impacted_orders = []
    downtime_cost_hr = 0.0
    for order in orders:
        if order.status in {"completed", "cancelled"}:
            continue
        order_assets = set(order.asset_ids_json or [])
        if order_assets.intersection(impacted_asset_ids) or order.line_id in impacted_lines:
            impacted_orders.append(
                {
                    "id": order.id,
                    "order_no": order.order_no,
                    "line_id": order.line_id,
                    "product_name": order.product_name,
                    "remaining_qty": max(0, order.target_qty - order.completed_qty),
                    "downtime_cost_per_hour": order.downtime_cost_per_hour,
                    "priority": order.priority,
                    "status": order.status,
                }
            )
            downtime_cost_hr += float(order.downtime_cost_per_hour)

    # Qualified on-shift technicians
    shifts = list(db.scalars(select(ShiftSchedule).where(ShiftSchedule.org_id == org_id)).all())
    active_shifts = [s for s in shifts if s.is_current] or shifts
    qualified_techs: list[dict[str, Any]] = []
    seen_techs: set[str] = set()
    archetype = (origin.archetype or "").lower()
    for shift in active_shifts:
        if shift.line_id in impacted_lines or shift.site_id == origin.site_id:
            for tech in shift.on_shift_technicians_json or []:
                t_name = tech.get("name", "Unknown")
                if t_name in seen_techs:
                    continue
                skills = [str(s).lower() for s in tech.get("skills", [])]
                if not skills or not archetype or archetype in skills or "maintenance" in skills or "mechanical" in skills or "instrumentation" in skills:
                    seen_techs.add(t_name)
                    qualified_techs.append(
                        {
                            "name": t_name,
                            "role": tech.get("role", "technician"),
                            "shift": shift.shift_name,
                            "skills": tech.get("skills", []),
                            "available": tech.get("available", True),
                        }
                    )

    # Required spare parts + SAP stock readiness
    linked_part_ids = {
        edge.target_id
        for edge in adj_out.get(asset_id, [])
        if edge.relation == "requires_part"
    }
    linked_edge_ids = [
        edge.id
        for edge in adj_out.get(asset_id, [])
        if edge.relation in {"requires_part", "documented_by"}
    ]
    all_parts = list(db.scalars(select(SparePart).where(SparePart.org_id == org_id)).all())
    spare_parts = []
    for part in all_parts:
        compatible = set(part.compatible_assets_json or [])
        if part.id in linked_part_ids or compatible.intersection(impacted_asset_ids):
            if part.quantity_on_hand <= 0:
                readiness = "out_of_stock"
            elif part.quantity_on_hand <= part.reorder_point:
                readiness = "low_stock"
            else:
                readiness = "in_stock"
            spare_parts.append(
                {
                    "id": part.id,
                    "sku": part.sku,
                    "name": part.name,
                    "quantity_on_hand": part.quantity_on_hand,
                    "reorder_point": part.reorder_point,
                    "lead_time_days": part.lead_time_days,
                    "sap_material_no": part.sap_material_no,
                    "readiness": readiness,
                }
            )

    # Matched Experience Twin repair lessons
    linked_doc_ids = {
        edge.target_id
        for edge in adj_out.get(asset_id, [])
        if edge.relation == "documented_by"
    }
    docs = list(db.scalars(select(ExperienceDocument).where(ExperienceDocument.org_id == org_id)).all())
    lessons = []
    for doc in docs:
        if doc.status == "retired":
            continue
        doc_tags = {t.lower() for t in (doc.tags_json or [])}
        if doc.id in linked_doc_ids or doc.asset_id in impacted_asset_ids or (archetype and archetype in doc_tags):
            lessons.append(
                {
                    "id": doc.id,
                    "title": doc.title,
                    "summary": doc.summary or doc.content[:180],
                    "language_code": doc.language_code,
                    "doc_type": doc.doc_type,
                    "status": doc.status,
                    "reviewed_by": doc.reviewed_by,
                }
            )

    # Risk score (0-100)
    stock_penalty = sum(12 for p in spare_parts if p["readiness"] == "out_of_stock") + sum(
        6 for p in spare_parts if p["readiness"] == "low_stock"
    )
    risk_score = min(
        100,
        20
        + len(downstream_assets) * 18
        + len(impacted_orders) * 12
        + stock_penalty
        + (15 if (origin.rul_hours is not None and origin.rul_hours < 48) else 0),
    )
    if risk_score >= 75:
        severity = "critical"
    elif risk_score >= 55:
        severity = "high"
    elif risk_score >= 30:
        severity = "medium"
    else:
        severity = "low"

    return {
        "found": True,
        "asset_id": asset_id,
        "asset_label": origin.label,
        "asset_status": origin.status,
        "archetype": origin.archetype,
        "downstream_assets": downstream_assets,
        "upstream_assets": upstream_assets,
        "impacted_lines": impacted_lines,
        "impacted_orders": impacted_orders,
        "downtime_cost_per_hour_inr": round(downtime_cost_hr, 2),
        "qualified_technicians": qualified_techs,
        "spare_parts": spare_parts,
        "repair_lessons": lessons,
        "highlighted_node_ids": sorted(visited_down | visited_up | {asset_id}),
        "highlighted_edge_ids": sorted(set(down_edges + up_edges + linked_edge_ids)),
        "risk_score": risk_score,
        "severity": severity,
    }
