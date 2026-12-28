"""Registry mapping all 10 supported industrial protocols to their adapter implementations."""

from __future__ import annotations

from typing import Any

from .base import ConnectorConfig, SUPPORTED_PROTOCOLS, UniversalConnectorAdapter
from .iot_gateway import IoTGatewayAdapter
from .modbus import ModbusRTUAdapter, ModbusTCPAdapter
from .mqtt import MQTTAdapter
from .mtconnect import MTConnectAdapter
from .opcua import OPCUAAdapter, SCADAOPCUAAdapter
from .s7 import S7Adapter
from .sap import SAPAPIAdapter
from .tabular_rest import TabularRESTAdapter

ADAPTER_CLASSES: dict[str, type[UniversalConnectorAdapter]] = {
    "opc_ua": OPCUAAdapter,
    "s7": S7Adapter,
    "mtconnect": MTConnectAdapter,
    "modbus_rtu": ModbusRTUAdapter,
    "modbus_tcp": ModbusTCPAdapter,
    "mqtt": MQTTAdapter,
    "scada_opcua": SCADAOPCUAAdapter,
    "iot_gateway": IoTGatewayAdapter,
    "csv_sql_rest": TabularRESTAdapter,
    "sap_api": SAPAPIAdapter,
}


def create_adapter(config: ConnectorConfig) -> UniversalConnectorAdapter:
    cls = ADAPTER_CLASSES.get(config.protocol)
    if cls is None:
        raise ValueError(
            f"Unsupported protocol '{config.protocol}'. Supported: {', '.join(SUPPORTED_PROTOCOLS)}"
        )
    return cls(config)


def list_supported_protocols() -> list[dict[str, Any]]:
    return [
        {
            "protocol": proto,
            "display_name": cls.display_name,
            "capabilities": list(cls.capabilities),
            "read_only_enforced": True,
        }
        for proto, cls in ADAPTER_CLASSES.items()
    ]
