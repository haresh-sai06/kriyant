"""Industry machine profiles and deterministic/stochastic physics simulation engine."""

from __future__ import annotations

import math
import random
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any


INDUSTRY_NAMES = (
    "automotive",
    "pharmaceutical",
    "textile",
    "food_processing",
    "electronics",
    "steel",
    "energy",
    "warehousing",
)

FAULT_TYPES = (
    "bearing_drift",
    "thermal_runaway",
    "brief_spike",
    "sustained_breach",
    "sensor_gap",
)


@dataclass
class SignalSpec:
    name: str
    unit: str
    baseline: float
    noise: float
    warn_limit: float
    critical_limit: float
    scale: int = 100  # fixed-point multiplier for Modbus 16-bit holding registers
    min_val: float = 0.0
    max_val: float = 1000.0
    direction: str = "high"  # "high" or "low" breach


@dataclass
class MachineProfile:
    asset_id: str
    name: str
    archetype: str
    industry: str
    line_id: str
    protocol: str
    unit_id: int
    register_base: int
    signals: list[SignalSpec]


@dataclass
class ActiveFault:
    asset_id: str
    fault_type: str
    signal_name: str | None
    severity: float
    started_at: float
    duration_seconds: float | None = None

    def elapsed(self, now: float) -> float:
        return max(0.0, now - self.started_at)

    def is_expired(self, now: float) -> bool:
        if self.duration_seconds is None:
            return False
        return self.elapsed(now) >= self.duration_seconds


def _sig(
    name: str,
    unit: str,
    baseline: float,
    noise: float,
    warn: float,
    crit: float,
    scale: int = 100,
    min_val: float = 0.0,
    max_val: float = 1000.0,
    direction: str = "high",
) -> SignalSpec:
    return SignalSpec(
        name=name,
        unit=unit,
        baseline=baseline,
        noise=noise,
        warn_limit=warn,
        critical_limit=crit,
        scale=scale,
        min_val=min_val,
        max_val=max_val,
        direction=direction,
    )


