"""Industrial IoT Gateway / Edge Hub aggregator adapter."""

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


class IoTGatewayAdapter(UniversalConnectorAdapter):
    protocol = "iot_gateway"
    display_name = "Industrial IoT Gateway"
    capabilities = ("read", "discover", "health", "multi_sensor_fanin")

    def connect(self) -> ConnectorHealth:
        self._connected = True
        self._mode = "simulated"
        self._last_latency_ms = 5.0
        return ConnectorHealth(
            connector_id=self.config.connector_id,
            protocol=self.protocol,
            connected=True,
            mode="simulated",
            latency_ms=self._last_latency_ms,
            details={"hub": self.config.host, "note": "Simulated wireless vibration/temperature IoT hub."},
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        asset_id = self.config.asset_id or f"IOT-{self.config.connector_id}"
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or "Wireless Sensor Gateway",
                archetype="turbine",
                protocol=self.protocol,
                address=f"iot://{self.config.host}:{self.config.port or 8883}/sensors",
                signals=[
                    DiscoveredSignal(signal_name="vibration", unit="mm/s", address="ble:vib_01"),
                    DiscoveredSignal(signal_name="temperature", unit="C", address="ble:temp_01"),
                    DiscoveredSignal(signal_name="humidity", unit="%RH", address="ble:hum_01"),
                    DiscoveredSignal(signal_name="battery_pct", unit="%", address="ble:bat_01"),
                ],
                metadata={"mode": "simulated"},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        ts = utc_now_iso()
        asset_id = self.config.asset_id or f"IOT-{self.config.connector_id}"
        return [
            {"asset_id": asset_id, "signal_name": "vibration", "value": 1.85, "unit": "mm/s", "timestamp": ts, "sensor": "ble:vib_01"},
            {"asset_id": asset_id, "signal_name": "temperature", "value": 38.4, "unit": "C", "timestamp": ts, "sensor": "ble:temp_01"},
            {"asset_id": asset_id, "signal_name": "battery_pct", "value": 91.0, "unit": "%", "timestamp": ts, "sensor": "ble:bat_01"},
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
                raw_ref=r.get("sensor"),
            )
            for r in raw_records
        ]
