"""SAP S/4HANA OData API connector adapter (read-only material stock / maintenance notification probe)."""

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


class SAPAPIAdapter(UniversalConnectorAdapter):
    protocol = "sap_api"
    display_name = "SAP S/4HANA OData API"
    capabilities = ("read", "discover", "health", "odata_v4")

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        self._base_url = (
            config.endpoint or os.getenv("MOCK_ERP_URL", "http://127.0.0.1:8010")
        ).rstrip("/")

    def _probe(self) -> bool:
        try:
            with httpx.Client(timeout=2.0) as client:
                resp = client.get(f"{self._base_url}/health")
                return resp.status_code == 200
        except Exception as exc:
            self._last_error = str(exc)
            return False

    def connect(self) -> ConnectorHealth:
        t0 = time.perf_counter()
        live = self._probe()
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
            details={"base_url": self._base_url, "odata_services": ["API_MAINTNOTIFICATION", "API_MATERIAL_STOCK_SRV"]},
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        return [
            DiscoveredAsset(
                asset_id=self.config.asset_id or "SAP-PLANT-01",
                name=self.config.name or "SAP S/4HANA PM & MM Gateway",
                archetype="rack",
                protocol=self.protocol,
                address=self._base_url,
                signals=[
                    DiscoveredSignal(signal_name="open_notifications", unit="count", address="/sap/opu/odata/sap/API_MAINTNOTIFICATION"),
                    DiscoveredSignal(signal_name="stock_readiness_pct", unit="%", address="/sap/opu/odata/sap/API_MATERIAL_STOCK_SRV"),
                ],
                metadata={"mode": self._mode},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        ts = utc_now_iso()
        return [
            {"asset_id": self.config.asset_id or "SAP-PLANT-01", "signal_name": "stock_readiness_pct", "value": 92.0, "unit": "%", "timestamp": ts},
        ]

    def normalize(self, raw_records: list[dict[str, Any]]) -> list[TelemetryEnvelope]:
        return [
            TelemetryEnvelope(
                asset_id=str(r["asset_id"]),
                signal_name=str(r["signal_name"]),
                value=r.get("value"),
                unit=str(r.get("unit", "")),
                timestamp=str(r.get("timestamp") or utc_now_iso()),
                quality="good",
                protocol=self.protocol,
                connector_id=self.config.connector_id,
                raw_ref=self._base_url,
            )
            for r in raw_records
        ]
