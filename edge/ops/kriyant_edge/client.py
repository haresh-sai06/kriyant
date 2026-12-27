"""Outbound sender. Observation time is copied, never replaced with receipt time."""

from __future__ import annotations

from datetime import datetime, timezone

from kriyant_edge.local_only import assert_local_runtime
from kriyant_edge.spool import Spool


def _parse(stamp: str | None) -> datetime | None:
    if not stamp:
        return None
    text = stamp.replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(timezone.utc)


def backoff_seconds(attempt: int, *, base: float = 1.0, cap: float = 30.0) -> float:
    if attempt < 1:
        attempt = 1
    return min(cap, base * (2 ** (attempt - 1)))


class GatewayClient:
    def __init__(
        self,
        spool: Spool,
        sender,
        *,
        now,
        delay_after_s: float = 30.0,
        gap_after_s: float = 15.0,
        sleep=None,
    ) -> None:
        assert_local_runtime()
        self.spool = spool
        self.sender = sender
        self.now = now
        self.delay_after_s = delay_after_s
        self.gap_after_s = gap_after_s
        self.sleep = sleep or (lambda _seconds: None)
        self.gaps = 0
        self.recoveries = 0
        self.last_observed: datetime | None = None
        self.stopped_reason: str | None = None

    def submit(self, event: dict) -> str:
        observed = _parse(event.get("observedAt"))
        delayed = False
        if observed is not None:
            age = (self.now() - observed).total_seconds()
            delayed = age > self.delay_after_s
            if self.last_observed is not None:
                hole = (observed - self.last_observed).total_seconds()
                if hole > self.gap_after_s:
                    self.gaps += 1
            self.last_observed = observed
        return self.spool.enqueue(event, delayed=delayed)

    def flush(self, *, limit: int = 50) -> dict:
        if self.stopped_reason:
            return {"sent": 0, "stopped": self.stopped_reason}
        batch = self.spool.next_batch(limit)
        sent = 0
        for event in batch:
            wait = backoff_seconds(int(event.get("_attempts") or 0) + 1)
            if int(event.get("_attempts") or 0) > 0:
                self.sleep(wait)
            outcome = self.sender(event)
            status = outcome.get("status")
            if status in {"accepted", "duplicate", "quarantined"}:
                self.spool.ack(event["eventId"])
                sent += 1
                continue
            if status in {"unauthorized", "expired"}:
                self.spool.retry(event["eventId"], status)
                self.stopped_reason = status
                break
            self.spool.retry(event["eventId"], str(outcome.get("reason") or status or "rejected"))
        counts = self.spool.counts()
        return {
            "sent": sent,
            "gaps": self.gaps,
            "recoveries": self.recoveries,
            "live": counts["liveQueued"],
            "delayed": counts["delayedQueued"],
            "overflow": counts["overflow"],
            "deadLetters": self.spool.dead_letters(),
            "stopped": self.stopped_reason,
        }

    def recover(self) -> dict:
        """Re-open is handled by Spool. This counts a process restart."""
        self.recoveries += 1
        self.stopped_reason = None
        counts = self.spool.counts()
        return {"recoveries": self.recoveries, "queued": counts["queued"], "overflow": counts["overflow"]}
