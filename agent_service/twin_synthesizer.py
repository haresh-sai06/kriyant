"""Multimodal Image/Text -> 3D Digital Twin Synthesis engine.

Generates declarative Three.js-ready ``geometry_spec`` assemblies (6-15 named
primitives with PBR material presets, mechanical animation hooks, sensor pins,
and bounding boxes) alongside recommended signals (always pending engineer
approval), connector hints, and Knowledge Graph links.
"""

from __future__ import annotations

import base64
import re
from typing import Any

from agent_service.sarvam import SarvamUnifiedClient, normalize_language_code
from agent_service.workflow_compiler import detect_safety_violations

ALLOWED_SHAPES = frozenset({"box", "cylinder", "cone", "torus", "sphere"})
ALLOWED_MATERIALS = frozenset(
    {
        "steel_brushed",
        "cast_iron",
        "enamel_industrial",
        "safety_accent",
        "glass",
        "rubber_conveyor",
        "copper_coil",
        "emissive_beacon",
    }
)
ALLOWED_ANIMATIONS = frozenset(
    {
        "none",
        "reciprocate_y",
        "rotate_y",
        "rotate_z",
        "pulse_emissive",
        "conveyor_scroll",
    }
)

# Keywords across English + 10 Indian languages (native & romanized)
_ARCHETYPE_KEYWORDS: list[tuple[str, str, tuple[str, ...]]] = [
    (
        "press",
        "Hydraulic Stamping Press",
        ("press", "stamping", "hydraulic press", "forge", "punch", "பிரஸ்", "प्रेस", "ప్రెస్", "ಪ್ರೆಸ್"),
    ),
    (
        "cnc",
        "5-Axis CNC Machining Center",
        ("cnc", "mill", "milling", "lathe", "machining", "5-axis", "5 axis", "turning", "spindle", "சிஎன்சி", "सीएनसी"),
    ),
    (
        "robot",
        "6-Axis Articulated Robot Arm",
        ("robot", "robotic", "arm", "welding robot", "palletiz", "pick and place", "cobot", "ரோபோ", "रोबोट"),
    ),
    (
        "conveyor",
        "Belt Conveyor & Loader",
        ("conveyor", "loader", "belt", "transfer line", "feeder", "sorter", "கன்வேயர்", "कन्वेयर"),
    ),
    (
        "reactor",
        "Pharma Bioreactor Vessel",
        ("bioreactor", "reactor", "fermenter", "vessel", "autoclave", "mixer", "tank", "உலை", "रिएक्टर"),
    ),
    (
        "furnace",
        "Heat-Treatment Furnace",
        ("furnace", "kiln", "oven", "induction", "heat treat", "smelter", "boiler", "உலைகலன்", "भट्टी"),
    ),
    (
        "turbine",
        "Steam Turbine Generator",
        ("turbine", "generator", "compressor", "alternator", "rotor", "டர்பைன்", "टर्बाइन"),
    ),
    (
        "rack",
        "Automated Storage Rack (ASRS)",
        ("rack", "asrs", "storage", "warehouse", "shelving", "stacker", "ரேக்", "रैक"),
    ),
    (
        "loom",
        "Air-Jet Weaving Loom",
        ("loom", "weaving", "spinning", "textile", "knit", "தறி", "करघा"),
    ),
]

_DEFAULT_INDUSTRY_ARCHETYPES: dict[str, str] = {
    "automotive": "press",
    "pharmaceutical": "reactor",
    "pharma": "reactor",
    "textile": "loom",
    "electronics": "cnc",
    "food_processing": "reactor",
    "steel": "furnace",
    "energy": "turbine",
    "warehousing": "rack",
}


def _part(
    part_id: str,
    name: str,
    shape: str,
    dimensions: list[float],
    position: list[float],
    material: str,
    rotation: list[float] | None = None,
    animation: str = "none",
) -> dict[str, Any]:
    return {
        "id": part_id,
        "name": name,
        "shape": shape if shape in ALLOWED_SHAPES else "box",
        "dimensions": [round(float(d), 3) for d in dimensions],
        "position": [round(float(p), 3) for p in position],
        "rotation": [round(float(r), 3) for r in (rotation or [0.0, 0.0, 0.0])],
        "material": material if material in ALLOWED_MATERIALS else "steel_brushed",
        "animation": animation if animation in ALLOWED_ANIMATIONS else "none",
    }


