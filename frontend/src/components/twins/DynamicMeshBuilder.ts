// Pure Three.js procedural assembly builder for AI-synthesized geometry_spec JSON.
// Supports 8 industrial PBR materials, 5 shapes, clickable 3D sensor pins, and live mechanical animations.

import * as THREE from "three";
import type {
  GeometryPrimitive,
  GeometrySpec,
  PrimitiveMaterial,
  SensorPin,
} from "@/lib/twinApi";

export interface BuiltTwinAssembly {
  group: THREE.Group;
  pinMeshes: THREE.Mesh[];
  animate: (elapsedSec: number) => void;
  dispose: () => void;
}

function createMaterialPreset(preset: PrimitiveMaterial, isDark: boolean): THREE.MeshStandardMaterial {
  switch (preset) {
    case "steel_brushed":
      return new THREE.MeshStandardMaterial({
        color: isDark ? 0xaab4bc : 0xcdd3d6,
        metalness: 0.72,
        roughness: 0.28,
      });
    case "cast_iron":
      return new THREE.MeshStandardMaterial({
        color: isDark ? 0x383f46 : 0x2f353a,
        metalness: 0.45,
        roughness: 0.68,
      });
    case "enamel_industrial":
      return new THREE.MeshStandardMaterial({
        color: isDark ? 0x62707a : 0xdfe4e2,
        metalness: 0.18,
        roughness: 0.34,
      });
    case "safety_accent":
      return new THREE.MeshStandardMaterial({
        color: isDark ? 0xff7b42 : 0xb53c0c,
        metalness: 0.22,
        roughness: 0.38,
      });
    case "glass":
      return new THREE.MeshStandardMaterial({
        color: isDark ? 0x8bb8c8 : 0x9cc7d4,
        metalness: 0.1,
        roughness: 0.08,
        transparent: true,
        opacity: 0.42,
      });
    case "rubber_conveyor":
      return new THREE.MeshStandardMaterial({
        color: 0x222629,
        metalness: 0.05,
        roughness: 0.9,
      });
    case "copper_coil":
      return new THREE.MeshStandardMaterial({
        color: 0xb86f3e,
        metalness: 0.82,
        roughness: 0.26,
      });
    case "emissive_beacon":
      return new THREE.MeshStandardMaterial({
        color: 0xe35d1e,
        emissive: 0xe35d1e,
        emissiveIntensity: 0.9,
        metalness: 0.15,
        roughness: 0.2,
      });
    default:
      return new THREE.MeshStandardMaterial({
        color: isDark ? 0x8d979f : 0xc8cecc,
        metalness: 0.3,
        roughness: 0.5,
      });
  }
}

function createGeometry(p: GeometryPrimitive): THREE.BufferGeometry {
  const d = p.dimensions;
  switch (p.shape) {
    case "cylinder": {
      const rTop = d[0] ?? 0.5;
      const rBot = d[1] ?? rTop;
      const h = d[2] ?? 1.0;
      return new THREE.CylinderGeometry(rTop, rBot, h, 24);
    }
    case "cone": {
      const r = d[0] ?? 0.5;
      const h = d[1] ?? d[2] ?? 1.0;
      return new THREE.ConeGeometry(r, h, 20);
    }
    case "torus": {
      const r = d[0] ?? 0.6;
      const tube = d[1] ?? 0.12;
      return new THREE.TorusGeometry(r, tube, 12, 28);
    }
    case "sphere": {
      const r = d[0] ?? 0.4;
      return new THREE.SphereGeometry(r, 20, 16);
    }
    case "box":
    default: {
      const w = d[0] ?? 1;
      const h = d[1] ?? 1;
      const dep = d[2] ?? 1;
      return new THREE.BoxGeometry(w, h, dep);
    }
  }
}