def _build_templates() -> dict[str, list[MachineProfile]]:
    return {
        "automotive": [
            MachineProfile(
                asset_id="AUTO-PRESS-01",
                name="Stamping Press 01",
                archetype="press",
                industry="automotive",
                line_id="LINE-ST-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("vibration", "mm/s", 2.4, 0.18, 6.0, 9.5, scale=100, max_val=50.0),
                    _sig("temperature", "C", 54.0, 0.8, 78.0, 92.0, scale=10, max_val=200.0),
                    _sig("hydraulic_pressure", "bar", 182.0, 2.5, 220.0, 245.0, scale=10, max_val=350.0),
                    _sig("current", "A", 42.0, 1.2, 62.0, 75.0, scale=10, max_val=150.0),
                ],
            ),
            MachineProfile(
                asset_id="AUTO-CNC-12",
                name="CNC Machining Center 12",
                archetype="cnc",
                industry="automotive",
                line_id="LINE-MC-02",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("vibration", "mm/s", 1.9, 0.15, 4.5, 7.5, scale=100, max_val=50.0),
                    _sig("spindle_temp", "C", 48.0, 0.7, 72.0, 88.0, scale=10, max_val=200.0),
                    _sig("spindle_rpm", "rpm", 4200.0, 45.0, 5600.0, 6200.0, scale=1, max_val=12000.0),
                    _sig("power_kw", "kW", 18.5, 0.6, 28.0, 34.0, scale=10, max_val=100.0),
                ],
            ),
            MachineProfile(
                asset_id="AUTO-ROBOT-04",
                name="Weld Robot Arm 04",
                archetype="robot",
                industry="automotive",
                line_id="LINE-WB-01",
                protocol="opc_ua",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("vibration", "mm/s", 1.2, 0.1, 3.8, 6.2, scale=100, max_val=40.0),
                    _sig("motor_temp", "C", 46.0, 0.6, 70.0, 84.0, scale=10, max_val=180.0),
                    _sig("weld_current", "A", 145.0, 4.0, 185.0, 210.0, scale=10, max_val=400.0),
                    _sig("cycle_time", "s", 14.2, 0.25, 18.0, 22.0, scale=100, max_val=60.0),
                ],
            ),
            MachineProfile(
                asset_id="AUTO-CONV-02",
                name="Chassis Transfer Conveyor 02",
                archetype="conveyor",
                industry="automotive",
                line_id="LINE-AS-01",
                protocol="mqtt",
                unit_id=1,
                register_base=30,
                signals=[
                    _sig("belt_speed", "m/min", 12.5, 0.2, 16.0, 18.5, scale=100, max_val=40.0),
                    _sig("bearing_temp", "C", 41.0, 0.5, 65.0, 80.0, scale=10, max_val=150.0),
                    _sig("vibration", "mm/s", 1.5, 0.12, 4.2, 6.8, scale=100, max_val=40.0),
                    _sig("motor_current", "A", 11.2, 0.4, 18.0, 22.5, scale=100, max_val=60.0),
                ],
            ),
        ],
        "pharmaceutical": [
            MachineProfile(
                asset_id="PHARM-REACT-01",
                name="Bioreactor Vessel 01",
                archetype="reactor",
                industry="pharmaceutical",
                line_id="LINE-BIO-01",
                protocol="opc_ua",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("temperature", "C", 37.0, 0.12, 38.5, 40.0, scale=100, max_val=120.0),
                    _sig("pressure", "bar", 1.8, 0.05, 2.8, 3.5, scale=100, max_val=15.0),
                    _sig("ph_level", "pH", 7.1, 0.04, 7.6, 8.2, scale=100, min_val=1.0, max_val=14.0),
                    _sig("agitator_rpm", "rpm", 180.0, 2.0, 240.0, 280.0, scale=10, max_val=600.0),
                ],
            ),
            MachineProfile(
                asset_id="PHARM-TAB-02",
                name="Tablet Compression Press 02",
                archetype="press",
                industry="pharmaceutical",
                line_id="LINE-TAB-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("compression_force", "kN", 24.5, 0.4, 30.0, 35.0, scale=100, max_val=80.0),
                    _sig("vibration", "mm/s", 1.4, 0.1, 3.6, 5.8, scale=100, max_val=40.0),
                    _sig("temperature", "C", 31.0, 0.3, 42.0, 50.0, scale=10, max_val=120.0),
                    _sig("humidity", "%RH", 38.0, 0.8, 52.0, 62.0, scale=10, max_val=100.0),
                ],
            ),
            MachineProfile(
                asset_id="PHARM-CONV-03",
                name="Blister Packaging Line 03",
                archetype="conveyor",
                industry="pharmaceutical",
                line_id="LINE-PKG-01",
                protocol="mqtt",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("belt_speed", "m/min", 18.0, 0.2, 22.0, 25.0, scale=100, max_val=60.0),
                    _sig("sealer_temp", "C", 132.0, 1.0, 148.0, 160.0, scale=10, max_val=250.0),
                    _sig("vibration", "mm/s", 1.1, 0.08, 3.2, 5.0, scale=100, max_val=30.0),
                    _sig("reject_rate", "%", 0.3, 0.08, 1.5, 3.0, scale=100, max_val=100.0),
                ],
            ),
        ],
        "textile": [
            MachineProfile(
                asset_id="TEX-LOOM-01",
                name="Air-Jet Loom 01",
                archetype="loom",
                industry="textile",
                line_id="LINE-WV-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("vibration", "mm/s", 3.1, 0.22, 6.8, 9.8, scale=100, max_val=50.0),
                    _sig("air_pressure", "bar", 5.8, 0.12, 7.2, 8.2, scale=100, max_val=16.0),
                    _sig("motor_temp", "C", 52.0, 0.7, 74.0, 88.0, scale=10, max_val=180.0),
                    _sig("warp_tension", "N", 44.0, 1.1, 58.0, 68.0, scale=10, max_val=150.0),
                ],
            ),
            MachineProfile(
                asset_id="TEX-LOOM-02",
                name="Rapier Loom 02",
                archetype="loom",
                industry="textile",
                line_id="LINE-WV-01",
                protocol="opc_ua",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("vibration", "mm/s", 2.8, 0.2, 6.2, 9.0, scale=100, max_val=50.0),
                    _sig("humidity", "%RH", 62.0, 1.0, 74.0, 82.0, scale=10, max_val=100.0),
                    _sig("motor_temp", "C", 49.0, 0.6, 72.0, 86.0, scale=10, max_val=180.0),
                    _sig("rpm", "rpm", 620.0, 8.0, 740.0, 820.0, scale=1, max_val=2000.0),
                ],
            ),
            MachineProfile(
                asset_id="TEX-CONV-01",
                name="Fabric Inspection Conveyor 01",
                archetype="conveyor",
                industry="textile",
                line_id="LINE-FN-01",
                protocol="mqtt",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("belt_speed", "m/min", 22.0, 0.3, 28.0, 32.0, scale=100, max_val=60.0),
                    _sig("bearing_temp", "C", 40.0, 0.5, 62.0, 76.0, scale=10, max_val=150.0),
                    _sig("vibration", "mm/s", 1.3, 0.1, 3.8, 6.0, scale=100, max_val=40.0),
                    _sig("tension", "N", 18.0, 0.4, 26.0, 32.0, scale=100, max_val=80.0),
                ],
            ),
        ],
        "food_processing": [
            MachineProfile(
                asset_id="FOOD-REACT-01",
                name="Pasteurizer Vat 01",
                archetype="reactor",
                industry="food_processing",
                line_id="LINE-PST-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("temperature", "C", 72.5, 0.3, 78.0, 84.0, scale=10, max_val=150.0),
                    _sig("flow_rate", "L/min", 110.0, 2.0, 140.0, 160.0, scale=10, max_val=300.0),
                    _sig("pressure", "bar", 2.4, 0.08, 3.5, 4.4, scale=100, max_val=15.0),
                    _sig("vibration", "mm/s", 1.3, 0.1, 3.8, 6.0, scale=100, max_val=40.0),
                ],
            ),
            MachineProfile(
                asset_id="FOOD-CONV-02",
                name="Bottling Conveyor 02",
                archetype="conveyor",
                industry="food_processing",
                line_id="LINE-BOT-01",
                protocol="mqtt",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("belt_speed", "m/min", 30.0, 0.4, 36.0, 42.0, scale=100, max_val=80.0),
                    _sig("motor_temp", "C", 43.0, 0.5, 66.0, 78.0, scale=10, max_val=150.0),
                    _sig("vibration", "mm/s", 1.6, 0.12, 4.2, 6.5, scale=100, max_val=40.0),
                    _sig("current", "A", 9.8, 0.3, 15.0, 19.0, scale=100, max_val=60.0),
                ],
            ),
            MachineProfile(
                asset_id="FOOD-OVEN-01",
                name="Continuous Baking Furnace 01",
                archetype="furnace",
                industry="food_processing",
                line_id="LINE-BAK-01",
                protocol="opc_ua",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("temperature", "C", 195.0, 1.5, 215.0, 230.0, scale=10, max_val=350.0),
                    _sig("humidity", "%RH", 24.0, 0.7, 36.0, 45.0, scale=10, max_val=100.0),
                    _sig("belt_speed", "m/min", 6.2, 0.1, 8.5, 10.5, scale=100, max_val=30.0),
                    _sig("power_kw", "kW", 64.0, 1.5, 82.0, 95.0, scale=10, max_val=200.0),
                ],
            ),
        ],
        "electronics": [
            MachineProfile(
                asset_id="ELEC-ROBOT-01",
                name="SMT Pick-and-Place 01",
                archetype="robot",
                industry="electronics",
                line_id="LINE-SMT-01",
                protocol="opc_ua",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("vibration", "mm/s", 0.65, 0.05, 1.8, 3.0, scale=100, max_val=25.0),
                    _sig("head_temp", "C", 36.0, 0.4, 52.0, 62.0, scale=10, max_val=120.0),
                    _sig("vacuum_kpa", "kPa", 68.0, 1.0, 82.0, 90.0, scale=10, max_val=110.0),
                    _sig("cycle_time", "s", 1.8, 0.04, 2.5, 3.2, scale=100, max_val=20.0),
                ],
            ),
            MachineProfile(
                asset_id="ELEC-FURN-01",
                name="Reflow Oven 01",
                archetype="furnace",
                industry="electronics",
                line_id="LINE-SMT-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("temperature", "C", 242.0, 1.2, 258.0, 270.0, scale=10, max_val=380.0),
                    _sig("nitrogen_ppm", "ppm", 45.0, 2.0, 90.0, 140.0, scale=10, max_val=500.0),
                    _sig("belt_speed", "m/min", 1.2, 0.03, 1.8, 2.3, scale=100, max_val=10.0),
                    _sig("power_kw", "kW", 22.0, 0.5, 30.0, 36.0, scale=10, max_val=100.0),
                ],
            ),
            MachineProfile(
                asset_id="ELEC-CNC-02",
                name="PCB Routing CNC 02",
                archetype="cnc",
                industry="electronics",
                line_id="LINE-PCB-02",
                protocol="mqtt",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("vibration", "mm/s", 0.9, 0.07, 2.6, 4.2, scale=100, max_val=30.0),
                    _sig("spindle_temp", "C", 42.0, 0.5, 64.0, 76.0, scale=10, max_val=160.0),
                    _sig("spindle_rpm", "rpm", 18000.0, 120.0, 22000.0, 25000.0, scale=1, max_val=40000.0),
                    _sig("current", "A", 8.5, 0.3, 14.0, 18.0, scale=100, max_val=50.0),
                ],
            ),
        ],
        "steel": [
            MachineProfile(
                asset_id="STL-FURN-01",
                name="Electric Arc Furnace 01",
                archetype="furnace",
                industry="steel",
                line_id="LINE-MLT-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("temperature", "C", 1580.0, 8.0, 1660.0, 1720.0, scale=1, max_val=2000.0),
                    _sig("power_mw", "MW", 48.0, 1.2, 62.0, 72.0, scale=10, max_val=150.0),
                    _sig("cooling_temp", "C", 42.0, 0.7, 62.0, 76.0, scale=10, max_val=140.0),
                    _sig("vibration", "mm/s", 3.5, 0.25, 7.2, 10.5, scale=100, max_val=50.0),
                ],
            ),
            MachineProfile(
                asset_id="STL-PRESS-02",
                name="Rolling Mill Stand 02",
                archetype="press",
                industry="steel",
                line_id="LINE-ROL-01",
                protocol="opc_ua",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("vibration", "mm/s", 3.8, 0.28, 7.8, 11.2, scale=100, max_val=50.0),
                    _sig("bearing_temp", "C", 64.0, 1.0, 86.0, 102.0, scale=10, max_val=200.0),
                    _sig("roll_force", "kN", 1420.0, 22.0, 1750.0, 1950.0, scale=1, max_val=3000.0),
                    _sig("current", "A", 320.0, 6.0, 410.0, 460.0, scale=1, max_val=800.0),
                ],
            ),
            MachineProfile(
                asset_id="STL-CONV-01",
                name="Runout Roller Table 01",
                archetype="conveyor",
                industry="steel",
                line_id="LINE-ROL-01",
                protocol="mqtt",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("belt_speed", "m/min", 48.0, 0.8, 60.0, 68.0, scale=10, max_val=120.0),
                    _sig("bearing_temp", "C", 58.0, 0.8, 82.0, 96.0, scale=10, max_val=180.0),
                    _sig("vibration", "mm/s", 2.9, 0.2, 6.5, 9.5, scale=100, max_val=50.0),
                    _sig("motor_current", "A", 38.0, 1.0, 52.0, 64.0, scale=10, max_val=150.0),
                ],
            ),
        ],
        "energy": [
            MachineProfile(
                asset_id="ENG-TURB-01",
                name="Gas Turbine Generator 01",
                archetype="turbine",
                industry="energy",
                line_id="LINE-GEN-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("vibration", "mm/s", 2.2, 0.16, 5.2, 8.2, scale=100, max_val=50.0),
                    _sig("exhaust_temp", "C", 525.0, 3.0, 575.0, 610.0, scale=1, max_val=900.0),
                    _sig("shaft_rpm", "rpm", 3000.0, 12.0, 3120.0, 3220.0, scale=1, max_val=5000.0),
                    _sig("output_mw", "MW", 36.5, 0.8, 44.0, 48.0, scale=10, max_val=100.0),
                ],
            ),
            MachineProfile(
                asset_id="ENG-TURB-02",
                name="Steam Turbine 02",
                archetype="turbine",
                industry="energy",
                line_id="LINE-GEN-02",
                protocol="opc_ua",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("vibration", "mm/s", 1.9, 0.14, 4.8, 7.5, scale=100, max_val=50.0),
                    _sig("bearing_temp", "C", 68.0, 0.9, 88.0, 104.0, scale=10, max_val=180.0),
                    _sig("steam_pressure", "bar", 42.0, 0.6, 52.0, 58.0, scale=10, max_val=100.0),
                    _sig("output_mw", "MW", 28.0, 0.6, 35.0, 40.0, scale=10, max_val=100.0),
                ],
            ),
            MachineProfile(
                asset_id="ENG-CONV-01",
                name="Fuel Feed System 01",
                archetype="conveyor",
                industry="energy",
                line_id="LINE-AUX-01",
                protocol="mqtt",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("flow_rate", "m3/h", 142.0, 2.5, 175.0, 198.0, scale=10, max_val=400.0),
                    _sig("pressure", "bar", 12.4, 0.2, 16.0, 18.5, scale=100, max_val=40.0),
                    _sig("vibration", "mm/s", 1.5, 0.1, 4.0, 6.5, scale=100, max_val=40.0),
                    _sig("motor_temp", "C", 45.0, 0.6, 68.0, 82.0, scale=10, max_val=160.0),
                ],
            ),
        ],
        "warehousing": [
            MachineProfile(
                asset_id="WHS-RACK-01",
                name="AS/RS Crane Rack 01",
                archetype="rack",
                industry="warehousing",
                line_id="LINE-ASRS-01",
                protocol="modbus_tcp",
                unit_id=1,
                register_base=0,
                signals=[
                    _sig("vibration", "mm/s", 1.4, 0.1, 3.8, 6.2, scale=100, max_val=40.0),
                    _sig("motor_temp", "C", 44.0, 0.6, 66.0, 78.0, scale=10, max_val=160.0),
                    _sig("load_kg", "kg", 620.0, 15.0, 850.0, 960.0, scale=1, max_val=2000.0),
                    _sig("cycle_time", "s", 22.0, 0.5, 29.0, 35.0, scale=10, max_val=100.0),
                ],
            ),
            MachineProfile(
                asset_id="WHS-CONV-02",
                name="Cross-Belt Sorter 02",
                archetype="conveyor",
                industry="warehousing",
                line_id="LINE-SRT-01",
                protocol="mqtt",
                unit_id=1,
                register_base=10,
                signals=[
                    _sig("belt_speed", "m/min", 72.0, 1.0, 88.0, 98.0, scale=10, max_val=150.0),
                    _sig("bearing_temp", "C", 42.0, 0.5, 64.0, 76.0, scale=10, max_val=150.0),
                    _sig("vibration", "mm/s", 1.7, 0.12, 4.4, 6.8, scale=100, max_val=40.0),
                    _sig("current", "A", 16.5, 0.5, 24.0, 29.0, scale=100, max_val=80.0),
                ],
            ),
            MachineProfile(
                asset_id="WHS-ROBOT-01",
                name="Palletizing Robot 01",
                archetype="robot",
                industry="warehousing",
                line_id="LINE-PAL-01",
                protocol="opc_ua",
                unit_id=1,
                register_base=20,
                signals=[
                    _sig("vibration", "mm/s", 1.1, 0.08, 3.2, 5.4, scale=100, max_val=40.0),
                    _sig("motor_temp", "C", 41.0, 0.5, 64.0, 78.0, scale=10, max_val=160.0),
                    _sig("torque_nm", "Nm", 125.0, 3.0, 165.0, 190.0, scale=10, max_val=400.0),
                    _sig("cycle_time", "s", 9.8, 0.2, 13.0, 16.0, scale=100, max_val=50.0),
                ],
            ),
        ],
    }


