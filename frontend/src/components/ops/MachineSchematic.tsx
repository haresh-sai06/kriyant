"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { SchematicKind } from "@/lib/ops/machine";
import styles from "./ops.module.css";

export interface SchematicSignal {
  signalId: string;
  code: string;
  componentId?: string | null;
}

/**
 * Illustrative press or arm. Signal hotspots stay in a labelled list unless a
 * confirmed component id was stored. Coordinates are not sensor locations.
 */
export function MachineSchematic({
  kind,
  signals,
  selectedId,
  onSelect,
}: {
  kind: SchematicKind;
  signals: SchematicSignal[];
  selectedId: string | null;
  onSelect: (signalId: string) => void;
}) {
  const titleId = useId();
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"flat" | "webgl">("flat");
  const [webgl, setWebgl] = useState<"unknown" | "ready" | "absent">("unknown");
  const [yaw, setYaw] = useState(0.4);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    setWebgl(gl ? "ready" : "absent");
  }, []);

  useEffect(() => {
    if (view !== "webgl" || kind === "generic" || !host.current) return;
    let disposed = false;
    let cleanup = () => {};
    const parent = host.current;
    import("three")
      .then((THREE) => {
        if (disposed || !parent.isConnected) return;
        const width = Math.max(280, parent.clientWidth);
        const height = 280;
        const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "low-power" });
        renderer.setSize(width, height);
        renderer.setPixelRatio(1);
        parent.replaceChildren(renderer.domElement);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 40);
        camera.position.set(Math.sin(yaw) * 6 * scale, 2.2, Math.cos(yaw) * 6 * scale);
        camera.lookAt(0, 0.6, 0);
        scene.add(new THREE.AmbientLight(0xffffff, 0.85));
        const light = new THREE.DirectionalLight(0xffffff, 0.6);
        light.position.set(2, 4, 3);
        scene.add(light);
        const material = new THREE.MeshStandardMaterial({ color: 0x006e65, roughness: 0.72, metalness: 0.05 });
        const steel = new THREE.MeshStandardMaterial({ color: 0x475e66, roughness: 0.6, metalness: 0.15 });
        if (kind === "press") {
          scene.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.28, 1.4), steel).translateY(0));
          scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), steel).translateY(1.2).translateX(-0.9));
          scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.2, 0.28), steel).translateY(1.2).translateX(0.9));
          scene.add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 1.2), steel).translateY(2.3));
          scene.add(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 0.7), material).translateY(1.7));
        } else {
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.3, 16), steel);
          base.position.y = 0.15;
          scene.add(base);
          const upper = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.1, 0.22), material);
          upper.position.set(0.15, 0.9, 0);
          upper.rotation.z = -0.5;
          scene.add(upper);
          const fore = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 0.16), steel);
          fore.position.set(0.85, 1.35, 0);
          fore.rotation.z = 0.7;
          scene.add(fore);
        }
        const renderOnce = () => {
          camera.position.set(Math.sin(yaw) * 6 * scale, 2.2, Math.cos(yaw) * 6 * scale);
          camera.lookAt(0, 0.6, 0);
          renderer.render(scene, camera);
        };
        renderOnce();
        const onLost = (event: Event) => {
          event.preventDefault();
          setView("flat");
          setWebgl("absent");
        };
        renderer.domElement.addEventListener("webglcontextlost", onLost);
        const onHide = () => {
          if (document.hidden) renderer.setAnimationLoop(null);
        };
        document.addEventListener("visibilitychange", onHide);
        cleanup = () => {
          document.removeEventListener("visibilitychange", onHide);
          renderer.domElement.removeEventListener("webglcontextlost", onLost);
          renderer.dispose();
          scene.traverse((object) => {
            const mesh = object as { geometry?: { dispose: () => void }; material?: { dispose: () => void } | { dispose: () => void }[] };
            mesh.geometry?.dispose();
            const mat = mesh.material;
            if (Array.isArray(mat)) mat.forEach((item) => item.dispose());
            else mat?.dispose();
          });
          renderer.domElement.remove();
        };
      })
      .catch(() => setView("flat"));
    return () => {
      disposed = true;
      cleanup();
    };
  }, [view, kind, yaw, scale]);

  return (
    <figure className={styles.schematic} aria-labelledby={titleId}>
      <figcaption id={titleId}>
        {kind === "generic" ? "Labelled equipment diagram" : "Illustrative model"}
        {kind !== "generic" ? " · not a measured sensor map" : ""}
      </figcaption>
      {view === "flat" || kind === "generic" ? (
        <SchematicSvg kind={kind} selected={selectedId != null} />
      ) : (
        <div ref={host} className={styles.scene} role="img" aria-label="Illustrative model" />
      )}
      <div className={styles.row}>
        <button type="button" onClick={() => { setYaw(0.4); setScale(1); }}>Reset view</button>
        <button type="button" onClick={() => setScale((value) => Math.min(1.8, value + 0.2))}>Zoom in</button>
        <button type="button" onClick={() => setYaw((value) => value + 0.4)}>Rotate</button>
        <button type="button" onClick={() => setView("flat")}>2D diagram</button>
        {kind !== "generic" && webgl === "ready" && (
          <button type="button" onClick={() => setView("webgl")}>3D view</button>
        )}
        {webgl === "absent" && <span className={styles.note}>WebGL is unavailable. The 2D diagram stays in use.</span>}
      </div>
      <ul className={styles.hotspots} aria-label="Signals">
        {signals.map((signal) => (
          <li key={signal.signalId}>
            <button
              type="button"
              aria-pressed={signal.signalId === selectedId}
              onClick={() => onSelect(signal.signalId)}
            >
              {signal.code}
              {signal.componentId ? ` · component ${signal.componentId}` : " · no confirmed location"}
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.note}>Text alternative: choose a signal to highlight its chart and row. The drawing does not place sensors.</p>
    </figure>
  );
}

function SchematicSvg({ kind, selected }: { kind: SchematicKind; selected: boolean }) {
  const accent = selected ? "var(--ops-accent)" : "var(--ops-secondary)";
  if (kind === "arm") {
    return (
      <svg viewBox="0 0 320 180" className={styles.drawing} role="img" aria-label="Illustrative articulated arm">
        <rect x="118" y="140" width="84" height="18" rx="4" fill="none" stroke="var(--ops-ink)" />
        <line x1="160" y1="140" x2="120" y2="78" stroke={accent} strokeWidth="8" strokeLinecap="round" />
        <line x1="120" y1="78" x2="210" y2="48" stroke="var(--ops-ink)" strokeWidth="6" strokeLinecap="round" />
        <circle cx="120" cy="78" r="7" fill="var(--ops-surface)" stroke="var(--ops-ink)" />
        <text x="16" y="24" fill="var(--ops-secondary)" fontSize="12">Illustrative model</text>
      </svg>
    );
  }
  if (kind === "press") {
    return (
      <svg viewBox="0 0 320 180" className={styles.drawing} role="img" aria-label="Illustrative press">
        <rect x="40" y="24" width="240" height="16" fill="none" stroke="var(--ops-ink)" />
        <rect x="56" y="40" width="16" height="100" fill="none" stroke="var(--ops-ink)" />
        <rect x="248" y="40" width="16" height="100" fill="none" stroke="var(--ops-ink)" />
        <rect x="110" y="70" width="100" height="28" fill="none" stroke={accent} strokeWidth="2" />
        <rect x="36" y="140" width="248" height="16" fill="none" stroke="var(--ops-ink)" />
        <text x="16" y="16" fill="var(--ops-secondary)" fontSize="12">Illustrative model</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 320 120" className={styles.drawing} role="img" aria-label="Generic equipment outline">
      <rect x="24" y="24" width="272" height="72" rx="8" fill="none" stroke="var(--ops-ink)" />
      <text x="40" y="64" fill="var(--ops-secondary)" fontSize="14">Equipment class has no illustrative profile</text>
    </svg>
  );
}