def _build_geometry_spec(archetype: str) -> dict[str, Any]:
    """Return a rich 8-12 primitive declarative Three.js geometry_spec."""
    if archetype == "press":
        primitives = [
            _part("base_plinth", "Heavy Cast Base Plinth", "box", [2.6, 0.35, 2.0], [0, 0.175, 0], "cast_iron"),
            _part("bolster_plate", "Die Bolster Bed", "box", [1.9, 0.25, 1.3], [0, 0.475, 0], "steel_brushed"),
            _part("col_left", "Left H-Frame Column", "box", [0.32, 2.4, 1.1], [-0.98, 1.55, 0], "enamel_industrial"),
            _part("col_right", "Right H-Frame Column", "box", [0.32, 2.4, 1.1], [0.98, 1.55, 0], "enamel_industrial"),
            _part("crown_beam", "Upper Crown Beam", "box", [2.4, 0.48, 1.3], [0, 2.95, 0], "enamel_industrial"),
            _part("hyd_cyl", "Main Hydraulic Cylinder", "cylinder", [0.36, 0.36, 0.95], [0, 3.62, 0], "steel_brushed"),
            _part("ram_slide", "Reciprocating Press Ram", "box", [1.45, 0.42, 0.95], [0, 1.65, 0], "safety_accent", animation="reciprocate_y"),
            _part("guard_front", "Safety Light-Curtain Shield", "box", [1.55, 0.9, 0.06], [0, 1.05, 0.68], "glass"),
            _part("control_cab", "Side Control Cabinet", "box", [0.55, 1.4, 0.75], [1.58, 1.05, 0.1], "cast_iron"),
            _part("beacon", "Health Status Beacon", "sphere", [0.13, 0.13, 0.13], [1.58, 1.9, 0.1], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Ram Vibration", "position": [0.76, 1.65, 0.52]},
            {"signal_name": "pressure_bar", "unit": "bar", "label": "Hydraulic Pressure", "position": [0.0, 3.65, 0.42]},
            {"signal_name": "temperature_c", "unit": "C", "label": "Oil Temperature", "position": [-0.98, 2.1, 0.6]},
        ]
        bbox = [3.6, 4.15, 2.1]
    elif archetype == "cnc":
        primitives = [
            _part("bed", "Cast-Iron Machine Bed", "box", [2.5, 0.42, 1.85], [0, 0.21, 0], "cast_iron"),
            _part("enclosure_rear", "Rear Sheet-Metal Housing", "box", [2.4, 1.9, 0.35], [0, 1.37, -0.75], "enamel_industrial"),
            _part("enclosure_left", "Left Enclosure Wall", "box", [0.22, 1.9, 1.5], [-1.09, 1.37, 0.05], "enamel_industrial"),
            _part("enclosure_right", "Right Enclosure Wall", "box", [0.22, 1.9, 1.5], [1.09, 1.37, 0.05], "enamel_industrial"),
            _part("roof", "Machine Roof Shroud", "box", [2.45, 0.22, 1.82], [0, 2.43, 0], "enamel_industrial"),
            _part("glass_door", "Front Viewing Window", "box", [1.85, 1.25, 0.06], [0, 1.55, 0.88], "glass"),
            _part("trunnion", "Rotary 5-Axis Table", "cylinder", [0.48, 0.48, 0.16], [-0.15, 0.65, 0.05], "steel_brushed", animation="rotate_y"),
            _part("spindle_head", "High-Speed Spindle Cartridge", "cylinder", [0.16, 0.22, 0.68], [-0.15, 1.48, 0.05], "steel_brushed", animation="reciprocate_y"),
            _part("atc_drum", "Tool Changer Carousel", "torus", [0.34, 0.07, 0.12], [0.68, 1.55, -0.18], "safety_accent", rotation=[1.57, 0, 0], animation="rotate_z"),
            _part("pendant", "Operator Control Pendant", "box", [0.45, 0.58, 0.14], [1.45, 1.42, 0.72], "cast_iron"),
            _part("beacon", "Spindle Status Beacon", "sphere", [0.12, 0.12, 0.12], [1.05, 2.68, 0.65], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Spindle Vibration", "position": [-0.15, 1.65, 0.35]},
            {"signal_name": "temperature_c", "unit": "C", "label": "Bearing Temp", "position": [0.22, 1.38, 0.3]},
            {"signal_name": "speed_rpm", "unit": "rpm", "label": "Spindle Speed", "position": [-0.15, 1.9, 0.3]},
        ]
        bbox = [3.2, 2.85, 2.0]
    elif archetype == "robot":
        primitives = [
            _part("floor_plate", "Bolted Floor Pedestal", "cylinder", [0.68, 0.74, 0.22], [0, 0.11, 0], "cast_iron"),
            _part("turret", "Axis-1 Turret Base", "cylinder", [0.44, 0.5, 0.45], [0, 0.445, 0], "safety_accent", animation="rotate_y"),
            _part("shoulder_motor", "Shoulder Servo Coil", "cylinder", [0.22, 0.22, 0.62], [0, 0.85, 0], "copper_coil", rotation=[0, 0, 1.57]),
            _part("lower_arm", "Lower Arm Link (J2)", "box", [0.24, 1.15, 0.24], [0, 1.42, -0.05], "safety_accent", rotation=[0.18, 0, 0]),
            _part("elbow_joint", "Elbow Harmonic Drive", "cylinder", [0.2, 0.2, 0.42], [0, 2.0, -0.16], "steel_brushed", rotation=[0, 0, 1.57]),
            _part("upper_arm", "Upper Arm Forearm (J3)", "box", [0.2, 0.2, 1.18], [0, 2.02, 0.42], "enamel_industrial"),
            _part("wrist", "Wrist Actuator Housing", "sphere", [0.16, 0.16, 0.16], [0, 2.02, 1.05], "steel_brushed"),
            _part("gripper", "End-Effector Tool Flange", "cone", [0.06, 0.16, 0.28], [0, 1.84, 1.18], "cast_iron", rotation=[3.14, 0, 0]),
            _part("beacon", "Cell Safety Beacon", "sphere", [0.11, 0.11, 0.11], [-0.52, 0.9, -0.45], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "torque_nm", "unit": "Nm", "label": "J2 Servo Torque", "position": [0.35, 0.88, 0.0]},
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Elbow Vibration", "position": [0.25, 2.02, -0.16]},
            {"signal_name": "temperature_c", "unit": "C", "label": "Wrist Temp", "position": [0.2, 2.02, 1.05]},
        ]
        bbox = [1.8, 2.3, 2.3]
    elif archetype == "conveyor":
        primitives = [
            _part("leg_fl", "Front-Left Support Leg", "box", [0.12, 0.72, 0.12], [-1.35, 0.36, 0.44], "cast_iron"),
            _part("leg_fr", "Front-Right Support Leg", "box", [0.12, 0.72, 0.12], [1.35, 0.36, 0.44], "cast_iron"),
            _part("leg_bl", "Rear-Left Support Leg", "box", [0.12, 0.72, 0.12], [-1.35, 0.36, -0.44], "cast_iron"),
            _part("leg_br", "Rear-Right Support Leg", "box", [0.12, 0.72, 0.12], [1.35, 0.36, -0.44], "cast_iron"),
            _part("rail_front", "Front Frame Rail", "box", [3.1, 0.16, 0.08], [0, 0.78, 0.48], "enamel_industrial"),
            _part("rail_rear", "Rear Frame Rail", "box", [3.1, 0.16, 0.08], [0, 0.78, -0.48], "enamel_industrial"),
            _part("belt", "Rubber Transfer Belt", "box", [3.05, 0.08, 0.86], [0, 0.86, 0], "rubber_conveyor", animation="conveyor_scroll"),
            _part("drive_roller", "Drive Head Roller", "cylinder", [0.12, 0.12, 0.9], [1.52, 0.82, 0], "steel_brushed", rotation=[1.57, 0, 0], animation="rotate_z"),
            _part("idle_roller", "Return Idler Roller", "cylinder", [0.12, 0.12, 0.9], [-1.52, 0.82, 0], "steel_brushed", rotation=[1.57, 0, 0], animation="rotate_z"),
            _part("motor", "Side Drive Motor", "cylinder", [0.16, 0.16, 0.38], [1.45, 0.62, 0.68], "copper_coil", rotation=[1.57, 0, 0]),
            _part("beacon", "Line Status Beacon", "sphere", [0.1, 0.1, 0.1], [1.4, 1.38, 0.48], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "current_a", "unit": "A", "label": "Drive Motor Current", "position": [1.45, 0.72, 0.88]},
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Head Bearing Vib", "position": [1.52, 0.98, 0.48]},
            {"signal_name": "speed_rpm", "unit": "rpm", "label": "Belt Roller RPM", "position": [0.0, 1.0, 0.52]},
        ]
        bbox = [3.4, 1.55, 1.4]
    elif archetype == "reactor":
        primitives = [
            _part("skid", "Stainless Process Skid", "box", [2.1, 0.24, 2.1], [0, 0.12, 0], "cast_iron"),
            _part("vessel_body", "Jacketed Reactor Vessel", "cylinder", [0.78, 0.78, 1.85], [0, 1.25, 0], "steel_brushed"),
            _part("bottom_dish", "Lower Torispherical Head", "sphere", [0.78, 0.35, 0.78], [0, 0.45, 0], "steel_brushed"),
            _part("top_dome", "Upper Vessel Dome", "sphere", [0.78, 0.35, 0.78], [0, 2.12, 0], "steel_brushed"),
            _part("thermal_coil", "Heating/Cooling Jacket Coil", "torus", [0.83, 0.06, 0.12], [0, 1.15, 0], "copper_coil", rotation=[1.57, 0, 0]),
            _part("sight_glass", "GMP Inspection Sight Glass", "cylinder", [0.18, 0.18, 0.14], [0, 1.42, 0.77], "glass", rotation=[1.57, 0, 0]),
            _part("agitator_motor", "Top Agitator Drive Motor", "cylinder", [0.22, 0.22, 0.58], [0, 2.95, 0], "enamel_industrial"),
            _part("agitator_shaft", "Impeller Rotating Shaft", "cylinder", [0.06, 0.06, 0.9], [0, 2.48, 0], "steel_brushed", animation="rotate_y"),
            _part("relief_valve", "Pressure Relief Cone", "cone", [0.08, 0.18, 0.36], [0.48, 2.55, 0.15], "safety_accent"),
            _part("beacon", "Batch Status Beacon", "sphere", [0.12, 0.12, 0.12], [-0.72, 2.65, 0.65], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "temperature_c", "unit": "C", "label": "Vessel Temp", "position": [0.84, 1.35, 0.0]},
            {"signal_name": "pressure_bar", "unit": "bar", "label": "Headspace Pressure", "position": [0.48, 2.75, 0.22]},
            {"signal_name": "flow_l_min", "unit": "L/min", "label": "Jacket Flow", "position": [0.86, 0.85, 0.32]},
        ]
        bbox = [2.2, 3.4, 2.2]
    elif archetype == "furnace":
        primitives = [
            _part("plinth", "Refractory Concrete Base", "box", [2.6, 0.32, 2.1], [0, 0.16, 0], "cast_iron"),
            _part("chamber", "Insulated Furnace Chamber", "box", [2.25, 1.75, 1.75], [0, 1.195, 0], "enamel_industrial"),
            _part("door_frame", "Front Charging Door", "box", [1.35, 1.18, 0.18], [0, 1.1, 0.94], "cast_iron"),
            _part("viewport", "Pyrometer Peephole Window", "cylinder", [0.14, 0.14, 0.08], [0, 1.25, 1.05], "glass", rotation=[1.57, 0, 0]),
            _part("coil_top", "Upper Induction Coil", "torus", [0.55, 0.06, 0.1], [0, 2.18, 0], "copper_coil", rotation=[1.57, 0, 0]),
            _part("hood", "Exhaust Collector Hood", "cone", [0.4, 0.95, 0.65], [0, 2.4, 0], "steel_brushed"),
            _part("stack", "Thermal Exhaust Stack", "cylinder", [0.24, 0.26, 1.2], [0, 3.3, 0], "steel_brushed"),
            _part("panel", "Burner Control Box", "box", [0.48, 1.1, 0.62], [1.4, 1.0, 0.1], "safety_accent"),
            _part("beacon", "Thermal Beacon", "sphere", [0.12, 0.12, 0.12], [1.4, 1.72, 0.1], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "temperature_c", "unit": "C", "label": "Core Shell Temp", "position": [0.0, 1.45, 1.08]},
            {"signal_name": "pressure_bar", "unit": "bar", "label": "Draft Pressure", "position": [0.28, 3.1, 0.22]},
            {"signal_name": "current_a", "unit": "A", "label": "Induction Load", "position": [1.45, 1.1, 0.45]},
        ]
        bbox = [3.3, 4.0, 2.2]
    elif archetype == "turbine":
        primitives = [
            _part("plinth", "Vibration-Damped Base Skid", "box", [3.2, 0.36, 1.75], [0, 0.18, 0], "cast_iron"),
            _part("turbine_shell", "High-Pressure Turbine Casing", "cylinder", [0.68, 0.76, 1.3], [-0.72, 1.05, 0], "steel_brushed", rotation=[0, 0, 1.57]),
            _part("inlet_cone", "Steam Inlet Diffuser", "cone", [0.35, 0.62, 0.6], [-1.52, 1.05, 0], "enamel_industrial", rotation=[0, 0, 1.57]),
            _part("rotor_shaft", "Coupled Drive Shaft", "cylinder", [0.14, 0.14, 0.58], [0.18, 1.05, 0], "steel_brushed", rotation=[0, 0, 1.57], animation="rotate_z"),
            _part("gen_body", "Generator Stator Housing", "cylinder", [0.62, 0.62, 1.15], [1.0, 1.05, 0], "enamel_industrial", rotation=[0, 0, 1.57]),
            _part("copper_ring", "Exciter Winding Ring", "torus", [0.56, 0.08, 0.1], [1.45, 1.05, 0], "copper_coil", rotation=[0, 1.57, 0]),
            _part("exhaust_pipe", "Condenser Exhaust Pipe", "cylinder", [0.22, 0.22, 0.95], [-0.72, 2.02, 0], "steel_brushed"),
            _part("oil_tank", "Lube Oil Skid Tank", "box", [0.95, 0.45, 0.55], [0.95, 0.58, 0.86], "safety_accent"),
            _part("beacon", "Turbine Status Beacon", "sphere", [0.12, 0.12, 0.12], [1.0, 1.82, 0.0], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Shaft Vibration", "position": [0.18, 1.25, 0.25]},
            {"signal_name": "temperature_c", "unit": "C", "label": "Stator Winding Temp", "position": [1.0, 1.65, 0.35]},
            {"signal_name": "speed_rpm", "unit": "rpm", "label": "Rotor Speed", "position": [-0.72, 1.52, 0.56]},
        ]
        bbox = [3.6, 2.6, 2.2]
    elif archetype == "rack":
        primitives = [
            _part("upright_l", "Left ASRS Upright Frame", "box", [0.14, 3.1, 1.2], [-1.15, 1.55, 0], "enamel_industrial"),
            _part("upright_r", "Right ASRS Upright Frame", "box", [0.14, 3.1, 1.2], [1.15, 1.55, 0], "enamel_industrial"),
            _part("shelf_1", "Lower Pallet Deck", "box", [2.25, 0.1, 1.12], [0, 0.45, 0], "steel_brushed"),
            _part("shelf_2", "Mid Pallet Deck", "box", [2.25, 0.1, 1.12], [0, 1.45, 0], "steel_brushed"),
            _part("shelf_3", "Upper Pallet Deck", "box", [2.25, 0.1, 1.12], [0, 2.45, 0], "steel_brushed"),
            _part("cargo_1", "Pallet Tote A", "box", [0.85, 0.62, 0.82], [-0.52, 0.81, 0], "safety_accent"),
            _part("cargo_2", "Pallet Tote B", "box", [0.85, 0.62, 0.82], [0.52, 1.81, 0], "cast_iron"),
            _part("mast", "Vertical Shuttle Guide Mast", "box", [0.14, 3.2, 0.16], [0, 1.6, 0.78], "steel_brushed"),
            _part("carriage", "Shuttle Lift Carriage", "box", [0.78, 0.24, 0.45], [0, 1.2, 0.85], "safety_accent", animation="reciprocate_y"),
            _part("beacon", "ASRS Beacon", "sphere", [0.11, 0.11, 0.11], [1.15, 3.24, 0.0], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "current_a", "unit": "A", "label": "Hoist Drive Current", "position": [0.0, 1.35, 1.1]},
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Mast Guide Vib", "position": [0.18, 2.0, 0.86]},
            {"signal_name": "temperature_c", "unit": "C", "label": "Bay Ambient Temp", "position": [1.18, 1.6, 0.62]},
        ]
        bbox = [2.6, 3.4, 2.1]
    else:  # loom
        primitives = [
            _part("frame_l", "Left Side Housing", "box", [0.32, 1.55, 1.35], [-1.35, 0.775, 0], "enamel_industrial"),
            _part("frame_r", "Right Side Housing", "box", [0.32, 1.55, 1.35], [1.35, 0.775, 0], "enamel_industrial"),
            _part("warp_beam", "Warp Yarn Beam", "cylinder", [0.24, 0.24, 2.4], [0, 0.68, -0.45], "steel_brushed", rotation=[0, 0, 1.57], animation="rotate_z"),
            _part("cloth_roller", "Cloth Take-Up Roller", "cylinder", [0.19, 0.19, 2.4], [0, 0.56, 0.45], "rubber_conveyor", rotation=[0, 0, 1.57], animation="rotate_z"),
            _part("heddle", "Reciprocating Heddle Frame", "box", [2.32, 0.52, 0.12], [0, 1.25, -0.05], "safety_accent", animation="reciprocate_y"),
            _part("arch", "Yarn Tension Cross-Beam", "box", [2.95, 0.16, 0.18], [0, 1.78, 0.0], "steel_brushed"),
            _part("shield", "Transparent Safety Guard", "box", [2.35, 0.68, 0.05], [0, 1.22, 0.66], "glass"),
            _part("drive_motor", "Main Loom Drive Motor", "cylinder", [0.18, 0.18, 0.42], [1.62, 0.62, 0.0], "copper_coil", rotation=[0, 0, 1.57]),
            _part("beacon", "Loom Status Beacon", "sphere", [0.11, 0.11, 0.11], [-1.35, 1.72, 0.48], "emissive_beacon", animation="pulse_emissive"),
        ]
        sensor_pins = [
            {"signal_name": "vibration_mm_s", "unit": "mm/s", "label": "Spindle Vibration", "position": [1.55, 0.9, 0.25]},
            {"signal_name": "speed_rpm", "unit": "rpm", "label": "Pick Rate RPM", "position": [0.0, 1.88, 0.14]},
            {"signal_name": "humidity_pct", "unit": "%RH", "label": "Fiber Humidity", "position": [-1.25, 1.35, 0.62]},
        ]
        bbox = [3.5, 2.0, 1.5]

    return {
        "primitives": primitives,
        "sensor_pins": sensor_pins,
        "bounding_box": bbox,
    }


def _detect_archetypes(text: str, industry: str) -> list[tuple[str, str]]:
    """Detect one or more machine archetypes from text/filename (supports multi-machine lines)."""
    low = (text or "").lower()
    matched: list[tuple[int, str, str]] = []
    seen: set[str] = set()
    for arch, default_name, keywords in _ARCHETYPE_KEYWORDS:
        best_pos: int | None = None
        for kw in keywords:
            if kw.isascii():
                m = re.search(rf"(?<![a-z]){re.escape(kw)}(?![a-z])", low)
                idx = m.start() if m else -1
            else:
                idx = low.find(kw)
            if idx != -1 and (best_pos is None or idx < best_pos):
                best_pos = idx
        if best_pos is not None and arch not in seen:
            seen.add(arch)
            matched.append((best_pos, arch, default_name))

    if matched:
        matched.sort(key=lambda item: item[0])
        return [(arch, name) for _, arch, name in matched[:4]]

    fallback_arch = _DEFAULT_INDUSTRY_ARCHETYPES.get(industry, "press")
    fallback_name = next((name for a, name, _ in _ARCHETYPE_KEYWORDS if a == fallback_arch), "Industrial Asset")
    return [(fallback_arch, fallback_name)]


def _extract_explicit_limit(text: str, signal_name: str) -> float | None:
    """Return an explicit threshold ONLY if literally present in user text."""
    low = (text or "").lower()
    unit_hints = {
        "vibration_mm_s": r"mm/s|mmps",
        "temperature_c": r"°c|deg\s*c|\bc\b",
        "pressure_bar": r"bar|psi",
        "current_a": r"amps?|\ba\b",
        "speed_rpm": r"rpm",
        "flow_l_min": r"l/min|lpm",
        "torque_nm": r"nm",
        "humidity_pct": r"%rh|%",
    }
    u = unit_hints.get(signal_name)
    if not u:
        return None
    m = re.search(rf"(\d+(?:\.\d+)?)\s*(?:{u})", low)
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            return None
    return None


def _connector_hint_for_archetype(archetype: str, asset_code: str) -> dict[str, Any]:
    mapping: dict[str, tuple[str, str, dict[str, str]]] = {
        "press": ("modbus_tcp", "modbus://127.0.0.1:5020", {"vibration_mm_s": "HR:40001", "pressure_bar": "HR:40003", "temperature_c": "HR:40005"}),
        "cnc": ("mtconnect", "http://127.0.0.1:8030/protocols/opcua/nodes", {"vibration_mm_s": f"ns=2;s={asset_code}.vib", "temperature_c": f"ns=2;s={asset_code}.temp", "speed_rpm": f"ns=2;s={asset_code}.rpm"}),
        "robot": ("opc_ua", "opc.tcp://127.0.0.1:4840", {"torque_nm": f"ns=2;s={asset_code}.torque", "vibration_mm_s": f"ns=2;s={asset_code}.vib", "temperature_c": f"ns=2;s={asset_code}.temp"}),
        "conveyor": ("mqtt", "mqtt://edge-broker/factory/line", {"current_a": f"factory/{asset_code}/current", "vibration_mm_s": f"factory/{asset_code}/vib", "speed_rpm": f"factory/{asset_code}/rpm"}),
        "reactor": ("opc_ua", "opc.tcp://127.0.0.1:4840", {"temperature_c": f"ns=2;s={asset_code}.temp", "pressure_bar": f"ns=2;s={asset_code}.pressure", "flow_l_min": f"ns=2;s={asset_code}.flow"}),
        "furnace": ("scada_opcua", "opc.tcp://scada.local:4840", {"temperature_c": f"ns=2;s={asset_code}.shell_temp", "pressure_bar": f"ns=2;s={asset_code}.draft", "current_a": f"ns=2;s={asset_code}.amps"}),
        "turbine": ("modbus_tcp", "modbus://127.0.0.1:5020", {"vibration_mm_s": "HR:40011", "temperature_c": "HR:40013", "speed_rpm": "HR:40015"}),
        "rack": ("iot_gateway", "http://127.0.0.1:8040/connectors", {"current_a": f"{asset_code}.hoist_amps", "vibration_mm_s": f"{asset_code}.mast_vib", "temperature_c": f"{asset_code}.bay_temp"}),
        "loom": ("modbus_rtu", "rtu://ttyS0:9600/slave=1", {"vibration_mm_s": "HR:40021", "speed_rpm": "HR:40023", "humidity_pct": "HR:40025"}),
    }
    proto, endpoint, regmap = mapping.get(archetype, mapping["press"])
    return {
        "protocol": proto,
        "endpoint_hint": endpoint,
        "register_or_node_map": regmap,
        "access_mode": "read_only",
    }


def _kg_links_for_archetype(archetype: str, dependencies: list[str]) -> dict[str, Any]:
    parts_map = {
        "press": ["SKF-6205", "HYD-SEAL-80", "GRS-LGMT2"],
        "cnc": ["SPDL-BRG-7008", "ATC-GRIP-BT40", "COOL-PUMP-22"],
        "robot": ["HARM-DRIVE-J2", "SERVO-CBL-6X", "GRIP-PAD-04"],
        "conveyor": ["BELT-RUB-850", "RDR-BRG-6004", "PHOTO-EYE-24V"],
        "reactor": ["SEAL-140", "THERM-PT100", "VALVE-PRV-10"],
        "furnace": ["TC-TYPE-K", "REF-BRICK-28", "IGN-MOD-09"],
        "turbine": ["JRNL-BRG-120", "OIL-FILT-T4", "RTD-STATOR-3W"],
        "rack": ["HOIST-BELT-44", "WHEEL-PU-150", "ENC-POS-1024"],
        "loom": ["HEDDLE-SPR-06", "SPDL-BRG-6002", "NOZZLE-AIR-03"],
    }
    lessons_map = {
        "press": ["EXP-101: Bearing wear signature on Press lines", "SOP-204: Hydraulic LOTO & die inspection"],
        "cnc": ["EXP-112: Spindle thermal drift warmup procedure", "SOP-218: 5-axis trunnion backlash check"],
        "robot": ["EXP-124: J2 servo torque spike diagnosis", "SOP-231: Robot cell safe-entry checklist"],
        "conveyor": ["EXP-133: Belt tracking & head-roller misalignment", "SOP-240: Drive current overload checks"],
        "reactor": ["EXP-201: CIP/SIP temperature hold deviation", "SOP-310: Sterile mechanical seal inspection"],
        "furnace": ["EXP-214: Refractory hot-spot thermography SOP", "SOP-322: Induction coil cooling check"],
        "turbine": ["EXP-305: Shaft balance vibration harmonics", "SOP-402: Lube oil filtration schedule"],
        "rack": ["EXP-401: ASRS hoist carriage alignment", "SOP-415: Optical positioning sensor clean"],
        "loom": ["EXP-502: Air-jet nozzle pressure & humidity tuning", "SOP-510: Loom warp beam greasing"],
    }
    return {
        "dependencies": dependencies,
        "spare_parts": parts_map.get(archetype, ["SKF-6205"]),
        "matched_lessons": lessons_map.get(archetype, ["EXP-101: General preventive maintenance"]),
    }


def _normal_range_hint(signal_name: str) -> str:
    hints = {
        "vibration_mm_s": "baseline TBD by engineer (typical ISO 10816 zone A/B)",
        "temperature_c": "baseline TBD by engineer (verify OEM thermal envelope)",
        "pressure_bar": "baseline TBD by engineer (verify relief rating)",
        "current_a": "baseline TBD by engineer (verify FLA nameplate)",
        "speed_rpm": "baseline TBD by engineer (verify rated RPM)",
        "flow_l_min": "baseline TBD by engineer (verify process curve)",
        "torque_nm": "baseline TBD by engineer (verify servo curve)",
        "humidity_pct": "baseline TBD by engineer (verify cleanroom/fiber spec)",
    }
    return hints.get(signal_name, "baseline TBD by engineer")


def _extract_image_hint(image_base64: str | None, image_filename: str | None) -> dict[str, Any]:
    if not image_base64 and not image_filename:
        return {"has_image": False, "filename": None, "byte_size": 0, "notes": []}
    cleaned_b64 = (image_base64 or "").strip()
    if "," in cleaned_b64 and cleaned_b64.startswith("data:"):
        cleaned_b64 = cleaned_b64.split(",", 1)[1]
    byte_size = 0
    mime_hint = "image/unknown"
    if cleaned_b64:
        try:
            raw = base64.b64decode(cleaned_b64, validate=False)
            byte_size = len(raw)
            if raw.startswith(b"\x89PNG"):
                mime_hint = "image/png"
            elif raw.startswith(b"\xff\xd8"):
                mime_hint = "image/jpeg"
            elif raw.startswith(b"RIFF") and b"WEBP" in raw[:16]:
                mime_hint = "image/webp"
        except Exception:
            byte_size = len(cleaned_b64)
    notes = []
    if image_filename:
        notes.append(f"Visual asset reference from {image_filename} ({mime_hint}, {byte_size} bytes)")
    elif byte_size:
        notes.append(f"Uploaded image inspected ({mime_hint}, {byte_size} bytes)")
    return {
        "has_image": True,
        "filename": image_filename or "uploaded_image.png",
        "mime_type": mime_hint,
        "byte_size": byte_size,
        "notes": notes,
    }


def synthesize_twins(
    *,
    description: str | None = None,
    language: str = "en-IN",
    image_base64: str | None = None,
    image_filename: str | None = None,
    industry: str | None = None,
    sarvam_client: SarvamUnifiedClient | None = None,
) -> dict[str, Any]:
    """Synthesize 1+ 3D Digital Twin machine assemblies from multimodal text/image input."""
    client = sarvam_client or SarvamUnifiedClient()
    lang = normalize_language_code(language)
    desc_text = (description or "").strip()
    image_info = _extract_image_hint(image_base64, image_filename)
    combined_text = f"{desc_text} {image_filename or ''}".strip()

    # Safety check: flag PLC write or unauthorized discovery requests immediately
    violations = detect_safety_violations(desc_text)
    inferred_industry = (industry or "").strip().lower().replace(" ", "_")
    if client.settings.is_live:
        from agent_service.live_geometry import generate
        if violations:
            raise ValueError("Unsafe instruction")
        return generate(client,desc_text,image_base64,image_info.get("mime_type"),
                        inferred_industry or "general",lang)
    if not inferred_industry:
        low = combined_text.lower()
        if any(k in low for k in ("pharma", "bioreactor", "gmp", "cleanroom")):
            inferred_industry = "pharmaceutical"
        elif any(k in low for k in ("loom", "textile", "weaving", "yarn")):
            inferred_industry = "textile"
        elif any(k in low for k in ("cnc", "smt", "pcb", "electronics", "reflow")):
            inferred_industry = "electronics"
        elif any(k in low for k in ("furnace", "steel", "smelter", "mill")):
            inferred_industry = "steel"
        elif any(k in low for k in ("turbine", "generator", "power", "energy")):
            inferred_industry = "energy"
        elif any(k in low for k in ("rack", "asrs", "warehouse", "pallet")):
            inferred_industry = "warehousing"
        elif any(k in low for k in ("food", "pasteur", "dairy")):
            inferred_industry = "food_processing"
        else:
            inferred_industry = "automotive"

    detected = _detect_archetypes(combined_text, inferred_industry)
    spacing_x = 5.2
    start_x = -((len(detected) - 1) * spacing_x) / 2.0

    machines: list[dict[str, Any]] = []
    machine_codes: list[str] = []
    prefix_map = {
        "press": "PRS",
        "cnc": "CNC",
        "robot": "RBT",
        "conveyor": "CNV",
        "reactor": "RXT",
        "furnace": "FRN",
        "turbine": "TRB",
        "rack": "ASR",
        "loom": "LOM",
    }

    # Check if user explicitly named an asset code like M-12 or Press 12
    explicit_num_match = re.search(r"\b(?:machine|press|cnc|line|reactor|m-?)\s*#?\s*(\d{1,3})\b", combined_text, re.I)
    base_num = int(explicit_num_match.group(1)) if explicit_num_match else 1

    for idx, (arch, default_name) in enumerate(detected):
        code = f"{prefix_map.get(arch, 'AST')}-{base_num + idx:02d}"
        machine_codes.append(code)

    for idx, (arch, default_name) in enumerate(detected):
        asset_code = machine_codes[idx]
        geometry_spec = _build_geometry_spec(arch)
        deps = [machine_codes[idx - 1]] if idx > 0 else []
        if idx + 1 < len(machine_codes):
            deps.append(machine_codes[idx + 1])

        recommended_signals = []
        seen_sigs: set[str] = set()
        for pin in geometry_spec["sensor_pins"]:
            sig_name = pin["signal_name"]
            if sig_name in seen_sigs:
                continue
            seen_sigs.add(sig_name)
            explicit_limit = _extract_explicit_limit(desc_text, sig_name)
            recommended_signals.append(
                {
                    "name": sig_name,
                    "unit": pin["unit"],
                    "normal_range": _normal_range_hint(sig_name),
                    "proposed_limit": explicit_limit,  # NEVER invent limits!
                    "limit_status": "pending_engineer_approval",
                }
            )

        machines.append(
            {
                "asset_code": asset_code,
                "name": default_name if len(detected) > 1 or not desc_text else f"{default_name} ({asset_code})",
                "industry": inferred_industry,
                "archetype": arch,
                "floor_position": [round(start_x + idx * spacing_x, 2), 0.0],
                "geometry_spec": geometry_spec,
                "recommended_signals": recommended_signals,
                "connector_hint": _connector_hint_for_archetype(arch, asset_code),
                "kg_links": _kg_links_for_archetype(arch, deps),
                "limits_pending_engineer_approval": True,
                "plc_write_allowed": False,
            }
        )

    # Invoke Sarvam 105B structured synthesis when live mode is configured
    synthesis_meta = client.reason_json(
        system_prompt=(
            "You are Kriyant's 3D Digital Twin Synthesizer. Return a concise JSON summary "
            "with key 'synthesis_notes'. NEVER invent operating limits or emit PLC write commands."
        ),
        user_prompt=(
            f"Language={lang}, Industry={inferred_industry}, Description={desc_text}, "
            f"Image={image_info['filename']}, Synthesized={[m['asset_code'] for m in machines]}"
        ),
        fallback_payload={
            "synthesis_notes": (
                f"Synthesized {len(machines)} multi-part 3D machine twin(s) "
                f"({', '.join(m['archetype'] for m in machines)}) for {inferred_industry}. "
                "All proposed limits require engineer approval."
            )
        },
    )

    return {
        "industry": inferred_industry,
        "language": lang,
        "provider": synthesis_meta["provider"],
        "model": synthesis_meta["model"],
        "synthesis_notes": synthesis_meta["data"].get("synthesis_notes", ""),
        "image_analysis": image_info,
        "limits_pending_engineer_approval": True,
        "plc_write_forbidden": True,
        "status": "blocked_governance" if violations else "pending_engineer_approval",
        "governance_violations": violations,
        "machines": machines,
    }
