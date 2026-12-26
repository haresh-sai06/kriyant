"""Concurrent evidence collection for one incident (F13 / K10).

Approved lessons, repair history and spare-part inventory are fetched together.
A source that times out or raises is labelled ``unavailable``. That result is
never stored as zero stock, and the other sources are kept. Alert delivery
does not wait on a failed lookup.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.store import Asset, Lesson, Signal

DEFAULT_TIMEOUT_S = 5.0

InventoryFetcher = Callable[[str, str, str], Awaitable[Any]]


def _unavailable(source: str, reason: str) -> dict[str, str]:
    return {
        "source": source,
        "status": "unavailable",
        "label": (
            f"{source} lookup {reason}. "
            "The source is unavailable and must not be read as zero stock."
        ),
    }


async def _bounded(source: str, awaitable: Awaitable[Any], timeout_s: float) -> dict[str, Any]:
    try:
        data = await asyncio.wait_for(awaitable, timeout_s)
    except asyncio.TimeoutError:
        return _unavailable(source, f"timed out after {timeout_s}s")
    except Exception as exc:
        return _unavailable(source, f"failed ({type(exc).__name__}: {exc})")
    if isinstance(data, dict) and data.get("status") == "unavailable":
        cleaned = {key: value for key, value in data.items() if key not in {"quantity", "stock", "onHand"}}
        cleaned.setdefault("source", source)
        cleaned.setdefault("label", _unavailable(source, "was reported unavailable")["label"])
        return cleaned
    return {"source": source, "status": "ok", "records": data}


def _approved_lessons(db: Session, site_id: str, asset_id: str) -> list[Lesson]:
    """Approved lessons only. Retired and withdrawn rows stay out of search."""
    rows = db.scalars(
        select(Lesson).where(
            Lesson.site_id == site_id,
            Lesson.asset_id == asset_id,
            Lesson.status == "approved",
            Lesson.retired_at.is_(None),
        )
    ).all()
    return [
        lesson
        for lesson in rows
        if lesson.status == "approved" and "withdrawn" not in (lesson.body or "").lower()
    ]


async def fetch_approved_lessons(db: Session, site_id: str, asset_id: str, signal_id: str) -> list[dict]:
    del signal_id
    return [
        {
            "id": lesson.id,
            "status": lesson.status,
            "revision": lesson.revision,
            "body": lesson.body,
        }
        for lesson in _approved_lessons(db, site_id, asset_id)
    ]


async def fetch_repair_history(db: Session, site_id: str, asset_id: str, signal_id: str) -> list[dict]:
    del signal_id
    records: list[dict] = []
    for lesson in _approved_lessons(db, site_id, asset_id):
        for ref in lesson.repair_refs or []:
            if isinstance(ref, dict):
                records.append(dict(ref))
            else:
                records.append({"repairId": str(ref)})
    return records


async def default_inventory_fetcher(site_id: str, asset_id: str, signal_id: str) -> dict:
    """Stand-in spare-part lookup used when no site adapter is injected."""
    del site_id, signal_id
    return {
        "assetId": asset_id,
        "parts": [
            {"sku": "BRG-LOCKNUT", "label": "Drive-end bearing locknut", "available": True},
        ],
    }


def summaries_for(asset_code: str, inventory_status: str, metric: str = "vibration") -> dict[str, str]:
    tamil_metric = {"vibration": "அதிர்வு", "vibration_mm_s": "அதிர்வு", "temperature_c": "வெப்பநிலை",
                    "pressure_bar": "அழுத்தம்", "current_a": "மின்னோட்டம்", "flow_l_min": "ஓட்டம்",
                    "speed_rpm": "வேகம்"}.get(metric, metric)
    if inventory_status == "ok":
        inventory_en = "Spare-part inventory was checked."
        inventory_ta = "உதிரி பாக இருப்பு சரிபார்க்கப்பட்டது."
    else:
        inventory_en = "Spare-part inventory is unavailable."
        inventory_ta = "உதிரி பாக இருப்பு கிடைக்கவில்லை."
    return {
        "en": (
            f"Asset {asset_code} stayed above its approved {metric} limit. "
            f"{inventory_en} Approved lessons and repair references are attached."
        ),
        "ta": (
            f"சொத்து {asset_code} அங்கீகரிக்கப்பட்ட {tamil_metric} வரம்பைத் தொடர்ந்து மீறியது. "
            f"{inventory_ta} அங்கீகரிக்கப்பட்ட பாடங்களும் பழுதுபார்ப்பு குறிப்புகளும் இணைக்கப்பட்டுள்ளன."
        ),
    }


async def collect_evidence(
    db: Session,
    *,
    site_id: str,
    asset_id: str,
    signal_id: str,
    timeout_s: float = DEFAULT_TIMEOUT_S,
    inventory_fetcher: InventoryFetcher | None = None,
) -> dict[str, Any]:
    """Fetch the three sources together. One failure cannot drop the others."""
    fetcher = inventory_fetcher or default_inventory_fetcher
    lessons, repairs, inventory = await asyncio.gather(
        _bounded("lessons", fetch_approved_lessons(db, site_id, asset_id, signal_id), timeout_s),
        _bounded("repairs", fetch_repair_history(db, site_id, asset_id, signal_id), timeout_s),
        _bounded("inventory", fetcher(site_id, asset_id, signal_id), timeout_s),
    )
    asset = db.get(Asset, asset_id)
    signal = db.get(Signal, signal_id)
    asset_code = asset.code if asset is not None else asset_id
    return {
        "siteId": site_id,
        "assetId": asset_id,
        "signalId": signal_id,
        "sources": {"lessons": lessons, "repairs": repairs, "inventory": inventory},
        "summaries": summaries_for(asset_code, inventory.get("status", "unavailable"), signal.metric if signal else "signal"),
    }


def collect_evidence_sync(db: Session, **kwargs: Any) -> dict[str, Any]:
    return asyncio.run(collect_evidence(db, **kwargs))
