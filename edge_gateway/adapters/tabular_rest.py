"""CSV / SQL / REST universal ingestion adapter."""

from __future__ import annotations

import os
import time
from typing import Any

import httpx

from .base import (
    ConnectorConfig,
    ConnectorHealth,
    DiscoveredAsset,
    DiscoveredSignal,
    TelemetryEnvelope,
    UniversalConnectorAdapter,
    utc_now_iso,
)


class TabularRESTAdapter(UniversalConnectorAdapter):
    protocol = "csv_sql_rest"
    display_name = "CSV / SQL / REST"
    capabilities = ("read", "discover", "health", "schema_inference")

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        self._rest_url = (
            config.endpoint
            or config.options.get("url")
            or f"{os.getenv('SIMULATOR_URL', 'http://127.0.0.1:8030').rstrip('/')}/telemetry/latest"
        )

    def _fetch_rest(self) -> tuple[list[dict[str, Any]], bool]:
        if self._rest_url.startswith(("http://", "https://")):
            try:
                with httpx.Client(timeout=2.0) as client:
                    resp = client.get(self._rest_url)
                    if resp.status_code == 200:
                        data = resp.json()
                        if isinstance(data, dict) and "readings" in data:
                            return list(data["readings"]), True
                        if isinstance(data, list):
                            return data, True
            except Exception as exc:
                self._last_error = str(exc)
        return [], False

    def connect(self) -> ConnectorHealth:
        t0 = time.perf_counter()
        rows, live = self._fetch_rest()
        self._last_latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        self._connected = True
        self._mode = "live" if live else "simulated"
        return ConnectorHealth(
            connector_id=self.config.connector_id,
            protocol=self.protocol,
            connected=True,
            mode=self._mode,
            latency_ms=self._last_latency_ms,
            last_error=self._last_error if not live else None,
            details={"endpoint": self._rest_url, "row_count": len(rows)},
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        rows, live = self._fetch_rest()
        if live and rows:
            by_asset: dict[str, DiscoveredAsset] = {}
            seen_sigs: set[tuple[str, str]] = set()
            for r in rows:
                aid = str(r.get("asset_id") or "REST-ASSET")
                sig = str(r.get("signal_name") or "value")
                asset = by_asset.setdefault(
                    aid,
                    DiscoveredAsset(asset_id=aid, name=f"REST Asset {aid}", protocol=self.protocol, address=self._rest_url),
                )
                if (aid, sig) not in seen_sigs:
                    seen_sigs.add((aid, sig))
                    asset.signals.append(DiscoveredSignal(signal_name=sig, unit=str(r.get("unit", "")), address=sig))
            return list(by_asset.values())
        asset_id = self.config.asset_id or f"CSV-{self.config.connector_id}"
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or "Tabular REST/CSV Source",
                archetype="machine",
                protocol=self.protocol,
                address=self._rest_url,
                signals=[
                    DiscoveredSignal(signal_name="throughput", unit="units/h", address="col:throughput"),
                    DiscoveredSignal(signal_name="reject_rate", unit="%", address="col:reject_rate"),
                ],
                metadata={"mode": "simulated"},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        rows, live = self._fetch_rest()
        if live and rows:
            self._mode = "live"
            return rows
        self._mode = "simulated"
        ts = utc_now_iso()
        asset_id = self.config.asset_id or f"CSV-{self.config.connector_id}"
        return [
            {"asset_id": asset_id, "signal_name": "throughput", "value": 142.0, "unit": "units/h", "timestamp": ts},
            {"asset_id": asset_id, "signal_name": "reject_rate", "value": 0.65, "unit": "%", "timestamp": ts},
        ]

    def normalize(self, raw_records: list[dict[str, Any]]) -> list[TelemetryEnvelope]:
        return [
            TelemetryEnvelope(
                asset_id=str(r.get("asset_id") or self.config.asset_id or "REST-ASSET"),
                signal_name=str(r.get("signal_name") or "value"),
                value=r.get("value"),
                unit=str(r.get("unit", "")),
                timestamp=str(r.get("timestamp") or utc_now_iso()),
                quality=str(r.get("quality", "good")),
                protocol=self.protocol,
                connector_id=self.config.connector_id,
                raw_ref=self._rest_url,
            )
            for r in raw_records
        ]
