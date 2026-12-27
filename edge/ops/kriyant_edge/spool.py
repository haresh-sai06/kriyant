"""Bounded spool. Event identity is the Phase 03 event id and survives a restart."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path


class Spool:
    def __init__(self, path: str | Path, *, capacity: int = 100, max_attempts: int = 5) -> None:
        if capacity < 1 or max_attempts < 1:
            raise ValueError("capacity and max_attempts must be positive")
        self.path = str(path)
        self.capacity = capacity
        self.max_attempts = max_attempts
        self.overflow = 0
        Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(self.path)
        self._db.row_factory = sqlite3.Row
        self._db.execute(
            """
            CREATE TABLE IF NOT EXISTS events (
                event_id TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                state TEXT NOT NULL,
                attempts INTEGER NOT NULL,
                reason TEXT,
                delayed INTEGER NOT NULL
            )
            """
        )
        self._db.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        self._db.commit()
        stored = self._db.execute("SELECT value FROM meta WHERE key = 'overflow'").fetchone()
        self.overflow = int(stored["value"]) if stored else 0
        self._db.execute("UPDATE events SET state = 'queued' WHERE state = 'inflight'")
        self._db.commit()

    def close(self) -> None:
        self._db.close()

    def _save_overflow(self) -> None:
        self._db.execute(
            "INSERT INTO meta (key, value) VALUES ('overflow', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (str(self.overflow),),
        )

    def queued_count(self) -> int:
        row = self._db.execute("SELECT COUNT(*) AS n FROM events WHERE state = 'queued'").fetchone()
        return int(row["n"])

    def enqueue(self, event: dict, *, delayed: bool) -> str:
        event_id = str(event["eventId"])
        existing = self._db.execute("SELECT state FROM events WHERE event_id = ?", (event_id,)).fetchone()
        if existing is not None:
            return "duplicate"
        if event.get("observedAt") in (None, ""):
            self._insert(event_id, event, "dead", "source_timestamp_missing", delayed)
            return "dead"
        if event.get("quality") not in {"good", "bad", "uncertain"}:
            self._insert(event_id, event, "dead", "quality_not_supplied", delayed)
            return "dead"
        if self.queued_count() >= self.capacity:
            self.overflow += 1
            self._save_overflow()
            self._db.commit()
            return "overflow"
        self._insert(event_id, event, "queued", None, delayed)
        return "queued"

    def _insert(self, event_id: str, event: dict, state: str, reason: str | None, delayed: bool) -> None:
        self._db.execute(
            "INSERT INTO events (event_id, payload, state, attempts, reason, delayed) VALUES (?, ?, ?, 0, ?, ?)",
            (event_id, json.dumps(event), state, reason, 1 if delayed else 0),
        )
        self._db.commit()

    def next_batch(self, limit: int) -> list[dict]:
        rows = self._db.execute(
            "SELECT event_id, payload, attempts, delayed FROM events WHERE state = 'queued' ORDER BY rowid LIMIT ?",
            (limit,),
        ).fetchall()
        batch = []
        for row in rows:
            self._db.execute("UPDATE events SET state = 'inflight' WHERE event_id = ?", (row["event_id"],))
            body = json.loads(row["payload"])
            body["_attempts"] = int(row["attempts"])
            body["_delayed"] = bool(row["delayed"])
            batch.append(body)
        self._db.commit()
        return batch

    def ack(self, event_id: str) -> None:
        self._db.execute("UPDATE events SET state = 'acked' WHERE event_id = ?", (event_id,))
        self._db.commit()

    def retry(self, event_id: str, reason: str) -> str:
        row = self._db.execute("SELECT attempts FROM events WHERE event_id = ?", (event_id,)).fetchone()
        attempts = int(row["attempts"]) + 1 if row else 1
        if attempts >= self.max_attempts:
            self._db.execute(
                "UPDATE events SET state = 'dead', attempts = ?, reason = ? WHERE event_id = ?",
                (attempts, reason, event_id),
            )
            self._db.commit()
            return "dead"
        self._db.execute(
            "UPDATE events SET state = 'queued', attempts = ?, reason = ? WHERE event_id = ?",
            (attempts, reason, event_id),
        )
        self._db.commit()
        return "queued"

    def dead_letters(self) -> list[dict]:
        rows = self._db.execute(
            "SELECT event_id, reason, payload FROM events WHERE state = 'dead' ORDER BY rowid"
        ).fetchall()
        return [{"eventId": row["event_id"], "reason": row["reason"], "payload": json.loads(row["payload"])} for row in rows]

    def counts(self) -> dict:
        rows = self._db.execute("SELECT state, COUNT(*) AS n FROM events GROUP BY state").fetchall()
        found = {row["state"]: int(row["n"]) for row in rows}
        delayed = self._db.execute("SELECT COUNT(*) AS n FROM events WHERE delayed = 1 AND state = 'queued'").fetchone()
        live = self._db.execute("SELECT COUNT(*) AS n FROM events WHERE delayed = 0 AND state = 'queued'").fetchone()
        return {
            "queued": found.get("queued", 0),
            "inflight": found.get("inflight", 0),
            "acked": found.get("acked", 0),
            "dead": found.get("dead", 0),
            "overflow": self.overflow,
            "liveQueued": int(live["n"]),
            "delayedQueued": int(delayed["n"]),
        }
