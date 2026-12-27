"""Siemens S7 PLC connector adapter (ISO-on-TCP rack/slot read-only DB blocks, simulated fallback)."""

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


class S7Adapter(UniversalConnectorAdapter):
    protocol = "s7"
    display_name = "Siemens S7 (S7comm)"
    capabilities = ("read", "discover", "health", "db_block_read")

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        self._rack = int(config.options.get("rack", 0))
        self._slot = int(config.options.get("slot", 1))
        self._db_number = int(config.options.get("db_number", 101))

    def connect(self) -> ConnectorHealth:
        self._connected = True
        self._mode = "simulated"
        self._last_latency_ms = 2.4
        return ConnectorHealth(
            connector_id=self.config.connector_id,
            protocol=self.protocol,
            connected=True,
            mode="simulated",
            latency_ms=self._last_latency_ms,
            details={
                "host": self.config.host,
                "port": self.config.port or 102,
                "rack": self._rack,
                "slot": self._slot,
                "db_number": self._db_number,
                "read_only": True,
                "note": "No live Siemens S7 PLC attached; running safe read-only DB block simulation.",
            },
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        asset_id = self.config.asset_id or f"S7-{self.config.connector_id}"
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or f"Siemens S7-1500 (Rack {self._rack}/Slot {self._slot})",
                archetype="press",
                protocol=self.protocol,
                address=f"s7://{self.config.host}:{self.config.port or 102}/rack/{self._rack}/slot/{self._slot}/DB{self._db_number}",
                signals=[
                    DiscoveredSignal(signal_name="cycle_count", unit="cycles", data_type="dint", address=f"DB{self._db_number}.DBD0"),
                    DiscoveredSignal(signal_name="hydraulic_pressure", unit="bar", data_type="real", address=f"DB{self._db_number}.DBD4"),
                    DiscoveredSignal(signal_name="die_temp", unit="C", data_type="real", address=f"DB{self._db_number}.DBD8"),
                ],
                metadata={"mode": "simulated", "plc_write_forbidden": True},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        ts = utc_now_iso()
        asset_id = self.config.asset_id or f"S7-{self.config.connector_id}"
        return [
            {"asset_id": asset_id, "signal_name": "hydraulic_pressure", "value": 184.5, "unit": "bar", "address": f"DB{self._db_number}.DBD4", "timestamp": ts},
            {"asset_id": asset_id, "signal_name": "die_temp", "value": 56.2, "unit": "C", "address": f"DB{self._db_number}.DBD8", "timestamp": ts},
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
                raw_ref=r.get("address"),
            )
            for r in raw_records
        ]