INDUSTRY_TEMPLATES: dict[str, list[MachineProfile]] = _build_templates()


class SimulationEngine:
    """Thread-safe physics & fault injection engine shared by REST, Modbus TCP, OPC UA, and MQTT."""

    def __init__(self, industry: str = "automotive", seed: int = 42) -> None:
        if industry not in INDUSTRY_TEMPLATES:
            raise ValueError(f"Unsupported industry '{industry}'. Choose from: {', '.join(INDUSTRY_NAMES)}")
        self._lock = threading.RLock()
        self._rng = random.Random(seed)
        self._industry = industry
        self._machines: list[MachineProfile] = [m for m in INDUSTRY_TEMPLATES[industry]]
        self._faults: dict[tuple[str, str], ActiveFault] = {}
        self._tick: int = 0
        self._streaming: bool = True
        self._sample_interval_s: float = 1.0
        self._latest: dict[str, dict[str, Any]] = {}
        self._register_map: dict[int, int] = {}
        self._last_step_at: float = time.monotonic()
        self._step_locked(now=self._last_step_at)

    @property
    def industry(self) -> str:
        with self._lock:
            return self._industry

    @property
    def streaming(self) -> bool:
        with self._lock:
            return self._streaming

    @property
    def tick(self) -> int:
        with self._lock:
            return self._tick

    def start_stream(self, interval_seconds: float | None = None) -> dict[str, Any]:
        with self._lock:
            if interval_seconds is not None:
                self._sample_interval_s = max(0.1, min(30.0, float(interval_seconds)))
            self._streaming = True
            return {"streaming": True, "sample_interval_s": self._sample_interval_s}

    def stop_stream(self) -> dict[str, Any]:
        with self._lock:
            self._streaming = False
            return {"streaming": False, "sample_interval_s": self._sample_interval_s}

    def switch_industry(self, industry: str) -> list[dict[str, Any]]:
        key = industry.strip().lower()
        if key not in INDUSTRY_TEMPLATES:
            raise ValueError(f"Unsupported industry '{industry}'. Choose from: {', '.join(INDUSTRY_NAMES)}")
        with self._lock:
            self._industry = key
            self._machines = [m for m in INDUSTRY_TEMPLATES[key]]
            self._faults.clear()
            self._latest.clear()
            self._register_map.clear()
            self._step_locked(now=time.monotonic())
            return self.list_machines()

    def list_machines(self) -> list[dict[str, Any]]:
        with self._lock:
            out: list[dict[str, Any]] = []
            for m in self._machines:
                active = [
                    {
                        "fault_type": f.fault_type,
                        "signal_name": f.signal_name,
                        "severity": f.severity,
                    }
                    for (aid, _), f in self._faults.items()
                    if aid == m.asset_id
                ]
                out.append(
                    {
                        "asset_id": m.asset_id,
                        "name": m.name,
                        "archetype": m.archetype,
                        "industry": m.industry,
                        "line_id": m.line_id,
                        "protocol": m.protocol,
                        "unit_id": m.unit_id,
                        "register_base": m.register_base,
                        "active_faults": active,
                        "signals": [
                            {
                                "name": s.name,
                                "unit": s.unit,
                                "baseline": s.baseline,
                                "warn_limit": s.warn_limit,
                                "critical_limit": s.critical_limit,
                                "scale": s.scale,
                                "register_addr": m.register_base + idx,
                            }
                            for idx, s in enumerate(m.signals)
                        ],
                    }
                )
            return out

    def get_machine_profiles(self) -> list[MachineProfile]:
        with self._lock:
            return list(self._machines)

    def inject_fault(
        self,
        asset_id: str,
        fault_type: str,
        signal_name: str | None = None,
        severity: float = 1.0,
        duration_seconds: float | None = None,
    ) -> dict[str, Any]:
        ft = fault_type.strip().lower()
        if ft not in FAULT_TYPES:
            raise ValueError(f"Unsupported fault_type '{fault_type}'. Choose from: {', '.join(FAULT_TYPES)}")
        with self._lock:
            machine = next((m for m in self._machines if m.asset_id == asset_id), None)
            if machine is None:
                raise KeyError(f"Unknown asset_id '{asset_id}' in industry '{self._industry}'")
            target_sig = signal_name
            if target_sig is None:
                if ft == "thermal_runaway":
                    target_sig = next(
                        (s.name for s in machine.signals if "temp" in s.name),
                        machine.signals[0].name,
                    )
                else:
                    target_sig = next(
                        (s.name for s in machine.signals if "vibration" in s.name),
                        machine.signals[0].name,
                    )
            fault = ActiveFault(
                asset_id=asset_id,
                fault_type=ft,
                signal_name=target_sig,
                severity=max(0.2, min(5.0, float(severity))),
                started_at=time.monotonic(),
                duration_seconds=duration_seconds,
            )
            self._faults[(asset_id, ft)] = fault
            self._step_locked(now=fault.started_at + 1.0)
            return {
                "asset_id": asset_id,
                "fault_type": ft,
                "signal_name": target_sig,
                "severity": fault.severity,
                "duration_seconds": duration_seconds,
                "active": True,
            }

    def clear_faults(self, asset_id: str | None = None, fault_type: str | None = None) -> dict[str, Any]:
        with self._lock:
            removed = 0
            keys = list(self._faults.keys())
            for key in keys:
                aid, ft = key
                if asset_id is not None and aid != asset_id:
                    continue
                if fault_type is not None and ft != fault_type:
                    continue
                del self._faults[key]
                removed += 1
            self._step_locked(now=time.monotonic())
            return {"cleared": removed, "remaining": len(self._faults)}

    def active_faults(self) -> list[dict[str, Any]]:
        now = time.monotonic()
        with self._lock:
            return [
                {
                    "asset_id": f.asset_id,
                    "fault_type": f.fault_type,
                    "signal_name": f.signal_name,
                    "severity": f.severity,
                    "elapsed_seconds": round(f.elapsed(now), 2),
                    "duration_seconds": f.duration_seconds,
                }
                for f in self._faults.values()
            ]

    def step(self) -> dict[str, Any]:
        with self._lock:
            self._step_locked(now=time.monotonic())
            return self.latest_telemetry()

    def _apply_fault(self, spec: SignalSpec, value: float, fault: ActiveFault, now: float) -> tuple[float, str]:
        if fault.signal_name and fault.signal_name != spec.name:
            return value, "good"
        elapsed = fault.elapsed(now)
        sev = fault.severity
        span = max(0.5, spec.critical_limit - spec.baseline)

        if fault.fault_type == "sensor_gap":
            return value, "bad_no_data"
        if fault.fault_type == "bearing_drift":
            # Smooth accelerating drift over ~60s toward and past warn/critical limits
            drift = span * 0.45 * sev * (1.0 - math.exp(-elapsed / 25.0)) + 0.025 * span * sev * min(elapsed, 90.0)
            return value + drift, "good"
        if fault.fault_type == "thermal_runaway":
            # Exponential runaway climbing steeply past critical limit
            ramp = span * 0.35 * sev * (math.exp(min(elapsed, 40.0) / 18.0) - 1.0)
            return value + max(span * 0.25 * sev, ramp), "uncertain" if ramp > span else "good"
        if fault.fault_type == "brief_spike":
            # Pulse wave: sharp spike during first 4 seconds of every 20s window
            phase = elapsed % 20.0
            if phase < 4.0:
                return value + span * 1.15 * sev, "good"
            return value, "good"
        if fault.fault_type == "sustained_breach":
            return spec.critical_limit + span * 0.18 * sev + self._rng.uniform(-spec.noise, spec.noise), "good"
        return value, "good"

    def _step_locked(self, now: float) -> None:
        self._tick += 1
        self._last_step_at = now
        ts = datetime.now(timezone.utc).isoformat()

        # Drop expired faults
        expired = [k for k, f in self._faults.items() if f.is_expired(now)]
        for k in expired:
            del self._faults[k]

        snapshot: dict[str, dict[str, Any]] = {}
        registers: dict[int, int] = {}

        for m in self._machines:
            asset_faults = [f for (aid, _), f in self._faults.items() if aid == m.asset_id]
            signals_out: dict[str, dict[str, Any]] = {}

            for idx, s in enumerate(m.signals):
                wave = math.sin((self._tick + idx * 1.7) * 0.35) * s.noise * 0.8
                jitter = self._rng.gauss(0.0, s.noise * 0.45)
                val = s.baseline + wave + jitter
                quality = "good"

                for f in asset_faults:
                    val, q = self._apply_fault(s, val, f, now)
                    if q == "bad_no_data":
                        quality = "bad_no_data"
                    elif q == "uncertain" and quality == "good":
                        quality = "uncertain"

                val = max(s.min_val, min(s.max_val, val))
                rounded = round(val, 3)

                reg_addr = m.register_base + idx
                if quality == "bad_no_data":
                    raw_reg = 0xFFFF  # sentinel for missing reading
                    reported_value: float | None = None
                else:
                    raw_reg = max(0, min(65534, int(round(rounded * s.scale))))
                    reported_value = rounded
                registers[reg_addr] = raw_reg

                status = "normal"
                if reported_value is not None:
                    if reported_value >= s.critical_limit:
                        status = "critical"
                    elif reported_value >= s.warn_limit:
                        status = "warning"
                else:
                    status = "gap"

                signals_out[s.name] = {
                    "value": reported_value,
                    "unit": s.unit,
                    "quality": quality,
                    "status": status,
                    "warn_limit": s.warn_limit,
                    "critical_limit": s.critical_limit,
                    "register_addr": reg_addr,
                    "register_raw": raw_reg,
                    "scale": s.scale,
                    "timestamp": ts,
                }

            snapshot[m.asset_id] = {
                "asset_id": m.asset_id,
                "name": m.name,
                "archetype": m.archetype,
                "industry": m.industry,
                "line_id": m.line_id,
                "protocol": m.protocol,
                "unit_id": m.unit_id,
                "timestamp": ts,
                "active_faults": [f.fault_type for f in asset_faults],
                "signals": signals_out,
            }

        self._latest = snapshot
        self._register_map = registers

    def latest_telemetry(self) -> dict[str, Any]:
        with self._lock:
            readings: list[dict[str, Any]] = []
            for m in self._latest.values():
                for sig_name, sig in m["signals"].items():
                    readings.append(
                        {
                            "asset_id": m["asset_id"],
                            "signal_name": sig_name,
                            "value": sig["value"],
                            "unit": sig["unit"],
                            "quality": sig["quality"],
                            "status": sig["status"],
                            "protocol": m["protocol"],
                            "timestamp": sig["timestamp"],
                        }
                    )
            return {
                "industry": self._industry,
                "tick": self._tick,
                "streaming": self._streaming,
                "machines": dict(self._latest),
                "readings": readings,
            }

    def read_holding_registers(self, start_address: int, count: int) -> list[int]:
        """Read Modbus holding registers for FC03."""
        with self._lock:
            return [self._register_map.get(start_address + offset, 0) for offset in range(count)]

    def get_opcua_nodes(self) -> list[dict[str, Any]]:
        """Virtual OPC UA address space browse/read representation."""
        with self._lock:
            nodes: list[dict[str, Any]] = []
            for m in self._latest.values():
                base_node = f"ns=2;s={m['industry']}.{m['line_id']}.{m['asset_id']}"
                nodes.append(
                    {
                        "node_id": base_node,
                        "browse_name": m["name"],
                        "node_class": "Object",
                        "asset_id": m["asset_id"],
                        "archetype": m["archetype"],
                        "protocol": "opc_ua",
                    }
                )
                for sig_name, sig in m["signals"].items():
                    nodes.append(
                        {
                            "node_id": f"{base_node}.{sig_name}",
                            "parent_node_id": base_node,
                            "browse_name": sig_name,
                            "node_class": "Variable",
                            "data_type": "Double",
                            "asset_id": m["asset_id"],
                            "signal_name": sig_name,
                            "value": sig["value"],
                            "unit": sig["unit"],
                            "quality": sig["quality"],
                            "status_code": "Good" if sig["quality"] == "good" else ("Uncertain" if sig["quality"] == "uncertain" else "BadNoData"),
                            "source_timestamp": sig["timestamp"],
                        }
                    )
            return nodes

    def get_mqtt_messages(self) -> list[dict[str, Any]]:
        """Virtual MQTT topic JSON payloads."""
        with self._lock:
            messages: list[dict[str, Any]] = []
            for m in self._latest.values():
                topic = f"kriyant/{m['industry']}/{m['line_id']}/{m['asset_id']}/telemetry"
                payload = {
                    "asset_id": m["asset_id"],
                    "industry": m["industry"],
                    "line_id": m["line_id"],
                    "timestamp": m["timestamp"],
                    "active_faults": m["active_faults"],
                    "metrics": {
                        sig_name: {
                            "value": sig["value"],
                            "unit": sig["unit"],
                            "quality": sig["quality"],
                        }
                        for sig_name, sig in m["signals"].items()
                    },
                }
                messages.append(
                    {
                        "topic": topic,
                        "qos": 1,
                        "retain": False,
                        "payload": payload,
                    }
                )
            return messages
