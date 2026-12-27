"""FastAPI control plane for the standalone Kriyant Machine Simulator (:8030)."""

from __future__ import annotations

import asyncio
import contextlib
import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .profiles import FAULT_TYPES, INDUSTRY_NAMES, SimulationEngine
from .protocols import ModbusTCPServer


class FaultInjectRequest(BaseModel):
    asset_id: str
    fault_type: str = Field(..., description=f"One of: {', '.join(FAULT_TYPES)}")
    signal_name: str | None = None
    severity: float = Field(default=1.0, ge=0.2, le=5.0)
    duration_seconds: float | None = Field(default=None, ge=1.0, le=3600.0)


class FaultClearRequest(BaseModel):
    asset_id: str | None = None
    fault_type: str | None = None


class IndustrySwitchRequest(BaseModel):
    industry: str = Field(..., description=f"One of: {', '.join(INDUSTRY_NAMES)}")


class StreamControlRequest(BaseModel):
    interval_seconds: float | None = Field(default=None, ge=0.1, le=30.0)


def create_app(
    default_industry: str | None = None,
    modbus_host: str | None = None,
    modbus_port: int | None = None,
    enable_modbus: bool = True,
) -> FastAPI:
    industry = default_industry or os.getenv("SIMULATOR_INDUSTRY", "automotive")
    mb_host = modbus_host or os.getenv("MODBUS_HOST", "127.0.0.1")
    mb_port = modbus_port if modbus_port is not None else int(os.getenv("MODBUS_PORT", "5020"))
    tick_interval = float(os.getenv("SIMULATOR_TICK_SECONDS", "1.0"))

    engine = SimulationEngine(industry=industry)
    modbus_server = ModbusTCPServer(engine=engine, host=mb_host, port=mb_port) if enable_modbus else None

    async def _ticker() -> None:
        while True:
            await asyncio.sleep(tick_interval)
            if engine.streaming:
                engine.step()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if modbus_server is not None:
            try:
                modbus_server.start()
            except Exception as exc:
                # If default 5020 is already bound in dev, report honestly in /health
                app.state.modbus_error = str(exc)
        task = asyncio.create_task(_ticker())
        try:
            yield
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
            if modbus_server is not None:
                modbus_server.stop()

    app = FastAPI(
        title="Kriyant Machine Simulator",
        version="1.0.0",
        description="Standalone multi-protocol industrial machine simulator (Modbus TCP + OPC UA + MQTT + REST).",
        lifespan=lifespan,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.state.engine = engine
    app.state.modbus_server = modbus_server
    app.state.modbus_error = None

    @app.get("/health")
    def health() -> dict[str, Any]:
        mb_running = bool(modbus_server and modbus_server.is_running)
        mb_port_actual = modbus_server.bound_port if mb_running and modbus_server else None
        return {
            "status": "ok",
            "service": "machine_simulator",
            "industry": engine.industry,
            "streaming": engine.streaming,
            "tick": engine.tick,
            "machine_count": len(engine.list_machines()),
            "active_faults": engine.active_faults(),
            "modbus_tcp": {
                "enabled": enable_modbus,
                "running": mb_running,
                "host": mb_host,
                "port": mb_port_actual,
                "requests_served": modbus_server.requests_served if modbus_server else 0,
                "error": app.state.modbus_error,
            },
            "supported_industries": list(INDUSTRY_NAMES),
            "supported_faults": list(FAULT_TYPES),
        }

    @app.get("/machines")
    def machines() -> dict[str, Any]:
        return {
            "industry": engine.industry,
            "machines": engine.list_machines(),
            "modbus_tcp": {
                "host": mb_host,
                "port": modbus_server.bound_port if modbus_server and modbus_server.is_running else None,
            },
        }

    @app.get("/telemetry/latest")
    def telemetry_latest() -> dict[str, Any]:
        return engine.latest_telemetry()

    @app.get("/protocols/opcua/nodes")
    def opcua_nodes() -> dict[str, Any]:
        return {
            "endpoint": f"opc.tcp://{mb_host}:4840/kriyant/simulator",
            "mode": "virtual_http_bridge",
            "nodes": engine.get_opcua_nodes(),
        }

    @app.get("/protocols/mqtt/messages")
    def mqtt_messages() -> dict[str, Any]:
        return {
            "broker": f"mqtt://{mb_host}:1883",
            "mode": "virtual_http_bridge",
            "messages": engine.get_mqtt_messages(),
        }

    @app.post("/faults/inject")
    def inject_fault(req: FaultInjectRequest) -> dict[str, Any]:
        try:
            result = engine.inject_fault(
                asset_id=req.asset_id,
                fault_type=req.fault_type,
                signal_name=req.signal_name,
                severity=req.severity,
                duration_seconds=req.duration_seconds,
            )
            return {"status": "injected", "fault": result, "active_faults": engine.active_faults()}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/faults/clear")
    def clear_faults(req: FaultClearRequest | None = None) -> dict[str, Any]:
        asset_id = req.asset_id if req else None
        fault_type = req.fault_type if req else None
        result = engine.clear_faults(asset_id=asset_id, fault_type=fault_type)
        return {"status": "cleared", **result, "active_faults": engine.active_faults()}

    @app.post("/industry/switch")
    def switch_industry(req: IndustrySwitchRequest) -> dict[str, Any]:
        try:
            new_machines = engine.switch_industry(req.industry)
            return {
                "status": "switched",
                "industry": engine.industry,
                "machines": new_machines,
            }
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/stream/start")
    def stream_start(req: StreamControlRequest | None = None) -> dict[str, Any]:
        return engine.start_stream(interval_seconds=req.interval_seconds if req else None)

    @app.post("/stream/stop")
    def stream_stop() -> dict[str, Any]:
        return engine.stop_stream()

    return app


app = create_app()
