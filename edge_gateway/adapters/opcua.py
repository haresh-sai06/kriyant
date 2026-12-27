"""OPC UA and SCADA-OPC UA connector adapters (connect to simulator HTTP bridge when available)."""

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


class OPCUAAdapter(UniversalConnectorAdapter):
    """OPC UA adapter speaking to live simulator virtual OPC UA bridge or honest simulated fallback."""

    protocol = "opc_ua"
    display_name = "OPC UA"
    capabilities = ("read", "discover", "health", "browse_nodes")

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        self._bridge_url = (
            config.options.get("bridge_url")
            or config.endpoint
            or os.getenv("SIMULATOR_URL", "http://127.0.0.1:8030")
        ).rstrip("/")

    def _fetch_nodes(self) -> tuple[list[dict[str, Any]], bool]:
        if self._bridge_url.startswith(("http://", "https://")):
            try:
                with httpx.Client(timeout=2.0) as client:
                    resp = client.get(f"{self._bridge_url}/protocols/opcua/nodes")
                    if resp.status_code == 200:
                        return list(resp.json().get("nodes", [])), True
            except Exception as exc:
                self._last_error = str(exc)
        return [], False

    def connect(self) -> ConnectorHealth:
        t0 = time.perf_counter()
        nodes, live = self._fetch_nodes()
        self._last_latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        self._connected = True
        self._mode = "live" if live else "simulated"
        if live:
            self._last_error = None
        return ConnectorHealth(
            connector_id=self.config.connector_id,
            protocol=self.protocol,
            connected=True,
            mode=self._mode,
            latency_ms=self._last_latency_ms,
            last_error=self._last_error if not live else None,
            details={
                "bridge_url": self._bridge_url,
                "node_count": len(nodes),
                "endpoint": self.config.endpoint or f"opc.tcp://{self.config.host}:{self.config.port or 4840}",
            },
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        nodes, live = self._fetch_nodes()
        if live and nodes:
            assets: dict[str, DiscoveredAsset] = {}
            for node in nodes:
                aid = node.get("asset_id")
                if not aid:
                    continue
                if node.get("node_class") == "Object":
                    assets[aid] = DiscoveredAsset(
                        asset_id=aid,
                        name=node.get("browse_name", aid),
                        archetype=node.get("archetype", "robot"),
                        protocol=self.protocol,
                        address=node.get("node_id", ""),
                        metadata={"mode": "live"},
                    )
                elif node.get("node_class") == "Variable":
                    parent = assets.setdefault(
                        aid,
                        DiscoveredAsset(asset_id=aid, name=aid, protocol=self.protocol, address=f"ns=2;s={aid}"),
                    )
                    parent.signals.append(
                        DiscoveredSignal(
                            signal_name=node.get("signal_name", node.get("browse_name", "")),
                            unit=node.get("unit", ""),
                            data_type=node.get("data_type", "Double"),
                            address=node.get("node_id", ""),
                        )
                    )
            return list(assets.values())

        asset_id = self.config.asset_id or f"OPCUA-{self.config.connector_id}"
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or "OPC UA Simulated Controller",
                archetype="robot",
                protocol=self.protocol,
                address=f"opc.tcp://{self.config.host}:{self.config.port or 4840}/Objects",
                signals=[
                    DiscoveredSignal(signal_name="vibration", unit="mm/s", address="ns=2;s=vibration"),
                    DiscoveredSignal(signal_name="motor_temp", unit="C", address="ns=2;s=motor_temp"),
                    DiscoveredSignal(signal_name="cycle_time", unit="s", address="ns=2;s=cycle_time"),
                ],
                metadata={"mode": "simulated"},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        nodes, live = self._fetch_nodes()
        if live and nodes:
            self._mode = "live"
            return [n for n in nodes if n.get("node_class") == "Variable"]
        self._mode = "simulated"
        ts = utc_now_iso()
        asset_id = self.config.asset_id or f"OPCUA-{self.config.connector_id}"
        return [
            {"asset_id": asset_id, "signal_name": "vibration", "value": 1.42, "unit": "mm/s", "quality": "good", "source_timestamp": ts, "node_id": "ns=2;s=vibration"},
            {"asset_id": asset_id, "signal_name": "motor_temp", "value": 47.8, "unit": "C", "quality": "good", "source_timestamp": ts, "node_id": "ns=2;s=motor_temp"},
        ]

    def normalize(self, raw_records: list[dict[str, Any]]) -> list[TelemetryEnvelope]:
        return [
            TelemetryEnvelope(
                asset_id=str(rec["asset_id"]),
                signal_name=str(rec.get("signal_name") or rec.get("browse_name")),
                value=rec.get("value"),
                unit=str(rec.get("unit", "")),
                timestamp=str(rec.get("source_timestamp") or utc_now_iso()),
                quality=str(rec.get("quality", "good")),
                protocol=self.protocol,
                connector_id=self.config.connector_id,
                raw_ref=rec.get("node_id"),
            )
            for rec in raw_records
        ]


class SCADAOPCUAAdapter(OPCUAAdapter):
    """SCADA / Historian OPC UA gateway adapter aggregating plant-wide tags."""

    protocol = "scada_opcua"
    display_name = "SCADA OPC UA"
    capabilities = ("read", "discover", "health", "historian_tags")
