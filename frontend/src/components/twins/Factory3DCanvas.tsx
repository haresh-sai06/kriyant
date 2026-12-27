"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { Crosshair, Maximize2, RotateCcw } from "lucide-react";
import type { EquipmentArchetype, MachineAsset, SensorPin } from "@/lib/twinApi";
import { buildDynamicTwinAssembly, type BuiltTwinAssembly } from "./DynamicMeshBuilder";
import styles from "./twins.module.css";

type CameraPreset = "isometric" | "top" | "line";

interface Factory3DCanvasProps {
  machines: MachineAsset[];
  selectedId: string;
  onSelect: (id: string) => void;
  highlightedIds?: string[];
  compact?: boolean;
}

const PRESET_VIEWS: Record<CameraPreset, { yaw: number; pitch: number; dist: number; target: [number, number, number] }> = {
  isometric: { yaw: 0.72, pitch: 0.56, dist: 27, target: [0.5, 1.2, -0.5] },
  top: { yaw: 0.0, pitch: 1.46, dist: 31, target: [0.5, 0, -0.5] },
  line: { yaw: 0.18, pitch: 0.34, dist: 19, target: [-1.8, 1.6, -3.5] },
};

function statusHex(status: MachineAsset["status"], isHighlighted: boolean): number {
  if (isHighlighted) return 0xc9420e;
  switch (status) {
    case "critical":
      return 0xb82e0b;
    case "warning":
      return 0xd96b27;
    case "watch":
      return 0x8f7a52;
    case "offline":
      return 0x5d666c;
    default:
      return 0x2f6f58;
  }
}

