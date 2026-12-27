"""SQLite WAL persistent offline ring-buffer with sequence watermarks and idempotent drain/ack."""

from __future__ import annotations

import os
import sqlite3
import tempfile
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .adapters.base import TelemetryEnvelope


class OfflineRingBuffer:
    """Thread-safe SQLite WAL buffer that preserves telemetry across WAN outages and process restarts."""

    def __init__(
        self,
        db_path: str | Path | None = None,
        max_records: int = 50_000,
    ) -> None:
        default_path = Path(tempfile.gettempdir()) / "kriyant" / "edge_gateway_buffer.db"
        resolved = Path(db_path or os.getenv("EDGE_BUFFER_PATH") or default_path)
        if str(resolved) != ":memory:":
            resolved.parent.mkdir(parents=True, exist_ok=True)
        self.db_path = str(resolved)
        self.max_records = max(10, int(max_records))
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock:
            cur = self._conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL;")
            cur.execute("PRAGMA synchronous=NORMAL;")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS buffered_telemetry (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    asset_id TEXT NOT NULL,
                    signal_name TEXT NOT NULL,
                    value REAL,
                    unit TEXT NOT NULL DEFAULT '',
                    timestamp TEXT NOT NULL,
                    quality TEXT NOT NULL DEFAULT 'good',
                    protocol TEXT NOT NULL,
                    connector_id TEXT NOT NULL,
                    raw_ref TEXT,
                    batch_id TEXT,
                    acked INTEGER NOT NULL DEFAULT 0,
                    enqueued_at TEXT NOT NULL
                )
                """
            )
            cur.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_buffered_acked_seq
                ON buffered_telemetry (acked, seq)
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS buffer_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
                """
            )
            cur.execute(
                "INSERT OR IGNORE INTO buffer_meta (key, value) VALUES ('evicted_count', '0')"
            )
            cur.execute(
                "INSERT OR IGNORE INTO buffer_meta (key, value) VALUES ('last_acked_seq', '0')"
            )
            self._conn.commit()

    def _get_meta_int(self, key: str) -> int:
        row = self._conn.execute("SELECT value FROM buffer_meta WHERE key = ?", (key,)).fetchone()
        return int(row["value"]) if row else 0

    def _set_meta_int(self, key: str, value: int) -> None:
        self._conn.execute(
            "INSERT INTO buffer_meta (key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, str(value)),
        )

    def enqueue(self, records: list[TelemetryEnvelope]) -> int:
        """Persist normalized TelemetryEnvelope records and enforce ring-buffer retention cap."""
        if not records:
            return 0
        now_iso = datetime.now(timezone.utc).isoformat()
        rows = [
            (
                r.asset_id,
                r.signal_name,
                float(r.value) if r.value is not None else None,
                r.unit,
                r.timestamp,
                r.quality,
                r.protocol,
                r.connector_id,
                r.raw_ref,
                now_iso,
            )
            for r in records
        ]
        with self._lock:
            self._conn.executemany(
                """
                INSERT INTO buffered_telemetry (
                    asset_id, signal_name, value, unit, timestamp,
                    quality, protocol, connector_id, raw_ref, enqueued_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            # Enforce max retention by evicting oldest rows first (ring buffer)
            total = self._conn.execute("SELECT COUNT(*) AS c FROM buffered_telemetry").fetchone()["c"]
            if total > self.max_records:
                overflow = total - self.max_records
                self._conn.execute(
                    """
                    DELETE FROM buffered_telemetry
                    WHERE seq IN (
                        SELECT seq FROM buffered_telemetry ORDER BY seq ASC LIMIT ?
                    )
                    """,
                    (overflow,),
                )
                evicted = self._get_meta_int("evicted_count") + overflow
                self._set_meta_int("evicted_count", evicted)
            self._conn.commit()
        return len(rows)

    def lease_batch(self, limit: int = 200) -> tuple[str | None, list[int], list[dict[str, Any]]]:
        """Select up to `limit` unacked records and stamp an idempotent batch_id."""
        with self._lock:
            rows = self._conn.execute(
                """
                SELECT seq, asset_id, signal_name, value, unit, timestamp,
                       quality, protocol, connector_id, batch_id
                FROM buffered_telemetry
                WHERE acked = 0
                ORDER BY seq ASC
                LIMIT ?
                """,
                (max(1, int(limit)),),
            ).fetchall()
            if not rows:
                return None, [], []

            # Reuse existing batch_id if the entire leading slice was previously leased & retried
            existing_ids = {r["batch_id"] for r in rows if r["batch_id"]}
            if len(existing_ids) == 1 and all(r["batch_id"] for r in rows):
                batch_id = next(iter(existing_ids))
            else:
                batch_id = f"batch-{uuid.uuid4().hex[:16]}"
                seq_ids = [int(r["seq"]) for r in rows]
                placeholders = ",".join("?" for _ in seq_ids)
                self._conn.execute(
                    f"UPDATE buffered_telemetry SET batch_id = ? WHERE seq IN ({placeholders})",
                    [batch_id, *seq_ids],
                )
                self._conn.commit()

            seq_ids = [int(r["seq"]) for r in rows]
            readings = [
                {
                    "asset_id": r["asset_id"],
                    "signal_name": r["signal_name"],
                    "value": float(r["value"]) if r["value"] is not None else 0.0,
                    "unit": r["unit"],
                    "timestamp": r["timestamp"],
                    "quality": r["quality"],
                    "protocol": r["protocol"],
                    "connector_id": r["connector_id"],
                }
                for r in rows
            ]
            return batch_id, seq_ids, readings

    def ack_batch(self, batch_id: str, seq_ids: list[int]) -> int:
        """Mark records acknowledged and advance the sequence watermark."""
        if not seq_ids:
            return 0
        with self._lock:
            placeholders = ",".join("?" for _ in seq_ids)
            cur = self._conn.execute(
                f"UPDATE buffered_telemetry SET acked = 1 WHERE batch_id = ? AND seq IN ({placeholders})",
                [batch_id, *seq_ids],
            )
            max_seq = max(seq_ids)
            prev = self._get_meta_int("last_acked_seq")
            if max_seq > prev:
                self._set_meta_int("last_acked_seq", max_seq)
            self._conn.commit()
            return cur.rowcount

    def prune_acked(self, keep_recent: int = 500) -> int:
        with self._lock:
            cur = self._conn.execute(
                """
                DELETE FROM buffered_telemetry
                WHERE acked = 1 AND seq NOT IN (
                    SELECT seq FROM buffered_telemetry WHERE acked = 1 ORDER BY seq DESC LIMIT ?
                )
                """,
                (max(0, int(keep_recent)),),
            )
            self._conn.commit()
            return cur.rowcount

    def stats(self) -> dict[str, Any]:
        with self._lock:
            pending = self._conn.execute(
                "SELECT COUNT(*) AS c FROM buffered_telemetry WHERE acked = 0"
            ).fetchone()["c"]
            acked = self._conn.execute(
                "SELECT COUNT(*) AS c FROM buffered_telemetry WHERE acked = 1"
            ).fetchone()["c"]
            max_seq_row = self._conn.execute(
                "SELECT COALESCE(MAX(seq), 0) AS m FROM buffered_telemetry"
            ).fetchone()
            journal_mode = self._conn.execute("PRAGMA journal_mode;").fetchone()[0]
            return {
                "db_path": self.db_path,
                "journal_mode": str(journal_mode),
                "max_records": self.max_records,
                "pending_records": int(pending),
                "acked_records": int(acked),
                "total_records": int(pending) + int(acked),
                "highest_seq": int(max_seq_row["m"]),
                "last_acked_seq": self._get_meta_int("last_acked_seq"),
                "evicted_count": self._get_meta_int("evicted_count"),
            }

    def close(self) -> None:
        with self._lock:
            self._conn.close()
