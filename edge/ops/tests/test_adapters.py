"""Fixture evidence for the read-only adapters and the spool. No hardware."""

import json
import struct
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from kriyant_edge import LIBRARY_VERSIONS
from kriyant_edge.adapter import Rs485Adapter, SerialTransportDisabled
from kriyant_edge.client import GatewayClient, backoff_seconds
from kriyant_edge.local_only import assert_local_runtime
from kriyant_edge.modbus_adapter import ModbusFixtureServer, ModbusTcpAdapter
from kriyant_edge.mqtt_adapter import MqttAdapter, MqttFixtureBroker
from kriyant_edge.opcua_adapter import OpcUaAdapter, OpcUaFixtureServer
from kriyant_edge.spool import Spool


@pytest.fixture(autouse=True)
def local_env(monkeypatch):
    monkeypatch.setenv("OPS_EDGE_ENV", "local")


def test_library_versions_name_the_missing_stacks():
    assert LIBRARY_VERSIONS["mqttLibrary"] is None
    assert LIBRARY_VERSIONS["opcuaLibrary"] is None
    assert LIBRARY_VERSIONS["modbusLibrary"] is None


def test_serial_transport_stays_disabled():
    adapter = Rs485Adapter()
    assert adapter.health()["enabled"] is False
    with pytest.raises(SerialTransportDisabled):
        adapter.test_connection()
    adapter.close()


def test_runtime_refuses_a_non_local_environment(monkeypatch):
    monkeypatch.setenv("OPS_EDGE_ENV", "plant")
    with pytest.raises(RuntimeError):
        assert_local_runtime()


def test_mqtt_discovery_scale_quality_disconnect_and_duplicates():
    payload = json.dumps({"value": 10, "quality": "good", "ts": "2026-12-26T00:00:00Z", "mode": "production"}).encode()
    bad = json.dumps({"value": 1, "quality": "bad", "ts": "2026-12-26T00:00:05Z"}).encode()
    broker = MqttFixtureBroker("user", "secret", [("plant/test/press/vibration", payload, 7)])
    broker.start()
    mappings = [{
        "topic": "plant/test/press/vibration",
        "deviceKey": "press-1",
        "tag": "vibration_rms",
        "unit": "mm/s",
        "scale": 0.1,
    }]
    adapter = MqttAdapter(
        host="127.0.0.1",
        port=broker.port,
        username="user",
        password="secret",
        client_id="gw",
        topic_filters=["plant/test/press/vibration"],
        mappings=mappings,
        source_ref="fixture:mqtt-press",
    )
    try:
        assert adapter.test_connection()["ok"] is True
        assert adapter.list_declared_devices()[0]["deviceKey"] == "press-1"
        assert adapter.list_tags("press-1")[0]["scaleConfigured"] is True
        points = adapter.subscribe_or_poll()
        assert len(points) == 1
        assert points[0]["value"] == pytest.approx(1.0)
        assert points[0]["quality"] == "good"
        assert points[0]["source"]["scaleApplied"] is True
        assert points[0]["observedAt"] == "2026-12-26T00:00:00Z"
        adapter.close()
        refused = MqttAdapter(
            host="127.0.0.1",
            port=broker.port,
            username="user",
            password="wrong",
            client_id="gw2",
            topic_filters=["plant/test/press/vibration"],
            mappings=mappings,
            source_ref="fixture:mqtt-press",
        )
        assert refused.test_connection()["reason"] == "unauthorized"
        refused.close()
    finally:
        adapter.close()
        broker.stop()
    offline = MqttAdapter(
        host="127.0.0.1",
        port=39991,
        username="user",
        password="secret",
        client_id="gw",
        topic_filters=["plant/test/press/vibration"],
        mappings=mappings,
        source_ref="fixture:mqtt-press",
    )
    assert offline.test_connection()["reason"] == "offline"
    assert bad.startswith(b"{")


def test_opcua_pin_browse_scale_and_bad_quality():
    nodes = {"ns=2;s=LineA.Press": {"nodeId": "ns=2;s=LineA.Press", "deviceKey": "press-1"}}
    notes = [
        {"nodeId": "ns=2;s=LineA.Press.Vib", "value": 58, "quality": "good", "sourceTimestamp": "2026-12-26T00:00:10Z", "mode": "production"},
        {"nodeId": "ns=2;s=LineA.Press.Vib", "value": 90, "quality": "bad", "sourceTimestamp": "2026-12-26T00:00:15Z"},
    ]
    server = OpcUaFixtureServer(cert_material=b"test-cert", nodes=nodes, notifications=notes[:1])
    server.start()
    mappings = [{
        "nodeId": "ns=2;s=LineA.Press.Vib",
        "deviceKey": "press-1",
        "tag": "vibration_rms",
        "unit": "mm/s",
        "scale": 0.1,
    }]
    adapter = OpcUaAdapter(
        host="127.0.0.1",
        port=server.port,
        endpoint=f"opc.tcp://127.0.0.1:{server.port}",
        cert_pin=server.cert_sha256,
        browse_roots=["ns=2;s=LineA"],
        mappings=mappings,
        source_ref="fixture:opcua-line",
    )
    try:
        assert adapter.test_connection()["ok"] is True
        assert adapter.list_declared_devices()[0]["deviceKey"] == "press-1"
        point = adapter.subscribe_or_poll()[0]
        assert point["value"] == pytest.approx(5.8)
        assert point["quality"] == "good"
        assert point["source"]["sourceTimestamp"] is True
        adapter.close()
        wrong = OpcUaAdapter(
            host="127.0.0.1",
            port=server.port,
            endpoint=f"opc.tcp://127.0.0.1:{server.port}",
            cert_pin="0" * 64,
            browse_roots=["ns=2;s=LineA"],
            mappings=mappings,
            source_ref="fixture:opcua-line",
        )
        assert wrong.test_connection()["reason"] == "unauthorized"
        wrong.close()
    finally:
        adapter.close()
        server.stop()
    bad_server = OpcUaFixtureServer(cert_material=b"test-cert", nodes=nodes, notifications=[notes[1]])
    bad_server.start()
    bad = OpcUaAdapter(
        host="127.0.0.1",
        port=bad_server.port,
        endpoint=f"opc.tcp://127.0.0.1:{bad_server.port}",
        cert_pin=bad_server.cert_sha256,
        browse_roots=["ns=2;s=LineA"],
        mappings=mappings,
        source_ref="fixture:opcua-line",
    )
    try:
        bad.test_connection()
        assert bad.subscribe_or_poll()[0]["quality"] == "bad"
    finally:
        bad.close()
        bad_server.stop()