function buildEquipmentMesh(
  archetype: EquipmentArchetype,
  bodyMat: THREE.Material,
  darkMat: THREE.Material,
  accentMat: THREE.Material,
  beaconMat: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();

  // Base plinth shared across archetypes
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.24, 2.5), darkMat);
  plinth.position.y = 0.12;
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  g.add(plinth);

  switch (archetype) {
    case "press": {
      const colGeo = new THREE.BoxGeometry(0.45, 3.6, 0.65);
      const colL = new THREE.Mesh(colGeo, bodyMat);
      colL.position.set(-1.1, 2.04, 0);
      colL.castShadow = true;
      const colR = new THREE.Mesh(colGeo, bodyMat);
      colR.position.set(1.1, 2.04, 0);
      colR.castShadow = true;
      const crown = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.9, 1.8), darkMat);
      crown.position.y = 3.9;
      crown.castShadow = true;
      const ram = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.6, 1.3), accentMat);
      ram.position.y = 2.05;
      ram.name = "animated_ram";
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.55, 1.6), bodyMat);
      bolster.position.y = 0.52;
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.95, 16), bodyMat);
      cyl.position.y = 4.75;
      g.add(colL, colR, crown, ram, bolster, cyl);
      break;
    }
    case "cnc": {
      const enclosure = new THREE.Mesh(new THREE.BoxGeometry(2.7, 2.5, 2.0), bodyMat);
      enclosure.position.set(0, 1.49, 0);
      enclosure.castShadow = true;
      const windowBand = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.0, 0.08), darkMat);
      windowBand.position.set(-0.2, 1.65, 1.01);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.3, 0.35), darkMat);
      panel.position.set(1.0, 1.65, 1.08);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 1.1), accentMat);
      head.position.set(-0.2, 2.9, -0.2);
      g.add(enclosure, windowBand, panel, head);
      break;
    }
    case "robot": {
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.72, 0.95, 18), darkMat);
      pedestal.position.y = 0.72;
      const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.45, 16), bodyMat);
      waist.position.y = 1.4;
      const arm1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.8, 0.32), bodyMat);
      arm1.position.set(0, 2.25, 0.15);
      arm1.rotation.z = -0.32;
      arm1.name = "animated_arm";
      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.26, 14, 14), accentMat);
      joint.position.set(0.32, 3.05, 0.15);
      const arm2 = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.24, 0.24), bodyMat);
      arm2.position.set(1.0, 3.12, 0.15);
      arm2.rotation.z = 0.18;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.45, 12), darkMat);
      tip.position.set(1.72, 3.05, 0.15);
      tip.rotation.z = -Math.PI / 2;
      g.add(pedestal, waist, arm1, joint, arm2, tip);
      break;
    }
    case "conveyor": {
      const belt = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.26, 1.2), darkMat);
      belt.position.y = 1.1;
      belt.castShadow = true;
      const railF = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 0.08), bodyMat);
      railF.position.set(0, 1.25, 0.62);
      const railB = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 0.08), bodyMat);
      railB.position.set(0, 1.25, -0.62);
      for (const lx of [-1.35, 0, 1.35]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.9, 1.05), bodyMat);
        leg.position.set(lx, 0.62, 0);
        g.add(leg);
      }
      const tote1 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.36, 0.62), accentMat);
      tote1.position.set(-0.9, 1.4, 0);
      tote1.name = "animated_tote";
      const tote2 = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.36, 0.62), bodyMat);
      tote2.position.set(0.65, 1.4, 0);
      g.add(belt, railF, railB, tote1, tote2);
      break;
    }
    case "reactor": {
      const vessel = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.75, 24), bodyMat);
      vessel.position.y = 2.05;
      vessel.castShadow = true;
      const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), bodyMat);
      capTop.position.y = 3.42;
      const jacket = new THREE.Mesh(new THREE.CylinderGeometry(1.04, 1.04, 1.25, 24), accentMat);
      jacket.position.y = 1.95;
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.1, 12), darkMat);
      pipe.position.set(1.15, 2.6, 0);
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.65, 14), darkMat);
      motor.position.y = 4.45;
      for (const ang of [0, 2.1, 4.2]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 8), darkMat);
        leg.position.set(Math.cos(ang) * 0.72, 0.55, Math.sin(ang) * 0.72);
        g.add(leg);
      }
      g.add(vessel, capTop, jacket, pipe, motor);
      break;
    }
    case "furnace": {
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 2.2), darkMat);
      body.position.y = 1.64;
      body.castShadow = true;
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.35, 0.14), accentMat);
      door.position.set(0, 1.45, 1.12);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 2.0, 14), bodyMat);
      stack.position.set(0.65, 3.8, -0.35);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.28, 2.4), bodyMat);
      hood.position.y = 3.05;
      g.add(body, door, stack, hood);
      break;
    }
    case "turbine": {
      const casing = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.05, 2.4, 20), bodyMat);
      casing.rotation.z = Math.PI / 2;
      casing.position.y = 1.45;
      casing.castShadow = true;
      const gen = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.15, 1.15), darkMat);
      gen.position.set(1.45, 1.25, 0);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.09, 10, 24), accentMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(-0.75, 1.45, 0);
      ring.name = "animated_rotor";
      const support = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.72, 1.2), darkMat);
      support.position.y = 0.52;
      g.add(casing, gen, ring, support);
      break;
    }
    case "rack": {
      for (const rx of [-1.25, 0, 1.25]) {
        for (const rz of [-0.75, 0.75]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 4.1, 0.1), darkMat);
          post.position.set(rx, 2.25, rz);
          g.add(post);
        }
      }
      for (const sy of [1.0, 2.0, 3.0, 4.0]) {
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.09, 1.6), bodyMat);
        shelf.position.y = sy;
        g.add(shelf);
        if (sy < 4.0) {
          const crate = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.8), sy === 2.0 ? accentMat : darkMat);
          crate.position.set(sy === 2.0 ? 0.58 : -0.62, sy + 0.34, 0);
          g.add(crate);
        }
      }
      break;
    }
    case "loom": {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.55, 1.4), bodyMat);
      frame.position.y = 1.02;
      frame.castShadow = true;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 2.65, 16), darkMat);
      beam.rotation.z = Math.PI / 2;
      beam.position.set(0, 1.55, -0.58);
      const sheet = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 1.0), accentMat);
      sheet.position.set(0, 1.82, 0.05);
      const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.9, 1.6), darkMat);
      sideL.position.set(-1.35, 1.15, 0);
      const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.9, 1.6), darkMat);
      sideR.position.set(1.35, 1.15, 0);
      g.add(frame, beam, sheet, sideL, sideR);
      break;
    }
  }

  // Overhead telemetry status beacon
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 8), darkMat);
  pole.position.set(1.25, 4.4, 0.9);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 16), beaconMat);
  beacon.position.set(1.25, 4.88, 0.9);
  beacon.name = "status_beacon";
  g.add(pole, beacon);

  return g;
}

