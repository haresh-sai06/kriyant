"""Tests for Kriyant Edge Gateway (all 10 adapters, live Modbus TCP E2E, SQLite WAL buffer, outage recovery)."""

from __future__ import annotations

import json
import struct
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from edge_gateway.adapters import (
    ConnectorConfig,
    SUPPORTED_PROTOCOLS,
    TelemetryEnvelope,
    create_adapter,
)
from edge_gateway.adapters.modbus import (
    ModbusTCPAdapter,
    build_rtu_fc03_frame,
    modbus_crc16,
    parse_rtu_fc03_response,
)
from edge_gateway.buffer import OfflineRingBuffer
from edge_gateway.main import create_app
from machine_simulator.profiles import SimulationEngine
from machine_simulator.protocols import ModbusTCPServer, find_free_port


def test_all_ten_protocol_adapters_and_safety_invariant() -> None:
    assert len(SUPPORTED_PROTOCOLS) == 10
    for proto in SUPPORTED_PROTOCOLS:
        cfg = ConnectorConfig(
            connector_id=f"test-{proto}",
            name=f"Test {proto}",
            protocol=proto,  # type: ignore[arg-type]
            host="127.0.0.1",
            port=59999,  # intentionally unused port to verify graceful handling
            endpoint="http://127.0.0.1:59999",
        )
        adapter = create_adapter(cfg)
        health = adapter.connect()
        assert health.protocol == proto
        assert health.mode in ("live", "simulated", "offline", "degraded")

        discovered = adapter.discover()
        assert len(discovered) >= 1
        assert len(discovered[0].signals) >= 1

        if proto != "modbus_tcp":
            envelopes = adapter.poll_and_normalize()
            assert len(envelopes) >= 1
            for env in envelopes:
                assert env.protocol == proto
                assert env.connector_id == cfg.connector_id
        adapter.close()

        # Non-overridable safety invariant: plc_write_forbidden
        with pytest.raises(ValueError, match="plc_write_forbidden"):
            create_adapter(cfg.model_copy(update={"read_only": False}))


def test_modbus_rtu_crc16_codec() -> None:
    req = build_rtu_fc03_frame(slave_id=1, start_addr=0, count=2)
    assert len(req) == 8
    assert modbus_crc16(req[:-2]) == struct.unpack("<H", req[-2:])[0]

    body = struct.pack(">BBBHH", 1, 0x03, 4, 245, 540)
    resp = body + struct.pack("<H", modbus_crc16(body))
    assert parse_rtu_fc03_response(resp) == [245, 540]

    corrupted = resp[:-1] + bytes([resp[-1] ^ 0xFF])
    with pytest.raises(ValueError, match="CRC mismatch"):
        parse_rtu_fc03_response(corrupted)


def test_end_to_end_live_modbus_tcp_client_to_simulator() -> None:
    engine = SimulationEngine(industry="automotive")
    port = find_free_port()
    server = ModbusTCPServer(engine=engine, host="127.0.0.1", port=port)
    bound_port = server.start()
    try:
        cfg = ConnectorConfig(
            connector_id="conn-e2e-modbus",
            name="Live Press 01",
            protocol="modbus_tcp",
            host="127.0.0.1",
            port=bound_port,
            unit_id=1,
            asset_id="AUTO-PRESS-01",
            options={
                "register_map": [
                    {"address": 0, "signal_name": "vibration", "unit": "mm/s", "scale": 100.0},
                    {"address": 1, "signal_name": "temperature", "unit": "C", "scale": 10.0},
                    {"address": 2, "signal_name": "hydraulic_pressure", "unit": "bar", "scale": 10.0},
                    {"address": 3, "signal_name": "current", "unit": "A", "scale": 10.0},
                ]
            },
        )
        adapter = ModbusTCPAdapter(cfg)
        health = adapter.connect()
        assert health.connected is True
        assert health.mode == "live"

        envelopes = adapter.poll_and_normalize()
        by_sig = {e.signal_name: e for e in envelopes}
        sim_vib = engine.latest_telemetry()["machines"]["AUTO-PRESS-01"]["signals"]["vibration"]["value"]
        assert by_sig["vibration"].quality == "good"
        assert abs((by_sig["vibration"].value or 0.0) - sim_vib) < 0.02

        # Inject sustained_breach on simulator and confirm live TCP read sees critical spike
        engine.inject_fault("AUTO-PRESS-01", "sustained_breach", severity=1.5)
        breached = {e.signal_name: e for e in adapter.poll_and_normalize()}
        assert (breached["vibration"].value or 0.0) >= 9.5

        # Inject sensor_gap and confirm 0xFFFF sentinel maps to bad_no_data over TCP
        engine.clear_faults()
        engine.inject_fault("AUTO-PRESS-01", "sensor_gap", signal_name="vibration")
        gapped = {e.signal_name: e for e in adapter.poll_and_normalize()}
        assert gapped["vibration"].value is None
        assert gapped["vibration"].quality == "bad_no_data"
    finally:
        server.stop()


