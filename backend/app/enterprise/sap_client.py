"""Contract-compatible SAP S/4HANA OData adapter with idempotent outbox delivery."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.enterprise.models import SAPNotification, SparePart, new_id


def sap_base_url() -> str:
    return (
        os.environ.get("SAP_ODATA_BASE_URL")
        or os.environ.get("MOCK_ERP_URL")
        or "http://127.0.0.1:8010"
    ).rstrip("/")


def _sap_headers() -> dict[str, str]:
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    api_key = os.environ.get("SAP_API_KEY")
    if api_key:
        headers["APIKey"] = api_key
    return headers


def check_sap_health(timeout: float = 2.0) -> dict[str, Any]:
    url = sap_base_url()
    try:
        with httpx.Client(timeout=timeout) as client:
            resp = client.get(f"{url}/erp/health", headers=_sap_headers())
            return {
                "reachable": resp.status_code == 200,
                "endpoint": url,
                "mode": "live_sap" if os.environ.get("SAP_ODATA_BASE_URL") else "sap_sandbox",
                "status_code": resp.status_code,
            }
    except Exception as exc:
        return {
            "reachable": False,
            "endpoint": url,
            "mode": "live_sap" if os.environ.get("SAP_ODATA_BASE_URL") else "sap_sandbox",
            "error": str(exc),
        }


def fetch_sap_material_stock(db: Session, org_id: str, material_nos: list[str] | None = None) -> dict[str, Any]:
    """Query SAP OData API_MATERIAL_STOCK_SRV and update local SparePart sync timestamps."""
    url = sap_base_url()
    endpoint = f"{url}/sap/opu/odata/sap/API_MATERIAL_STOCK_SRV/A_MaterialStock"
    parts = list(db.scalars(select(SparePart).where(SparePart.org_id == org_id)).all())
    if material_nos:
        target = set(material_nos)
        parts = [p for p in parts if p.sap_material_no in target or p.sku in target]

    synced: list[dict[str, Any]] = []
    source = "local_cache"
    error_msg: str | None = None

    try:
        with httpx.Client(timeout=3.0) as client:
            resp = client.get(endpoint, headers=_sap_headers())
            if resp.status_code == 200:
                source = "sap_odata"
                body = resp.json()
                results = body.get("d", {}).get("results", body.get("value", []))
                stock_map = {
                    str(item.get("Material")): int(float(item.get("MatlWrhsStkQtyInMatlBaseUnit", 0)))
                    for item in results
                    if item.get("Material")
                }
                now = datetime.now(timezone.utc)
                for part in parts:
                    mat = part.sap_material_no or part.sku
                    if mat in stock_map:
                        part.quantity_on_hand = stock_map[mat]
                        part.last_sap_sync_at = now
                db.commit()
    except Exception as exc:
        error_msg = str(exc)

    for part in parts:
        synced.append(
            {
                "id": part.id,
                "sku": part.sku,
                "name": part.name,
                "sap_material_no": part.sap_material_no,
                "quantity_on_hand": part.quantity_on_hand,
                "reorder_point": part.reorder_point,
                "status": (
                    "out_of_stock"
                    if part.quantity_on_hand <= 0
                    else "low_stock"
                    if part.quantity_on_hand <= part.reorder_point
                    else "in_stock"
                ),
                "last_sap_sync_at": part.last_sap_sync_at.isoformat() if part.last_sap_sync_at else None,
            }
        )

    return {
        "source": source,
        "endpoint": endpoint,
        "items": synced,
        "error": error_msg,
    }


def submit_sap_notification(
    db: Session,
    org_id: str,
    asset_id: str,
    title: str,
    description: str = "",
    notification_type: str = "M2",
    priority: str = "2",
    idempotency_key: str | None = None,
    source: str = "manual",
    dispatch_to_sap: bool = True,
) -> dict[str, Any]:
    """Create and optionally dispatch an idempotent SAP Maintenance Notification."""
    idem_key = idempotency_key or new_id("sap-idem")
    existing = db.scalar(
        select(SAPNotification).where(SAPNotification.idempotency_key == idem_key)
    )
    if existing is not None:
        return _serialize_notification(existing, deduplicated=True)

    note = SAPNotification(
        id=new_id("sap"),
        org_id=org_id,
        idempotency_key=idem_key,
        asset_id=asset_id,
        notification_type=notification_type,
        priority=priority,
        title=title,
        description=description,
        source=source,
        status="draft",
        sync_status="pending",
        payload_json={
            "NotificationType": notification_type,
            "NotificationText": title,
            "LongText": description,
            "TechnicalObject": asset_id,
            "MaintPriority": priority,
            "ExternalKey": idem_key,
        },
    )
    db.add(note)
    db.commit()
    db.refresh(note)

    if dispatch_to_sap:
        deliver_outbox_notification(db, note)

    return _serialize_notification(note, deduplicated=False)


def deliver_outbox_notification(db: Session, note: SAPNotification) -> None:
    """Deliver a queued SAPNotification to the configured SAP S/4HANA OData endpoint."""
    endpoint = f"{sap_base_url()}/sap/opu/odata/sap/API_MAINTNOTIFICATION/MaintenanceNotification"
    try:
        with httpx.Client(timeout=3.5) as client:
            resp = client.post(
                endpoint,
                json=note.payload_json or {},
                headers={**_sap_headers(), "Idempotency-Key": note.idempotency_key},
            )
            if resp.status_code in {200, 201}:
                data = resp.json()
                d_obj = data.get("d", data)
                note.external_id = str(d_obj.get("MaintenanceNotification") or d_obj.get("id") or "")
                note.sync_status = "synced"
                note.response_json = data
            else:
                note.sync_status = "pending_retry"
                note.response_json = {"status_code": resp.status_code, "body": resp.text[:400]}
    except Exception as exc:
        note.sync_status = "draft_local"
        note.response_json = {"error": str(exc)}
    db.commit()
    db.refresh(note)


def _serialize_notification(note: SAPNotification, deduplicated: bool = False) -> dict[str, Any]:
    return {
        "id": note.id,
        "org_id": note.org_id,
        "idempotency_key": note.idempotency_key,
        "external_id": note.external_id,
        "asset_id": note.asset_id,
        "notification_type": note.notification_type,
        "priority": note.priority,
        "title": note.title,
        "description": note.description,
        "source": note.source,
        "status": note.status,
        "sync_status": note.sync_status,
        "deduplicated": deduplicated,
        "created_at": note.created_at.isoformat() if note.created_at else None,
    }