const EMPTY_IDS: string[] = [];

export default function Factory3DCanvas({
  machines,
  selectedId,
  onSelect,
  highlightedIds = EMPTY_IDS,
  compact = false,
}: Factory3DCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<CameraPreset>("isometric");
  const [webglError, setWebglError] = useState(false);
  const [activePin, setActivePin] = useState<{ machineId: string; pin: SensorPin } | null>(null);
  const [themeMode, setThemeMode] = useState<"light" | "dark">("light");

  const highlightedKey = highlightedIds.join(",");
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const cameraStateRef = useRef({ ...PRESET_VIEWS.isometric });

  useEffect(() => {
    const syncTheme = () => {
      setThemeMode(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  // Auto-frame camera onto the live bounding box of registered machines
  const framing = useMemo(() => {
    if (machines.length === 0) return PRESET_VIEWS.isometric;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const m of machines) {
      minX = Math.min(minX, m.position.x);
      maxX = Math.max(maxX, m.position.x);
      minZ = Math.min(minZ, m.position.z);
      maxZ = Math.max(maxZ, m.position.z);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const span = Math.max(6, Math.hypot(maxX - minX + 5, maxZ - minZ + 5));
    const dist = Math.max(12, Math.min(44, span * 1.35));
    return { yaw: 0.72, pitch: 0.56, dist, target: [cx, 1.5, cz] as [number, number, number] };
  }, [machines]);

  useEffect(() => {
    cameraStateRef.current = {
      ...framing,
      target: [...framing.target] as [number, number, number],
    };
  }, [framing]);

  const selectedMachine = useMemo(
    () => machines.find((m) => m.id === selectedId) ?? machines[0],
    [machines, selectedId]
  );

  const applyPreset = (p: CameraPreset) => {
    setPreset(p);
    const base = PRESET_VIEWS[p];
    cameraStateRef.current = {
      yaw: base.yaw,
      pitch: base.pitch,
      dist: p === "top" ? framing.dist * 1.15 : p === "line" ? Math.max(10, framing.dist * 0.72) : framing.dist,
      target: [...framing.target] as [number, number, number],
    };
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: "default",
      });
    } catch {
      setWebglError(true);
      return;
    }

    const gl = renderer.getContext();
    if (!gl || gl.isContextLost()) {
      renderer.dispose();
      setWebglError(true);
      return;
    }

    const width = Math.max(container.clientWidth || 0, 420);
    const height = Math.max(container.clientHeight || 0, compact ? 360 : 480);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    // Disable flaky PCFSoftShadowMap on headless/SwiftShader WebGL so meshes render brightly everywhere.
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const onContextError = () => setWebglError(true);
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextcreationerror", onContextError);

    const isDark = themeMode === "dark";
    const bgHex = isDark ? 0x13171b : 0xf4f4f0;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgHex);
    renderer.setClearColor(bgHex, 1);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 160);

    // Multi-point studio lighting (guaranteed crisp visibility on both hardware GPU & SwiftShader)
    const ambient = new THREE.AmbientLight(0xffffff, isDark ? 0.55 : 0.65);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xffffff, isDark ? 0x262d34 : 0xc8cdcb, isDark ? 1.15 : 1.1);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffffff, isDark ? 1.35 : 1.15);
    sun.position.set(18, 28, 20);
    scene.add(sun);

    const rim = new THREE.DirectionalLight(isDark ? 0xaec4d4 : 0xfff3e6, isDark ? 0.75 : 0.45);
    rim.position.set(-18, 14, -14);
    scene.add(rim);

    // Floor & precision Swiss grid
    const floorGeo = new THREE.PlaneGeometry(52, 34);
    const floorMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x161b20 : 0xebeae4,
      roughness: 0.92,
      metalness: 0.05,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(52, 26, isDark ? 0x2f363c : 0xc4c8c6, isDark ? 0x20262b : 0xdadbd6);
    grid.position.y = 0.01;
    scene.add(grid);

    // Track disposable resources
    const disposables: Array<{ dispose: () => void }> = [floorGeo, floorMat];
    const interactiveMeshes: THREE.Object3D[] = [];
    const animatedRefs: Array<{ id: string; group: THREE.Group; status: MachineAsset["status"] }> = [];
    const customAssemblies: BuiltTwinAssembly[] = [];
    const hlSet = new Set(highlightedIds);

    // Build dependency flow lines between machines
    machines.forEach((m) => {
      m.dependencies.forEach((depId) => {
        const target = machines.find((x) => x.id === depId);
        if (!target) return;
        const pts = [
          new THREE.Vector3(m.position.x, 0.08, m.position.z),
          new THREE.Vector3(target.position.x, 0.08, target.position.z),
        ];
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const lineHit = hlSet.has(m.id) || hlSet.has(target.id);
        const lineMat = new THREE.LineBasicMaterial({
          color: lineHit ? 0xc9420e : isDark ? 0x4b555d : 0x8d9599,
          transparent: true,
          opacity: lineHit ? 0.95 : 0.55,
        });
        const line = new THREE.Line(lineGeo, lineMat);
        scene.add(line);
        disposables.push(lineGeo, lineMat);
      });
    });

    // Build equipment instances
    machines.forEach((m) => {
      const isSel = m.id === selectedRef.current;
      const isHl = hlSet.has(m.id);
      const bColor = statusHex(m.status, isHl);

      const bodyMat = new THREE.MeshStandardMaterial({
        color: isDark ? 0x9aa4ab : 0xd8dcda,
        roughness: 0.42,
        metalness: 0.35,
      });
      const darkMat = new THREE.MeshStandardMaterial({
        color: isDark ? 0x2e353b : 0x2a3034,
        roughness: 0.55,
        metalness: 0.45,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: isSel || isHl ? 0xb93c0a : isDark ? 0x5c666e : 0x7a8388,
        roughness: 0.35,
        metalness: 0.4,
      });
      const beaconMat = new THREE.MeshStandardMaterial({
        color: bColor,
        emissive: bColor,
        emissiveIntensity: m.status === "critical" || m.status === "warning" || isHl ? 0.85 : 0.3,
        roughness: 0.25,
      });
      disposables.push(bodyMat, darkMat, accentMat, beaconMat);

      let eq: THREE.Group;
      if (m.geometrySpec && Array.isArray(m.geometrySpec.primitives) && m.geometrySpec.primitives.length > 0) {
        const built = buildDynamicTwinAssembly(m.geometrySpec, {
          machineId: m.id,
          isDark,
          showPins: true,
        });
        eq = built.group;
        customAssemblies.push(built);
      } else {
        eq = buildEquipmentMesh(m.archetype, bodyMat, darkMat, accentMat, beaconMat);
      }
      eq.position.set(m.position.x, 0, m.position.z);
      if (m.position.rotation) eq.rotation.y = m.position.rotation;

      // Selection / blast-radius floor ring
      if (isSel || isHl) {
        const ringGeo = new THREE.RingGeometry(2.05, 2.32, 32);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xb93c0a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: isSel ? 0.95 : 0.55,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.04;
        eq.add(ring);
        disposables.push(ringGeo, ringMat);
      }

      eq.traverse((child) => {
        if (!child.userData.machineId) child.userData.machineId = m.id;
        if (child instanceof THREE.Mesh) interactiveMeshes.push(child);
      });

      scene.add(eq);
      animatedRefs.push({ id: m.id, group: eq, status: m.status });
    });

    // Pointer orbit/zoom + click selection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let isDragging = false;
    let dragDist = 0;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      isDragging = true;
      dragDist = 0;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      dragDist += Math.hypot(dx, dy);
      lastX = e.clientX;
      lastY = e.clientY;
      cameraStateRef.current.yaw -= dx * 0.006;
      cameraStateRef.current.pitch = Math.max(0.18, Math.min(1.48, cameraStateRef.current.pitch + dy * 0.006));
    };
    const onUp = (e: PointerEvent) => {
      isDragging = false;
      if (dragDist < 5) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(interactiveMeshes, false);
        const hitObj = hits[0]?.object;
        const hitId = hitObj?.userData?.machineId as string | undefined;
        const hitPin = hitObj?.userData?.sensorPin as SensorPin | undefined;
        if (hitId) {
          onSelectRef.current(hitId);
          setActivePin(hitPin ? { machineId: hitId, pin: hitPin } : null);
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cameraStateRef.current.dist = Math.max(10, Math.min(48, cameraStateRef.current.dist + e.deltaY * 0.02));
    };

    const dom = renderer.domElement;
    dom.style.cursor = "grab";
    dom.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth || 800;
      const h = container.clientHeight || 480;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Immediately position camera & render frame 0 synchronously before rAF
    {
      const st = cameraStateRef.current;
      camera.position.set(
        st.target[0] + Math.sin(st.yaw) * Math.cos(st.pitch) * st.dist,
        st.target[1] + Math.sin(st.pitch) * st.dist,
        st.target[2] + Math.cos(st.yaw) * Math.cos(st.pitch) * st.dist
      );
      camera.lookAt(st.target[0], st.target[1], st.target[2]);
      try {
        renderer.render(scene, camera);
      } catch {
        setWebglError(true);
        return;
      }
    }

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      // Update camera from spherical state
      const st = cameraStateRef.current;
      const tx = st.target[0];
      const ty = st.target[1];
      const tz = st.target[2];
      camera.position.set(
        tx + Math.sin(st.yaw) * Math.cos(st.pitch) * st.dist,
        ty + Math.sin(st.pitch) * st.dist,
        tz + Math.cos(st.yaw) * Math.cos(st.pitch) * st.dist
      );
      camera.lookAt(tx, ty, tz);

      // Subtle living motion on machines & warning beacons
      animatedRefs.forEach(({ group, status }, i) => {
        const ram = group.getObjectByName("animated_ram");
        if (ram) ram.position.y = 2.0 + Math.sin(t * 2.2 + i) * 0.28;
        const rotor = group.getObjectByName("animated_rotor");
        if (rotor) rotor.rotation.x = t * 1.4;
        const tote = group.getObjectByName("animated_tote");
        if (tote) tote.position.x = -1.0 + ((t * 0.45) % 2.0);
        const beacon = group.getObjectByName("status_beacon");
        if (beacon && (status === "critical" || status === "warning")) {
          const s = 1 + Math.sin(t * 5.0) * 0.16;
          beacon.scale.set(s, s, s);
        }
      });
      customAssemblies.forEach((a) => a.animate(t));

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      dom.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      dom.removeEventListener("wheel", onWheel);
      dom.removeEventListener("webglcontextlost", onContextLost);
      dom.removeEventListener("webglcontextcreationerror", onContextError);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      customAssemblies.forEach((a) => a.dispose());
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [machines, selectedId, highlightedKey, compact, themeMode]);

  return (
    <div className={`${styles.viewport} ${compact ? styles.viewportCompact : ""}`}>
      {!webglError ? (
        <div ref={mountRef} className={styles.fill} />
      ) : (
        <svg viewBox="0 0 800 420" className={styles.svgFallback}>
          <defs>
            <pattern id="floorGrid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path d="M 40 0 L 0 0 0 40" fill="none" stroke="var(--t-rule)" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="800" height="420" fill="url(#floorGrid)" />
          {machines.map((m) => {
            const x = 400 + m.position.x * 24;
            const y = 220 + m.position.z * 26;
            const isSel = m.id === selectedId || highlightedIds.includes(m.id);
            return (
              <g key={m.id} onClick={() => onSelect(m.id)} style={{ cursor: "pointer" }}>
                <rect
                  x={x - 38}
                  y={y - 20}
                  width="76"
                  height="40"
                  fill="var(--t-tile)"
                  stroke={isSel ? "var(--t-accent)" : "var(--t-ink)"}
                  strokeWidth={isSel ? 2 : 1}
                />
                <text x={x} y={y - 2} textAnchor="middle" fontSize="11" fontFamily="monospace" fill="var(--t-ink)">
                  {m.id}
                </text>
                <text x={x} y={y + 12} textAnchor="middle" fontSize="10" fontFamily="monospace" fill="var(--t-muted)">
                  {m.archetype.toUpperCase()} · {m.healthScore !== null ? `${m.healthScore}%` : "—"}
                </text>
              </g>
            );
          })}
          <text x="16" y="404" fontSize="10" fontFamily="monospace" fill="var(--t-muted)">
            WEBGL FALLBACK · 2D FLOOR SCHEMATIC (CLICK ANY ASSET)
          </text>
        </svg>
      )}

      {/* Camera preset controls */}
      <div className={styles.hudTopLeft}>
        <div className={styles.segBar}>
          <button type="button" className={`${styles.segBtn} ${preset === "isometric" ? styles.segBtnActive : ""}`} onClick={() => applyPreset("isometric")}>
            <Maximize2 size={11} /> Isometric
          </button>
          <button type="button" className={`${styles.segBtn} ${preset === "top" ? styles.segBtnActive : ""}`} onClick={() => applyPreset("top")}>
            <Crosshair size={11} /> Top
          </button>
          <button type="button" className={`${styles.segBtn} ${preset === "line" ? styles.segBtnActive : ""}`} onClick={() => applyPreset("line")}>
            <RotateCcw size={11} /> Line Focus
          </button>
        </div>
      </div>

      {!compact && (
        <div className={styles.hudTopRight}>
          <span className={styles.badge}>DRAG · SCROLL · CLICK ASSET</span>
        </div>
      )}

      {selectedMachine && (
        <div className={styles.hudBottom}>
          <div className={styles.hudCard}>
            <div className={styles.between} style={{ gap: 16 }}>
              <strong className={styles.num}>
                {selectedMachine.id} · {selectedMachine.code}
              </strong>
              <span className={`${styles.badge} ${selectedMachine.status === "critical" ? styles.badgeCritical : selectedMachine.status === "warning" ? styles.badgeAccent : ""}`}>
                {selectedMachine.status}
              </span>
            </div>
            <div style={{ fontSize: 12, marginTop: 3 }}>{selectedMachine.name}</div>
            <div className={styles.row} style={{ marginTop: 6, gap: 12 }}>
              <span className={styles.num}>
                <span className={styles.muted}>HLTH</span> {selectedMachine.healthScore !== null ? `${selectedMachine.healthScore}%` : "—"}
              </span>
              <span className={styles.num}>
                <span className={styles.muted}>RUL</span> {selectedMachine.rulHours !== null ? `${selectedMachine.rulHours}h` : "—"}
              </span>
              <span className={styles.num}>
                <span className={styles.muted}>LINK</span> {selectedMachine.protocol}
              </span>
            </div>
          </div>

          {activePin && (
            <div className={`${styles.hudCard} ${styles.hudCardInk}`}>
              <span className={`${styles.badge} ${styles.badgeLive}`}>3D SENSOR PIN</span>
              <div className={`${styles.num} ${styles.hudPinTitle}`}>
                {activePin.machineId} · {activePin.pin.label}
              </div>
              <div className={styles.muted}>
                Signal: {activePin.pin.signal_name} ({activePin.pin.unit})
              </div>
            </div>
          )}

          {highlightedIds.length > 0 && (
            <div className={`${styles.hudCard} ${styles.hudCardAccent}`}>
              <span className={`${styles.badge} ${styles.badgeAccent}`}>BLAST RADIUS ACTIVE</span>
              <div className={`${styles.muted} ${styles.mtSm}`}>
                {highlightedIds.length} asset(s) highlighted in cascade path
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
