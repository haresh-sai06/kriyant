"""Universal Connector Adapter package for Kriyant Edge Gateway."""

from .base import (
    ConnectorConfig,
    ConnectorHealth,
    DiscoveredAsset,
    DiscoveredSignal,
    SUPPORTED_PROTOCOLS,
    TelemetryEnvelope,
    UniversalConnectorAdapter,
)
from .registry import ADAPTER_CLASSES, create_adapter, list_supported_protocols

__all__ = [
    "ADAPTER_CLASSES",
    "ConnectorConfig",
    "ConnectorHealth",
    "DiscoveredAsset",
    "DiscoveredSignal",
    "SUPPORTED_PROTOCOLS",
    "TelemetryEnvelope",
    "UniversalConnectorAdapter",
    "create_adapter",
    "list_supported_protocols",
]
