"""FastAPI control plane for the standalone Kriyant Edge Gateway (:8040)."""

from __future__ import annotations

import asyncio
import contextlib
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .adapters import (
    ConnectorConfig,
    UniversalConnectorAdapter,
    create_adapter,
    list_supported_protocols,
)
from .buffer import OfflineRingBuffer
from .sync import BatchSyncWorker


class OutageRequest(BaseModel):
    active: bool


DEFAULT_SIM_ASSET_MAP: dict[str, str] = {
    "AUTO-PRESS-01": "m-press-12",
    "AUTO-CNC-12": "m-cnc-03",
    "AUTO-ROBOT-04": "m-robot-07",
    "AUTO-CONV-02": "m-conv-01",
}


def _map_asset_id(raw_asset_id: str) -> str:
    return DEFAULT_SIM_ASSET_MAP.get(raw_asset_id, raw_asset_id)


def _default_connectors(sim_url: str, modbus_host: str, modbus_port: int) -> list[ConnectorConfig]:
    return [
        ConnectorConfig(
            connector_id="conn-modbus-tcp",
            name="Hydraulic Press Modbus TCP",
            protocol="modbus_tcp",
            host=modbus_host,
            port=modbus_port,
            unit_id=1,
            asset_id="m-press-12",
            options={
                "archetype": "press",
                "simulator_asset_id": "AUTO-PRESS-01",
                "asset_id_map": DEFAULT_SIM_ASSET_MAP,
                "register_map": [
                    {"address": 0, "signal_name": "vibration_mm_s", "unit": "mm/s", "scale": 100.0},
                    {"address": 1, "signal_name": "temperature_c", "unit": "C", "scale": 10.0},
                    {"address": 2, "signal_name": "pressure_bar", "unit": "bar", "scale": 10.0},
                    {"address": 3, "signal_name": "current_a", "unit": "A", "scale": 10.0},
                ],
            },
        ),
        ConnectorConfig(
            connector_id="conn-opcua",
            name="CNC & Robotics OPC UA",
            protocol="opc_ua",
            endpoint=sim_url,
            asset_id="m-robot-07",
            options={"asset_id_map": DEFAULT_SIM_ASSET_MAP},
        ),
        ConnectorConfig(
            connector_id="conn-mqtt",
            name="IIoT Vibration MQTT Broker",
            protocol="mqtt",
            endpoint=sim_url,
            asset_id="m-conv-01",
            options={"asset_id_map": DEFAULT_SIM_ASSET_MAP},
        ),
        ConnectorConfig(
            connector_id="conn-sap-api",
            name="SAP S/4HANA OData Adapter",
            protocol="sap_api",
            endpoint=os.getenv("MOCK_ERP_URL", "http://127.0.0.1:8010"),
        ),
    ]


class GatewayRuntime:
    """In-process registry of connectors, offline SQLite buffer, and sync worker."""

    def __init__(
        self,
        gateway_id: str,
        buffer: OfflineRingBuffer,
        sync_worker: BatchSyncWorker,
        initial_connectors: list[ConnectorConfig] | None = None,
    ) -> None:
        self.gateway_id = gateway_id
        self.buffer = buffer
        self.sync_worker = sync_worker
        self._lock = threading.RLock()
        self._adapters: dict[str, UniversalConnectorAdapter] = {}
        for cfg in initial_connectors or []:
            self.register_connector(cfg)

    def register_connector(self, config: ConnectorConfig) -> dict[str, Any]:
        adapter = create_adapter(config)
        with self._lock:
            old = self._adapters.get(config.connector_id)
            if old is not None:
                old.close()
            self._adapters[config.connector_id] = adapter
        return self._serialize_connector(adapter)

    def list_connectors(self) -> list[dict[str, Any]]:
        with self._lock:
            return [self._serialize_connector(a) for a in self._adapters.values()]

    def get_adapter(self, connector_id: str) -> UniversalConnectorAdapter:
        with self._lock:
            adapter = self._adapters.get(connector_id)
            if adapter is None:
                raise KeyError(f"Connector '{connector_id}' not found")
            return adapter

    def _serialize_connector(self, adapter: UniversalConnectorAdapter) -> dict[str, Any]:
        cfg = adapter.config
        bindings = list(cfg.asset_bindings) if cfg.asset_bindings else ([cfg.asset_id] if cfg.asset_id else [])
        reported_mode = adapter._mode if adapter._mode != "offline" else (cfg.mode or "offline")
        return {
            "id": cfg.connector_id,
            "connector_id": cfg.connector_id,
            "name": cfg.name or cfg.connector_id,
            "protocol": cfg.protocol,
            "display_name": adapter.display_name,
            "host": cfg.host,
            "port": cfg.port,
            "endpoint": cfg.endpoint,
            "unit_id": cfg.unit_id,
            "asset_id": cfg.asset_id,
            "asset_bindings": bindings,
            "enabled": cfg.enabled,
            "read_only": cfg.read_only,
            "connected": adapter._connected,
            "mode": reported_mode,
            "requested_mode": cfg.mode,
            "last_error": adapter._last_error,
            "last_latency_ms": adapter._last_latency_ms,
        }

    def poll_all_into_buffer(self) -> int:
        total = 0
        with self._lock:
            adapters = [a for a in self._adapters.values() if a.config.enabled]
        for adapter in adapters:
            try:
                envelopes = adapter.poll_and_normalize()
                for env in envelopes:
                    env.asset_id = _map_asset_id(env.asset_id)
                total += self.buffer.enqueue(envelopes)
            except Exception as exc:
                adapter._connected = False
                adapter._mode = "offline"
                adapter._last_error = str(exc)
        return total

    def close(self) -> None:
        with self._lock:
            for adapter in self._adapters.values():
                adapter.close()
        self.buffer.close()


