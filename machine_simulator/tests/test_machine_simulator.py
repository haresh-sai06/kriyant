"""Tests for the standalone Kriyant Machine Simulator (profiles, fault curves, REST, OPC UA, MQTT, Modbus TCP)."""

from __future__ import annotations

import socket
import struct

import pytest
from fastapi.testclient import TestClient

from machine_simulator.main import create_app
from machine_simulator.profiles import FAULT_TYPES, INDUSTRY_NAMES, SimulationEngine
from machine_simulator.protocols import ModbusTCPServer, find_free_port, handle_modbus_adu


def _read_fc03(host: str, port: int, unit_id: int, start: int, count: int) -> list[int]:
    pdu = struct.pack(">BHH", 0x03, start, count)
    mbap = struct.pack(">HHHB", 1, 0, len(pdu) + 1, unit_id)
    with socket.create_connection((host, port), timeout=2.0) as sock:
        sock.sendall(mbap + pdu)
        header = sock.recv(7)
        tx, proto, length, _uid = struct.unpack(">HHHB", header)
        assert tx == 1 and proto == 0
        body = sock.recv(length - 1)
        assert body[0] == 0x03
        byte_count = body[1]
        assert byte_count == count * 2
        return list(struct.unpack(f">{count}H", body[2 : 2 + byte_count]))


def test_all_eight_industry_templates_and_control_api() -> None:
    app = create_app(default_industry="automotive", enable_modbus=False)
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["service"] == "machine_simulator"
        assert set(health.json()["supported_industries"]) == set(INDUSTRY_NAMES)
        assert len(INDUSTRY_NAMES) == 8

        for industry in INDUSTRY_NAMES:
            sw = client.post("/industry/switch", json={"industry": industry})
            assert sw.status_code == 200
            data = sw.json()
            assert data["industry"] == industry
            assert len(data["machines"]) >= 3

            tel = client.get("/telemetry/latest")
            assert tel.status_code == 200
            assert tel.json()["industry"] == industry
            assert len(tel.json()["readings"]) > 0

            opc = client.get("/protocols/opcua/nodes")
            assert opc.status_code == 200
            assert any(n["node_class"] == "Variable" for n in opc.json()["nodes"])

            mqtt = client.get("/protocols/mqtt/messages")
            assert mqtt.status_code == 200
            assert len(mqtt.json()["messages"]) == len(data["machines"])

        stop = client.post("/stream/stop")
        assert stop.status_code == 200 and stop.json()["streaming"] is False
        start = client.post("/stream/start", json={"interval_seconds": 0.5})
        assert start.status_code == 200 and start.json()["streaming"] is True


def test_all_five_fault_curves_and_clear() -> None:
    engine = SimulationEngine(industry="automotive")
    baseline = engine.latest_telemetry()["machines"]["AUTO-PRESS-01"]["signals"]["vibration"]["value"]
    assert baseline is not None

    for fault in FAULT_TYPES:
        engine.clear_faults()
        info = engine.inject_fault("AUTO-PRESS-01", fault, severity=1.5)
        assert info["active"] is True
        snap = engine.latest_telemetry()["machines"]["AUTO-PRESS-01"]["signals"]

        if fault == "sensor_gap":
            vib = snap["vibration"]
            assert vib["value"] is None
            assert vib["quality"] == "bad_no_data"
            assert vib["register_raw"] == 0xFFFF
        elif fault == "sustained_breach":
            vib = snap["vibration"]
            assert vib["value"] is not None
            assert vib["value"] >= vib["critical_limit"]
            assert vib["status"] == "critical"
        elif fault == "thermal_runaway":
            temp = snap["temperature"]
            assert temp["value"] is not None
            assert temp["value"] > 54.0
        elif fault == "bearing_drift":
            vib = snap["vibration"]
            assert vib["value"] is not None
            assert vib["value"] > baseline
        elif fault == "brief_spike":
            vib = snap["vibration"]
            assert vib["value"] is not None
            assert vib["value"] > vib["warn_limit"]

    cleared = engine.clear_faults()
    assert cleared["remaining"] == 0


def test_modbus_tcp_server_fc03_and_reject_write() -> None:
    engine = SimulationEngine(industry="automotive")
    port = find_free_port()
    server = ModbusTCPServer(engine=engine, host="127.0.0.1", port=port)
    bound_port = server.start()
    try:
        regs = _read_fc03("127.0.0.1", bound_port, unit_id=1, start=0, count=4)
        assert len(regs) == 4
        expected_vib = engine.latest_telemetry()["machines"]["AUTO-PRESS-01"]["signals"]["vibration"]["register_raw"]
        assert regs[0] == expected_vib
        assert server.requests_served >= 1

        # FC06 write single register MUST be rejected with ILLEGAL FUNCTION (0x01)
        write_pdu = struct.pack(">BHH", 0x06, 0, 1234)
        write_req = struct.pack(">HHHB", 7, 0, len(write_pdu) + 1, 1) + write_pdu
        resp = handle_modbus_adu(write_req, engine.read_holding_registers)
        assert resp[7] == (0x06 | 0x80)
        assert resp[8] == 0x01
    finally:
        server.stop()


def test_fault_inject_endpoint_errors() -> None:
    app = create_app(default_industry="automotive", enable_modbus=False)
    with TestClient(app) as client:
        missing = client.post("/faults/inject", json={"asset_id": "NO-SUCH-ASSET", "fault_type": "bearing_drift"})
        assert missing.status_code == 404
        bad_fault = client.post("/faults/inject", json={"asset_id": "AUTO-PRESS-01", "fault_type": "alien_invasion"})
        assert bad_fault.status_code == 400
        ok = client.post("/faults/inject", json={"asset_id": "AUTO-PRESS-01", "fault_type": "sustained_breach"})
        assert ok.status_code == 200
        clr = client.post("/faults/clear", json={"asset_id": "AUTO-PRESS-01"})
        assert clr.status_code == 200 and clr.json()["cleared"] == 1
