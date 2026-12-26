"""Phase 03 normalized envelope. Missing quality or scale is left unset."""

from __future__ import annotations

QUALITIES = frozenset({"good", "bad", "uncertain"})


def envelope(
    *,
    event_id: str,
    device_key: str,
    tag: str,
    value,
    unit: str | None,
    quality: str | None,
    observed_at: str | None,
    mode: str,
    adapter: str,
    source_ref: str,
    source_timestamp: bool,
    scale_applied: bool,
) -> dict:
    body = {
        "eventId": event_id,
        "deviceKey": device_key,
        "tag": tag,
        "value": value,
        "unit": unit,
        "quality": quality if quality in QUALITIES else None,
        "observedAt": observed_at,
        "mode": mode or "unknown",
        "source": {
            "adapter": adapter,
            "sourceRef": source_ref,
            "sourceTimestamp": bool(source_timestamp),
            "scaleApplied": bool(scale_applied),
            "fixture": True,
        },
    }
    if quality not in QUALITIES:
        body["qualityRejected"] = quality
    return body


def apply_scale(value, scale):
    """Return (scaled, applied). A missing scale is not treated as 1."""
    if scale is None:
        return value, False
    number = float(value)
    factor = float(scale)
    if number != number or factor != factor or number in (float("inf"), float("-inf")) or factor in (float("inf"), float("-inf")):
        raise ValueError("non-finite scale")
    return number * factor, True