def create_app(
    gateway_id: str | None = None,
    buffer_path: str | Path | None = None,
    core_api_url: str | None = None,
    max_buffer_records: int = 50_000,
    enable_background_loop: bool | None = None,
    seed_defaults: bool | None = None,
    http_client: httpx.Client | None = None,
) -> FastAPI:
    gw_id = gateway_id or os.getenv("GATEWAY_ID", "gw-chennai-01")
    sim_url = os.getenv("SIMULATOR_URL", "http://127.0.0.1:8030")
    modbus_host = os.getenv("SIMULATOR_MODBUS_HOST", "127.0.0.1")
    modbus_port = int(os.getenv("SIMULATOR_MODBUS_PORT", "5020"))
    poll_interval = float(os.getenv("GATEWAY_POLL_SECONDS", "3.0"))
    bg_enabled = (
        enable_background_loop
        if enable_background_loop is not None
        else os.getenv("GATEWAY_DISABLE_LOOP", "0") != "1"
    )
    should_seed = (
        seed_defaults
        if seed_defaults is not None
        else os.getenv("EDGE_SEED_DEMO") == "1"
    )

    buffer = OfflineRingBuffer(db_path=buffer_path, max_records=max_buffer_records)
    sync_worker = BatchSyncWorker(
        gateway_id=gw_id,
        buffer=buffer,
        core_api_url=core_api_url,
        http_client=http_client,
    )
    runtime = GatewayRuntime(
        gateway_id=gw_id,
        buffer=buffer,
        sync_worker=sync_worker,
        initial_connectors=_default_connectors(sim_url, modbus_host, modbus_port) if should_seed else [],
    )

    async def _poll_and_sync_loop() -> None:
        while True:
            await asyncio.sleep(poll_interval)
            await asyncio.to_thread(runtime.poll_all_into_buffer)
            await asyncio.to_thread(sync_worker.flush, 5)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        task = asyncio.create_task(_poll_and_sync_loop()) if bg_enabled else None
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task
            runtime.close()

    app = FastAPI(
        title="Kriyant Edge Gateway",
        version="1.0.0",
        description="Universal industrial connector gateway with SQLite WAL offline ring-buffer and outbound HTTPS batch sync.",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.state.runtime = runtime

    @app.get("/health")
    def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "service": "edge_gateway",
            "gateway_id": gw_id,
            "outage_simulated": sync_worker.outage_simulated,
            "connector_count": len(runtime.list_connectors()),
            "supported_protocols": [p["protocol"] for p in list_supported_protocols()],
            "buffer": buffer.stats(),
        }

    @app.get("/protocols")
    def protocols() -> dict[str, Any]:
        return {"protocols": list_supported_protocols()}

    @app.get("/gateways/status")
    def gateways_status() -> dict[str, Any]:
        return {
            "gateway_id": gw_id,
            "status": "offline_buffering" if sync_worker.outage_simulated else "online",
            "sync": sync_worker.status(),
            "buffer": buffer.stats(),
            "connectors": runtime.list_connectors(),
            "safety_invariants": {
                "plc_write_forbidden": True,
                "read_only_enforced": True,
            },
        }

    @app.get("/connectors")
    def list_connectors() -> dict[str, Any]:
        return {"connectors": runtime.list_connectors()}

    @app.post("/connectors")
    def create_connector(config: ConnectorConfig) -> dict[str, Any]:
        try:
            record = runtime.register_connector(config)
            return {"status": "registered", "connector": record}
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/connectors/{connector_id}/test")
    def test_connector(connector_id: str) -> dict[str, Any]:
        try:
            adapter = runtime.get_adapter(connector_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        health_info = adapter.connect()
        return {"status": "ok" if health_info.connected else "offline", "health": health_info.model_dump()}

    @app.post("/connectors/{connector_id}/discover")
    def discover_connector(connector_id: str) -> dict[str, Any]:
        try:
            adapter = runtime.get_adapter(connector_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        assets = adapter.discover()
        serialized: list[dict[str, Any]] = []
        for a in assets:
            item = a.model_dump()
            raw_aid = item["asset_id"]
            mapped_aid = _map_asset_id(raw_aid)
            if mapped_aid != raw_aid:
                item.setdefault("metadata", {})["simulator_asset_id"] = raw_aid
                item["asset_id"] = mapped_aid
            serialized.append(item)
        return {
            "connector_id": connector_id,
            "protocol": adapter.protocol,
            "mode": adapter._mode,
            "assets": serialized,
            "discovered_assets": serialized,
        }

    @app.post("/connectors/{connector_id}/poll")
    def poll_connector(connector_id: str, buffer_records: bool = True) -> dict[str, Any]:
        try:
            adapter = runtime.get_adapter(connector_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        try:
            envelopes = adapter.poll_and_normalize()
            for env in envelopes:
                env.asset_id = _map_asset_id(env.asset_id)
        except Exception as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        buffered = buffer.enqueue(envelopes) if buffer_records else 0
        return {
            "connector_id": connector_id,
            "protocol": adapter.protocol,
            "mode": adapter._mode,
            "count": len(envelopes),
            "buffered": buffered,
            "envelopes": [e.model_dump() for e in envelopes],
        }

    @app.get("/buffer/stats")
    def buffer_stats() -> dict[str, Any]:
        return buffer.stats()

    @app.post("/simulate-outage")
    def simulate_outage(req: OutageRequest) -> dict[str, Any]:
        return sync_worker.set_outage(req.active)

    @app.post("/sync/flush")
    def sync_flush(max_batches: int = 10) -> dict[str, Any]:
        return sync_worker.flush(max_batches=max_batches)

    return app


app = create_app()