def test_sqlite_wal_ring_buffer_retention_and_idempotency(tmp_path: Path) -> None:
    db_file = tmp_path / "wal_buffer.db"
    buf = OfflineRingBuffer(db_path=db_file, max_records=15)
    stats = buf.stats()
    assert stats["journal_mode"].lower() == "wal"

    envelopes = [
        TelemetryEnvelope(
            asset_id="AUTO-PRESS-01",
            signal_name="vibration",
            value=2.0 + i * 0.1,
            unit="mm/s",
            protocol="modbus_tcp",
            connector_id="conn-1",
        )
        for i in range(25)
    ]
    buf.enqueue(envelopes)
    stats_after = buf.stats()
    assert stats_after["pending_records"] == 15
    assert stats_after["evicted_count"] == 10
    buf.close()

    # Reopen to confirm persistence across restart
    buf2 = OfflineRingBuffer(db_path=db_file, max_records=15)
    assert buf2.stats()["pending_records"] == 15

    # Lease twice without ack -> same idempotent batch_id
    b1, seq1, read1 = buf2.lease_batch(limit=10)
    b2, seq2, read2 = buf2.lease_batch(limit=10)
    assert b1 is not None and b1 == b2
    assert seq1 == seq2
    assert len(read1) == 10

    acked = buf2.ack_batch(b1, seq1)
    assert acked == 10
    assert buf2.stats()["pending_records"] == 5
    assert buf2.stats()["last_acked_seq"] == max(seq1)
    buf2.close()


def test_gateway_outage_buffering_retry_and_recovery_drain(tmp_path: Path) -> None:
    received_batches: list[dict] = []
    fail_mode = {"active": False}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/enterprise/ingest/batches"
        payload = json.loads(request.content.decode("utf-8"))
        if fail_mode["active"]:
            return httpx.Response(500, json={"error": "temporary core outage"})
        received_batches.append(payload)
        return httpx.Response(200, json={"accepted": len(payload["readings"]), "batch_id": payload["batch_id"]})

    mock_client = httpx.Client(transport=httpx.MockTransport(handler))
    app = create_app(
        gateway_id="gw-test-01",
        buffer_path=tmp_path / "gw.db",
        core_api_url="http://core.local:8000",
        enable_background_loop=False,
        seed_defaults=False,
        http_client=mock_client,
    )

    try:
        with TestClient(app) as client:
            assert client.get("/health").status_code == 200
            reg = client.post(
                "/connectors",
                json={
                    "connector_id": "conn-s7-test",
                    "name": "Press S7",
                    "protocol": "s7",
                    "asset_id": "AUTO-PRESS-01",
                },
            )
            assert reg.status_code == 200
            assert client.post("/connectors/conn-s7-test/test").json()["health"]["mode"] == "simulated"
            disc = client.post("/connectors/conn-s7-test/discover").json()
            assert len(disc["assets"]) == 1
            assert disc["discovered_assets"] == disc["assets"]

            # 1) Simulate WAN outage -> buffer accumulates, flush holds records
            assert client.post("/simulate-outage", json={"active": True}).json()["outage_simulated"] is True
            poll = client.post("/connectors/conn-s7-test/poll")
            assert poll.status_code == 200 and poll.json()["buffered"] >= 2
            held = client.post("/sync/flush").json()
            assert held["status"] == "buffered_outage"
            assert held["pending_records"] >= 2
            assert len(received_batches) == 0

            # 2) Clear outage but Core returns 500 -> stays buffered safely
            client.post("/simulate-outage", json={"active": False})
            fail_mode["active"] = True
            degraded = client.post("/sync/flush").json()
            assert degraded["status"] == "degraded"
            assert degraded["pending_records"] >= 2
            first_batch_id = degraded["last_batch_id"]
            assert first_batch_id

            # 3) Core recovers -> flush drains with exact same idempotent batch_id & schema
            fail_mode["active"] = False
            flushed = client.post("/sync/flush").json()
            assert flushed["status"] == "flushed"
            assert flushed["pending_records"] == 0
            assert len(received_batches) == 1
            batch = received_batches[0]
            assert batch["gateway_id"] == "gw-test-01"
            assert batch["batch_id"] == first_batch_id
            r0 = batch["readings"][0]
            for key in ("asset_id", "signal_name", "value", "unit", "timestamp", "quality", "protocol", "connector_id"):
                assert key in r0

            gw_status = client.get("/gateways/status").json()
            assert gw_status["safety_invariants"]["plc_write_forbidden"] is True
            assert gw_status["buffer"]["pending_records"] == 0
    finally:
        mock_client.close()


