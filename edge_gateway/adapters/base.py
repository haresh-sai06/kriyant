"""Base contract and Pydantic models for all Kriyant Universal Connector Adapters."""

from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime, timezone
from typing import Any, Literal
from urllib.parse import urlparse
import uuid

from pydantic import BaseModel, Field, model_validator

SUPPORTED_PROTOCOLS = (
    "opc_ua",
    "s7",
    "mtconnect",
    "modbus_rtu",
    "modbus_tcp",
    "mqtt",
    "scada_opcua",
    "iot_gateway",
    "csv_sql_rest",
    "sap_api",
)

ProtocolType = Literal[
    "opc_ua",
    "s7",
    "mtconnect",
    "modbus_rtu",
    "modbus_tcp",
    "mqtt",
    "scada_opcua",
    "iot_gateway",
    "csv_sql_rest",
    "sap_api",
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class TelemetryEnvelope(BaseModel):
    """Normalized telemetry record emitted by every connector adapter."""

    asset_id: str
    signal_name: str
    value: float | None = None
    unit: str = ""
    timestamp: str = Field(default_factory=utc_now_iso)
    quality: str = "good"
    protocol: str
    connector_id: str
    raw_ref: str | None = None

    def to_ingest_reading(self) -> dict[str, Any]:
        """Serialize to Core Platform POST /v1/enterprise/ingest/batches reading shape."""
        return {
            "asset_id": self.asset_id,
            "signal_name": self.signal_name,
            "value": float(self.value) if self.value is not None else 0.0,
            "unit": self.unit,
            "timestamp": self.timestamp,
            "quality": self.quality,
            "protocol": self.protocol,
            "connector_id": self.connector_id,
        }


class DiscoveredSignal(BaseModel):
    signal_name: str
    unit: str = ""
    data_type: str = "float"
    address: str = ""
    scale: float = 1.0
    description: str = ""


class DiscoveredAsset(BaseModel):
    asset_id: str
    name: str
    archetype: str = "machine"
    protocol: str
    address: str = ""
    signals: list[DiscoveredSignal] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ConnectorHealth(BaseModel):
    connector_id: str
    protocol: str
    connected: bool
    mode: Literal["live", "simulated", "degraded", "offline"]
    latency_ms: float = 0.0
    last_error: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)
    checked_at: str = Field(default_factory=utc_now_iso)


class ConnectorConfig(BaseModel):
    connector_id: str
    name: str = ""
    protocol: ProtocolType
    host: str = "127.0.0.1"
    port: int | None = None
    endpoint: str | None = None
    unit_id: int = 1
    poll_interval_seconds: float = 2.0
    read_only: bool = True
    enabled: bool = True
    asset_id: str | None = None
    asset_bindings: list[str] = Field(default_factory=list)
    mode: str | None = None
    options: dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="before")
    @classmethod
    def _normalize_onboarding_payload(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        payload = dict(data)
        # Accept `id` alias from Core API onboarding / integrations payloads
        if not payload.get("connector_id"):
            if payload.get("id"):
                payload["connector_id"] = str(payload["id"])
            else:
                payload["connector_id"] = f"conn-{uuid.uuid4().hex[:8]}"

        bindings = payload.get("asset_bindings")
        if isinstance(bindings, list) and bindings:
            clean_bindings = [str(a) for a in bindings if a]
            payload["asset_bindings"] = clean_bindings
            if not payload.get("asset_id") and clean_bindings:
                payload["asset_id"] = clean_bindings[0]

        # Parse host/port from endpoint string (e.g. "127.0.0.1:5020" or "modbus+tcp://127.0.0.1:5020")
        endpoint = payload.get("endpoint")
        if isinstance(endpoint, str) and endpoint.strip():
            raw_ep = endpoint.strip()
            candidate = raw_ep if "://" in raw_ep else f"//{raw_ep}"
            try:
                parsed = urlparse(candidate)
                if parsed.hostname and ("host" not in payload or not payload.get("host")):
                    payload["host"] = parsed.hostname
                if parsed.port is not None and payload.get("port") is None:
                    payload["port"] = int(parsed.port)
            except ValueError:
                pass
        return payload


class UniversalConnectorAdapter(ABC):
    """Abstract base class implemented by all 10 industrial connector adapters.

    Every adapter is strictly READ-ONLY against plant floor equipment (PLC write forbidden).
    """

    protocol: str = ""
    display_name: str = ""
    capabilities: tuple[str, ...] = ("read", "discover", "health")

    def __init__(self, config: ConnectorConfig) -> None:
        if not config.read_only:
            raise ValueError("Platform safety invariant: plc_write_forbidden (connectors must be read_only=True)")
        self.config = config
        self._connected: bool = False
        self._mode: Literal["live", "simulated", "degraded", "offline"] = "offline"
        self._last_error: str | None = None
        self._last_latency_ms: float = 0.0

    @abstractmethod
    def connect(self) -> ConnectorHealth:
        """Open connection / verify reachability and return health status."""

    @abstractmethod
    def health(self) -> ConnectorHealth:
        """Report current connector health and honest live/simulated mode."""

    @abstractmethod
    def discover(self) -> list[DiscoveredAsset]:
        """Discover assets and signal schemas exposed by this source."""

    @abstractmethod
    def poll(self) -> list[dict[str, Any]]:
        """Read raw records from the source."""

    @abstractmethod
    def normalize(self, raw_records: list[dict[str, Any]]) -> list[TelemetryEnvelope]:
        """Convert raw protocol payloads into normalized TelemetryEnvelope records."""

    def poll_and_normalize(self) -> list[TelemetryEnvelope]:
        return self.normalize(self.poll())

    def close(self) -> None:
        self._connected = False
        self._mode = "offline"
