"""Monitor precedence for one asset.

Structural facts (configured, incident, sample class, advisory, transport)
are inputs. This module does not read the database and does not treat a
quiet incident list as proof that a machine is healthy.

Precedence, first match wins:

1. An open incident stays the primary state during bad quality, a stale
   sample, a missing sample, or a transport outage. A stale badge is separate
   and is set only when the sample class is stale.
2. No signals means the feed is unconfigured. The label is Observing.
3. A configured feed with a missing, bad, or stale sample, or with transport
   down, is Unknown. The stale badge is set only for a stale sample. Transport
   is not rewritten as sample age.
4. A fresh sample with transport up and a valid advisory or a pending
   excursion is Warning.
5. Normal requires a configured feed, no open incident, a fresh sample, transport
   up, and no advisory. No open incident is not enough.
"""

from __future__ import annotations

SAMPLE_CLASSES = frozenset({"missing", "bad", "stale", "fresh"})
PRIMARY = frozenset({"incident", "observing", "unknown", "warning", "normal"})

LABELS = {
    "incident": "Incident",
    "observing": "Observing",
    "unknown": "Unknown",
    "warning": "Warning",
    "normal": "Normal",
}


def derive_health(
    *,
    configured: bool,
    incident_open: bool,
    sample: str,
    advisory: bool,
    transport_down: bool,
) -> dict:
    if sample not in SAMPLE_CLASSES:
        raise ValueError("sample class is not supported")
    stale = sample == "stale"
    if incident_open:
        primary = "incident"
    elif not configured:
        primary = "observing"
        stale = False
    elif sample != "fresh" or transport_down:
        primary = "unknown"
    elif advisory:
        primary = "warning"
        stale = False
    else:
        primary = "normal"
        stale = False
    return {
        "primary": primary,
        "label": LABELS[primary],
        "stale": stale,
        "transportDown": bool(transport_down) if configured else False,
        "advisory": bool(advisory) if primary == "warning" else False,
    }


def facts_from_readings(signals: list[dict]) -> tuple[bool, str, bool, bool]:
    """Collapse snapshot readings. Worst sample class wins. Uncertain is an advisory."""
    if not signals:
        return False, "missing", False, False
    order = {"fresh": 0, "missing": 1, "bad": 2, "stale": 3}
    rank = "fresh"
    advisory = False
    transport_down = False
    for reading in signals:
        status = reading.get("status")
        source = reading.get("source") or {}
        if source.get("transport") == "offline":
            transport_down = True
        if status == "uncertain":
            advisory = True
            kind = "fresh"
        elif status == "good":
            kind = "fresh"
        elif status == "stale":
            kind = "stale"
        elif status in (None, "missing"):
            kind = "missing"
        else:
            kind = "bad"
        if order[kind] > order[rank]:
            rank = kind
    return True, rank, advisory, transport_down


def monitor_for(signals: list[dict], *, incident_open: bool, pending_excursion: bool) -> dict:
    configured, sample, advisory, transport_down = facts_from_readings(signals)
    if pending_excursion and sample == "fresh" and not transport_down:
        advisory = True
    body = derive_health(
        configured=configured,
        incident_open=incident_open,
        sample=sample,
        advisory=advisory,
        transport_down=transport_down,
    )
    body["pendingExcursion"] = bool(pending_excursion) and body["primary"] == "warning"
    return body