def test_default_connectors_match_core_seed_ids_and_discover_schema(tmp_path: Path) -> None:
    app = create_app(
        gateway_id="gw-chennai-01",
        buffer_path=tmp_path / "seed_align.db",
        enable_background_loop=False,
        seed_defaults=True,
    )
    with TestClient(app) as client:
        conns = {c["connector_id"]: c for c in client.get("/connectors").json()["connectors"]}
        assert set(conns.keys()) == {"conn-modbus-tcp", "conn-opcua", "conn-mqtt", "conn-sap-api"}
        assert conns["conn-modbus-tcp"]["asset_id"] == "m-press-12"
        assert conns["conn-opcua"]["asset_id"] == "m-robot-07"
        assert conns["conn-mqtt"]["asset_id"] == "m-conv-01"

        disc = client.post("/connectors/conn-modbus-tcp/discover").json()
        assert disc["assets"] == disc["discovered_assets"]
        assert disc["assets"][0]["asset_id"] == "m-press-12"
        sig_names = {s["signal_name"] for s in disc["assets"][0]["signals"]}
        assert {"vibration_mm_s", "temperature_c", "pressure_bar", "current_a"} <= sig_names

        # Verify simulator asset IDs transparently map to canonical seed IDs on poll
        client.post(
            "/connectors",
            json={
                "connector_id": "conn-sim-map",
                "name": "Mapped S7",
                "protocol": "s7",
                "asset_id": "AUTO-PRESS-01",
            },
        )
        polled = client.post("/connectors/conn-sim-map/poll", params={"buffer_records": False}).json()
        assert all(env["asset_id"] == "m-press-12" for env in polled["envelopes"])
        mapped_disc = client.post("/connectors/conn-sim-map/discover").json()
        assert mapped_disc["assets"][0]["asset_id"] == "m-press-12"
        assert mapped_disc["assets"][0]["metadata"]["simulator_asset_id"] == "AUTO-PRESS-01"


def test_clean_boot_zero_connectors_and_dynamic_onboarding_registration(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("EDGE_SEED_DEMO", raising=False)
    engine = SimulationEngine(industry="automotive")
    port = find_free_port()
    server = ModbusTCPServer(engine=engine, host="127.0.0.1", port=port)
    bound_port = server.start()
    try:
        app = create_app(
            gateway_id="gw-onboard-01",
            buffer_path=tmp_path / "clean_boot.db",
            enable_background_loop=False,
        )
        with TestClient(app) as client:
            # Clean boot must start with 0 pre-baked fake connectors
            assert client.get("/health").json()["connector_count"] == 0
            assert client.get("/connectors").json()["connectors"] == []

            # Register dynamically using Core onboarding payload shape (id/name/protocol/endpoint/mode/asset_bindings)
            resp = client.post(
                "/connectors",
                json={
                    "id": "conn-onboard-modbus",
                    "name": "Plant Line 1 Press PLC",
                    "protocol": "modbus_tcp",
                    "endpoint": f"modbus+tcp://127.0.0.1:{bound_port}",
                    "mode": "live",
                    "asset_bindings": ["line1-press-01"],
                },
            )
            assert resp.status_code == 200
            conn = resp.json()["connector"]
            assert conn["id"] == "conn-onboard-modbus"
            assert conn["connector_id"] == "conn-onboard-modbus"
            assert conn["host"] == "127.0.0.1"
            assert conn["port"] == bound_port
            assert conn["asset_id"] == "line1-press-01"
            assert conn["asset_bindings"] == ["line1-press-01"]
            assert conn["requested_mode"] == "live"

            # Verify it immediately connects, polls real TCP registers, and buffers them
            health = client.post("/connectors/conn-onboard-modbus/test").json()["health"]
            assert health["connected"] is True
            assert health["mode"] == "live"

            polled = client.post("/connectors/conn-onboard-modbus/poll").json()
            assert polled["mode"] == "live"
            assert polled["count"] == 4
            assert polled["buffered"] == 4
            assert all(env["asset_id"] == "line1-press-01" for env in polled["envelopes"])
            assert client.get("/buffer/stats").json()["pending_records"] == 4
    finally:
        server.stop()


def test_edge_seed_demo_env_enables_default_connectors(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("EDGE_SEED_DEMO", "1")
    app = create_app(
        gateway_id="gw-demo-01",
        buffer_path=tmp_path / "env_seed.db",
        enable_background_loop=False,
    )
    with TestClient(app) as client:
        assert client.get("/health").json()["connector_count"] == 4