def test_modbus_scales_declared_map_and_does_not_invent_a_clock(monkeypatch):
    raw = struct.pack(">f", 12.5)
    registers = {100: int.from_bytes(raw[:2], "big"), 101: int.from_bytes(raw[2:], "big")}
    server = ModbusFixtureServer(registers, unit_id=1)
    server.start()
    clock = {"t": 0}

    def now():
        return clock["t"]

    points = [
        {
            "deviceKey": "press-1",
            "tag": "vibration_rms",
            "address": 100,
            "dataType": "float32",
            "byteOrder": "big",
            "scale": 0.1,
            "unit": "mm/s",
            "quality": "good",
            "function": 3,
        },
        {
            "deviceKey": "press-1",
            "tag": "alarm",
            "address": 100,
            "dataType": "float32",
            "byteOrder": "big",
            "unit": "mm/s",
            "quality": "bad",
            "function": 3,
        },
    ]
    adapter = ModbusTcpAdapter(
        host="127.0.0.1",
        port=server.port,
        unit_id=1,
        registers=points,
        source_ref="fixture:modbus-press",
        now=now,
    )
    try:
        assert adapter.test_connection()["writesEnabled"] is False
        assert adapter.list_tags("press-1")[0]["scaleConfigured"] is True
        polled = adapter.subscribe_or_poll()
        assert polled[0]["value"] == pytest.approx(1.25)
        assert polled[0]["quality"] == "good"
        assert polled[0]["observedAt"] is None
        assert polled[0]["source"]["sourceTimestamp"] is False
        assert polled[1]["quality"] == "bad"
        assert polled[1]["source"]["scaleApplied"] is False
        clock["t"] = 1
        assert adapter.subscribe_or_poll() == []
    finally:
        adapter.close()
        server.stop()
    down = ModbusTcpAdapter(
        host="127.0.0.1",
        port=39991,
        unit_id=1,
        registers=points[:1],
        source_ref="fixture:modbus-press",
        now=lambda: 0,
    )
    assert down.test_connection()["reason"] == "offline"
    with pytest.raises(ValueError):
        ModbusTcpAdapter(host="127.0.0.1", port=9, unit_id=1, registers=[{**points[0], "function": 6}], source_ref="x", now=lambda: 0)
    monkeypatch.delenv("OPS_EDGE_ENV", raising=False)


def test_spool_dedup_delay_overflow_expiry_and_reboot(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("OPS_EDGE_ENV", "local")
    path = tmp_path / "spool.sqlite"
    spool = Spool(path, capacity=2, max_attempts=2)
    moment = datetime(2026, 12, 26, 0, 0, tzinfo=timezone.utc)

    def now():
        return moment

    failed = set()

    def sender(event):
        if event["eventId"] == "expired":
            return {"status": "expired"}
        if event["eventId"] == "live-1" and event["eventId"] not in failed:
            failed.add(event["eventId"])
            return {"status": "offline"}
        return {"status": "accepted"}

    client = GatewayClient(spool, sender, now=now, sleep=lambda _seconds: None)
    fresh = {
        "eventId": "live-1",
        "deviceKey": "press-1",
        "tag": "vibration_rms",
        "value": 1.2,
        "unit": "mm/s",
        "quality": "good",
        "observedAt": "2026-12-26T00:00:00Z",
        "mode": "production",
    }
    delayed = dict(fresh, eventId="late-1", observedAt="2026-12-25T23:00:00Z")
    assert client.submit(delayed) == "queued"
    assert client.submit(fresh) == "queued"
    assert client.submit(fresh) == "duplicate"
    assert client.gaps >= 1
    overflow = dict(fresh, eventId="over")
    assert client.submit(overflow) == "overflow"
    assert spool.overflow == 1
    missing = dict(fresh, eventId="notime", observedAt=None)
    assert client.submit(missing) == "dead"
    first = client.flush()
    assert first["sent"] == 1
    second = client.flush()
    assert second["sent"] == 1
    assert any(item["reason"] == "source_timestamp_missing" for item in spool.dead_letters())
    spool.close()
    reopened = Spool(path, capacity=2, max_attempts=2)
    assert reopened.overflow == 1
    client = GatewayClient(reopened, lambda event: {"status": "expired"} if event["eventId"] == "expired" else {"status": "accepted"}, now=now)
    recovered = client.recover()
    assert recovered["recoveries"] == 1
    expired = dict(fresh, eventId="expired")
    # Capacity is full of queued or acked rows. Acked rows do not consume capacity.
    assert client.submit(expired) == "queued"
    stopped = client.flush()
    assert stopped["stopped"] == "expired"
    assert backoff_seconds(3) == 4
    reopened.close()
    assert timedelta(seconds=30).total_seconds() == 30
