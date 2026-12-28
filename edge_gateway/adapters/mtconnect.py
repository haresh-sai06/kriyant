"""MTConnect CNC agent XML/REST adapter."""

from __future__ import annotations

from typing import Any

from .base import (
    ConnectorConfig,
    ConnectorHealth,
    DiscoveredAsset,
    DiscoveredSignal,
    TelemetryEnvelope,
    UniversalConnectorAdapter,
    utc_now_iso,
)


class MTConnectAdapter(UniversalConnectorAdapter):
    protocol = "mtconnect"
    display_name = "MTConnect (CNC)"
    capabilities = ("read", "discover", "health", "probe_xml", "current_stream")

    def connect(self) -> ConnectorHealth:
        self._connected = True
        self._mode = "simulated"
        self._last_latency_ms = 4.1
        return ConnectorHealth(
            connector_id=self.config.connector_id,
            protocol=self.protocol,
            connected=True,
            mode="simulated",
            latency_ms=self._last_latency_ms,
            details={
                "agent_url": self.config.endpoint or f"http://{self.config.host}:{self.config.port or 5000}",
                "version": "2.0",
                "note": "No live MTConnect agent configured; simulated CNC dataItems active.",
            },
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        asset_id = self.config.asset_id or f"CNC-{self.config.connector_id}"
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or "MTConnect CNC Machining Center",
                archetype="cnc",
                protocol=self.protocol,
                address=self.config.endpoint or f"http://{self.config.host}:{self.config.port or 5000}/probe",
                signals=[
                    DiscoveredSignal(signal_name="spindle_rpm", unit="rpm", address="dataItem:spindle_speed"),
                    DiscoveredSignal(signal_name="spindle_load", unit="%", address="dataItem:spindle_load"),
                    DiscoveredSignal(signal_name="vibration", unit="mm/s", address="dataItem:vib_rms"),
                    DiscoveredSignal(signal_name="spindle_temp", unit="C", address="dataItem:spindle_temp"),
                ],
                metadata={"mode": "simulated"},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        ts = utc_now_iso()
        asset_id = self.config.asset_id or f"CNC-{self.config.connector_id}"
        return [
            {"asset_id": asset_id, "signal_name": "spindle_rpm", "value": 4215.0, "unit": "rpm", "timestamp": ts, "data_item": "spindle_speed"},
            {"asset_id": asset_id, "signal_name": "spindle_temp", "value": 49.4, "unit": "C", "timestamp": ts, "data_item": "spindle_temp"},
            {"asset_id": asset_id, "signal_name": "vibration", "value": 2.05, "unit": "mm/s", "timestamp": ts, "data_item": "vib_rms"},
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
                raw_ref=r.get("data_item"),
            )
            for r in raw_records
        ]
