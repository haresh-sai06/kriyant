"""MQTT / Sparkplug B telemetry connector adapter."""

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


class MQTTAdapter(UniversalConnectorAdapter):
    """MQTT broker adapter with simulator HTTP bridge support and honest simulated fallback."""

    protocol = "mqtt"
    display_name = "MQTT / Sparkplug B"
    capabilities = ("read", "discover", "health", "topic_wildcard")

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        self._bridge_url = (
            config.options.get("bridge_url")
            or config.endpoint
            or os.getenv("SIMULATOR_URL", "http://127.0.0.1:8030")
        ).rstrip("/")
        self._topic_filter = str(config.options.get("topic_filter", "kriyant/+/+/+/telemetry"))

    def _fetch_messages(self) -> tuple[list[dict[str, Any]], bool]:
        if self._bridge_url.startswith(("http://", "https://")):
            try:
                with httpx.Client(timeout=2.0) as client:
                    resp = client.get(f"{self._bridge_url}/protocols/mqtt/messages")
                    if resp.status_code == 200:
                        return list(resp.json().get("messages", [])), True
            except Exception as exc:
                self._last_error = str(exc)
        return [], False

    def connect(self) -> ConnectorHealth:
        t0 = time.perf_counter()
        msgs, live = self._fetch_messages()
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
            details={"topic_filter": self._topic_filter, "message_count": len(msgs)},
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        msgs, live = self._fetch_messages()
        if live and msgs:
            out: list[DiscoveredAsset] = []
            for m in msgs:
                payload = m.get("payload", {})
                aid = payload.get("asset_id")
                if not aid:
                    continue
                metrics = payload.get("metrics", {})
                out.append(
                    DiscoveredAsset(
                        asset_id=aid,
                        name=f"MQTT Stream {aid}",
                        archetype="conveyor",
                        protocol=self.protocol,
                        address=m.get("topic", ""),
                        signals=[
                            DiscoveredSignal(signal_name=k, unit=str(v.get("unit", "")), address=f"{m.get('topic')}/{k}")
                            for k, v in metrics.items()
                        ],
                        metadata={"mode": "live", "qos": m.get("qos", 1)},
                    )
                )
            return out
        asset_id = self.config.asset_id or f"MQTT-{self.config.connector_id}"
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or "MQTT Simulated Broker Node",
                archetype="conveyor",
                protocol=self.protocol,
                address=self._topic_filter,
                signals=[
                    DiscoveredSignal(signal_name="belt_speed", unit="m/min", address="belt_speed"),
                    DiscoveredSignal(signal_name="bearing_temp", unit="C", address="bearing_temp"),
                ],
                metadata={"mode": "simulated"},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        msgs, live = self._fetch_messages()
        if live and msgs:
            self._mode = "live"
            return msgs
        self._mode = "simulated"
        ts = utc_now_iso()
        asset_id = self.config.asset_id or f"MQTT-{self.config.connector_id}"
        return [
            {
                "topic": f"kriyant/demo/line1/{asset_id}/telemetry",
                "payload": {
                    "asset_id": asset_id,
                    "timestamp": ts,
                    "metrics": {
                        "belt_speed": {"value": 12.6, "unit": "m/min", "quality": "good"},
                        "bearing_temp": {"value": 42.3, "unit": "C", "quality": "good"},
                    },
                },
            }
        ]

    def normalize(self, raw_records: list[dict[str, Any]]) -> list[TelemetryEnvelope]:
        out: list[TelemetryEnvelope] = []
        for msg in raw_records:
            topic = str(msg.get("topic", ""))
            payload = msg.get("payload", {})
            aid = str(payload.get("asset_id") or self.config.asset_id or "MQTT-UNKNOWN")
            ts = str(payload.get("timestamp") or utc_now_iso())
            for sig_name, meta in (payload.get("metrics") or {}).items():
                out.append(
                    TelemetryEnvelope(
                        asset_id=aid,
                        signal_name=str(sig_name),
                        value=meta.get("value"),
                        unit=str(meta.get("unit", "")),
                        timestamp=ts,
                        quality=str(meta.get("quality", "good")),
                        protocol=self.protocol,
                        connector_id=self.config.connector_id,
                        raw_ref=f"{topic}#{sig_name}",
                    )
                )
        return out