export function buildDynamicTwinAssembly(
  spec: GeometrySpec,
  options?: { machineId?: string; isDark?: boolean; showPins?: boolean }
): BuiltTwinAssembly {
  const isDark = options?.isDark ?? false;
  const showPins = options?.showPins ?? true;
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const pinMeshes: THREE.Mesh[] = [];

  const animHooks: Array<(t: number) => void> = [];
  const matCache = new Map<PrimitiveMaterial, THREE.MeshStandardMaterial>();

  const getMat = (preset: PrimitiveMaterial): THREE.MeshStandardMaterial => {
    // Give emissive beacons their own material instance so pulse animation is isolated
    if (preset === "emissive_beacon") {
      const m = createMaterialPreset(preset, isDark);
      materials.push(m);
      return m;
    }
    const existing = matCache.get(preset);
    if (existing) return existing;
    const m = createMaterialPreset(preset, isDark);
    matCache.set(preset, m);
    materials.push(m);
    return m;
  };

  for (let i = 0; i < spec.primitives.length; i++) {
    const p = spec.primitives[i];
    const geo = createGeometry(p);
    const mat = getMat(p.material);
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = p.id || `part_${i}`;
    mesh.position.set(p.position[0] ?? 0, p.position[1] ?? 0, p.position[2] ?? 0);
    mesh.rotation.set(p.rotation[0] ?? 0, p.rotation[1] ?? 0, p.rotation[2] ?? 0);
    mesh.castShadow = p.material !== "glass";
    mesh.receiveShadow = true;
    mesh.userData = {
      machineId: options?.machineId,
      partId: p.id,
      partName: p.name,
    };
    group.add(mesh);

    const baseY = mesh.position.y;
    const baseX = mesh.position.x;
    const baseRotY = mesh.rotation.y;
    const baseRotZ = mesh.rotation.z;

    if (p.animation === "reciprocate_y") {
      animHooks.push((t) => {
        mesh.position.y = baseY + Math.sin(t * 2.4 + i * 0.4) * 0.24;
      });
    } else if (p.animation === "rotate_y") {
      animHooks.push((t) => {
        mesh.rotation.y = baseRotY + t * 1.15;
      });
    } else if (p.animation === "rotate_z") {
      animHooks.push((t) => {
        mesh.rotation.z = baseRotZ + t * 1.6;
      });
    } else if (p.animation === "pulse_emissive") {
      animHooks.push((t) => {
        const s = 1 + Math.sin(t * 4.5) * 0.14;
        mesh.scale.set(s, s, s);
        mat.emissiveIntensity = 0.55 + Math.sin(t * 4.5) * 0.45;
      });
    } else if (p.animation === "conveyor_scroll") {
      animHooks.push((t) => {
        mesh.position.x = baseX + Math.sin(t * 1.2 + i) * 0.04;
      });
    }
  }

  // Clickable 3D sensor pins
  if (showPins && Array.isArray(spec.sensor_pins)) {
    const stemGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.42, 8);
    const pinGeo = new THREE.SphereGeometry(0.14, 14, 14);
    const stemMat = new THREE.MeshStandardMaterial({ color: isDark ? 0xf2f4f3 : 0x191d20, metalness: 0.4, roughness: 0.5 });
    const pinMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xff9562 : 0xa33b0a,
      emissive: isDark ? 0xff9562 : 0xa33b0a,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    });
    geometries.push(stemGeo, pinGeo);
    materials.push(stemMat, pinMat);

    spec.sensor_pins.forEach((pin: SensorPin, idx: number) => {
      const [px, py, pz] = pin.position;
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.set(px, py + 0.16, pz);
      group.add(stem);

      const head = new THREE.Mesh(pinGeo, pinMat);
      head.position.set(px, py + 0.42, pz);
      head.name = `sensor_pin_${pin.signal_name}`;
      head.userData = {
        machineId: options?.machineId,
        sensorPin: pin,
      };
      group.add(head);
      pinMeshes.push(head);

      animHooks.push((t) => {
        head.position.y = py + 0.42 + Math.sin(t * 3.0 + idx) * 0.045;
      });
    });
  }

  return {
    group,
    pinMeshes,
    animate: (elapsedSec: number) => {
      for (let i = 0; i < animHooks.length; i++) animHooks[i](elapsedSec);
    },
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
