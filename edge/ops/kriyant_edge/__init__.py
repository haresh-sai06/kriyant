"""Read-only local gateway adapters. The simulator does not import this package."""

PACKAGE = "kriyant-edge"
LIBRARY_VERSIONS = {
    "package": PACKAGE,
    "mqttLibrary": None,
    "opcuaLibrary": None,
    "modbusLibrary": None,
    "note": "Fixtures use the Python standard library. paho-mqtt, asyncua, and pymodbus are not imported.",
}
