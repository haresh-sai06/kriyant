"""Outbound HTTPS batch sync worker to Core Platform API with outage simulation."""

from __future__ import annotations

import os
import threading
from datetime import datetime, timezone
from typing import Any

import httpx

from .buffer import OfflineRingBuffer


class BatchSyncWorker:
    """Pushes buffered TelemetryEnvelope batches idempotently to CORE_API_URL/v1/enterprise/ingest/batches."""

    def __init__(
        self,
        gateway_id: str,
        buffer: OfflineRingBuffer,
        core_api_url: str | None = None,
        batch_size: int = 200,
        timeout_seconds: float = 5.0,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.gateway_id = gateway_id
        self.buffer = buffer
        self.core_api_url = (core_api_url or os.getenv("CORE_API_URL", "http://127.0.0.1:8000")).rstrip("/")
        self.batch_size = max(1, int(batch_size))
        self.timeout_seconds = float(timeout_seconds)
        self._client = http_client
        self._lock = threading.RLock()
        self.outage_simulated: bool = False
        self.last_sync_at: str | None = None
        self.last_sync_error: str | None = None
        self.batches_sent: int = 0
        self.records_sent: int = 0
        self.sync_failures: int = 0
        self.last_heartbeat_at: str = datetime.now(timezone.utc).isoformat()

    @property
    def ingest_url(self) -> str:
        return f"{self.core_api_url}/v1/enterprise/ingest/batches"

    def set_outage(self, active: bool) -> dict[str, Any]:
        with self._lock:
            self.outage_simulated = bool(active)
            if self.outage_simulated:
                self.last_sync_error = "WAN outage simulated — buffering locally in SQLite WAL."
            else:
                self.last_sync_error = None
            return {
                "gateway_id": self.gateway_id,
                "outage_simulated": self.outage_simulated,
                "buffer": self.buffer.stats(),
            }

    def heartbeat(self) -> str:
        now = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self.last_heartbeat_at = now
        return now

    def _post_batch(self, payload: dict[str, Any]) -> httpx.Response:
        if self._client is not None:
            return self._client.post(self.ingest_url, json=payload, timeout=self.timeout_seconds)
        with httpx.Client(timeout=self.timeout_seconds) as client:
            return client.post(self.ingest_url, json=payload)

    def flush(self, max_batches: int = 10) -> dict[str, Any]:
        """Attempt to drain buffered records in idempotent batches to the Core Platform API."""
        with self._lock:
            self.heartbeat()
            if self.outage_simulated:
                return {
                    "status": "buffered_outage",
                    "outage_simulated": True,
                    "batches_flushed": 0,
                    "records_flushed": 0,
                    "pending_records": self.buffer.stats()["pending_records"],
                    "error": self.last_sync_error,
                }

            flushed_batches = 0
            flushed_records = 0
            last_error: str | None = None
            last_batch_id: str | None = None

            for _ in range(max(1, int(max_batches))):
                batch_id, seq_ids, readings = self.buffer.lease_batch(limit=self.batch_size)
                if not batch_id or not readings:
                    break
                last_batch_id = batch_id
                payload = {
                    "gateway_id": self.gateway_id,
                    "batch_id": batch_id,
                    "readings": readings,
                }
                try:
                    resp = self._post_batch(payload)
                    if 200 <= resp.status_code < 300:
                        self.buffer.ack_batch(batch_id, seq_ids)
                        flushed_batches += 1
                        flushed_records += len(readings)
                        self.batches_sent += 1
                        self.records_sent += len(readings)
                        self.last_sync_at = datetime.now(timezone.utc).isoformat()
                        self.last_sync_error = None
                    else:
                        self.sync_failures += 1
                        last_error = f"Core API rejected batch {batch_id}: HTTP {resp.status_code}"
                        self.last_sync_error = last_error
                        break
                except Exception as exc:
                    self.sync_failures += 1
                    last_error = f"Core API unreachable: {exc}"
                    self.last_sync_error = last_error
                    break

            pending = self.buffer.stats()["pending_records"]
            if last_error:
                status = "degraded"
            elif flushed_records > 0:
                status = "flushed"
            else:
                status = "idle"
            return {
                "status": status,
                "outage_simulated": self.outage_simulated,
                "target_url": self.ingest_url,
                "last_batch_id": last_batch_id,
                "batches_flushed": flushed_batches,
                "records_flushed": flushed_records,
                "pending_records": pending,
                "error": last_error,
            }

    def status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "gateway_id": self.gateway_id,
                "core_api_url": self.core_api_url,
                "ingest_url": self.ingest_url,
                "outage_simulated": self.outage_simulated,
                "last_heartbeat_at": self.last_heartbeat_at,
                "last_sync_at": self.last_sync_at,
                "last_sync_error": self.last_sync_error,
                "batches_sent": self.batches_sent,
                "records_sent": self.records_sent,
                "sync_failures": self.sync_failures,
            }
