"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { CheckCircle2, ImagePlus, Lock, Sparkles, Upload, X } from "lucide-react";
import {
  INDUSTRIES,
  SUPPORTED_LANGUAGES,
  materializeTwins,
  synthesizeTwin,
  type IndustryId,
  type MachineAsset,
  type SynthesizeTwinResponse,
} from "@/lib/twinApi";
import { buildDynamicTwinAssembly } from "./DynamicMeshBuilder";
import styles from "./twins.module.css";

interface TwinSynthesizerProps {
  open: boolean;
  onClose: () => void;
  onMaterialized: (assets: MachineAsset[], message: string) => void;
}

const EXAMPLE_CHIPS = [
  { label: "Hydraulic Stamping Press", prompt: "250-ton hydraulic stamping press with dual frame columns, servo valve manifold, and drive-end bearing sensors" },
  { label: "5-Axis CNC + Loader", prompt: "5-axis CNC machining center with rotating tool carousel paired with a part loader transfer conveyor belt" },
  { label: "Pharma Bioreactor Line", prompt: "Jacketed stainless steel pharmaceutical bioreactor with glycol cooling coil, sight glass, and agitator motor" },
];

export default function TwinSynthesizer({ open, onClose, onMaterialized }: TwinSynthesizerProps) {
  const [prompt, setPrompt] = useState(EXAMPLE_CHIPS[0].prompt);
  const [language, setLanguage] = useState("en-IN");
  const [industry, setIndustry] = useState<IndustryId>("automotive");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [matBusy, setMatBusy] = useState(false);
  const [result, setResult] = useState<SynthesizeTwinResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [webglError, setWebglError] = useState(false);
  const [themeMode, setThemeMode] = useState<"light" | "dark">("light");
  const previewRef = useRef<HTMLDivElement | null>(null);

  const activeMachine = result?.machines[activeIdx];

  useEffect(() => {
    const syncTheme = () => {
      setThemeMode(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!open || !activeMachine || !previewRef.current) return;
    const container = previewRef.current;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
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

    setWebglError(false);
    const w = container.clientWidth || 460;
    const h = container.clientHeight || 290;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = false;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const isDark = themeMode === "dark";
    const bgHex = isDark ? 0x12161a : 0xf2f2ee;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgHex);
    renderer.setClearColor(bgHex, 1);
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.5, 80);

    scene.add(new THREE.HemisphereLight(0xffffff, isDark ? 0x20262b : 0xd2d6d4, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(8, 12, 9);
    scene.add(key);

    const grid = new THREE.GridHelper(12, 12, isDark ? 0x2f363c : 0xc0c5c3, isDark ? 0x1d2328 : 0xd8dad5);
    scene.add(grid);

    const assembly = buildDynamicTwinAssembly(activeMachine.geometry_spec, {
      machineId: activeMachine.asset_code,
      isDark,
      showPins: true,
    });
    scene.add(assembly.group);

    let yaw = 0.7;
    let dragging = false;
    let lastX = 0;
    const onDown = (e: PointerEvent) => { dragging = true; lastX = e.clientX; };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      yaw -= (e.clientX - lastX) * 0.01;
      lastX = e.clientX;
    };
    const onUp = () => { dragging = false; };
    renderer.domElement.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);

    let rafId = 0;
    const clock = new THREE.Clock();
    const tick = () => {
      rafId = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();
      if (!dragging) yaw += 0.004;
      const dist = 9.2;
      camera.position.set(Math.sin(yaw) * dist, 4.4, Math.cos(yaw) * dist);
      camera.lookAt(0, 1.9, 0);
      assembly.animate(t);
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      assembly.dispose();
      renderer.dispose();
    };
  }, [open, activeMachine, themeMode]);

  if (!open) return null;

  const handleFile = (file?: File) => {
    if (!file) return;
    setImageName(file.name);
    const reader = new FileReader();
    reader.onload = () => setImagePreview(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleSynthesize = async () => {
    setBusy(true);
    setErrorMsg(null);
    const res = await synthesizeTwin({
      description: prompt,
      language,
      industry,
      image_base64: imagePreview ?? undefined,
      image_filename: imageName,
    });
    if (res.source === "OFFLINE" || res.machines.length === 0) {
      setResult(null);
      setErrorMsg(res.error ?? "AI synthesis service did not return any machine assemblies.");
    } else {
      setResult(res);
      setActiveIdx(0);
    }
    setBusy(false);
  };

  const handleMaterialize = async () => {
    if (!result) return;
    setMatBusy(true);
    setErrorMsg(null);
    const out = await materializeTwins(result.machines, false);
    if (!out.ok) {
      setErrorMsg(`Materialize failed: ${out.message}`);
      setMatBusy(false);
      return;
    }
    onMaterialized(out.created, out.message);
    setMatBusy(false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI 3D Twin Generator"
      className={styles.modalBackdrop}
    >
      <div className={`${styles.panel} ${styles.modalPanel}`}>
        <div className={styles.panelHead}>
          <div className={styles.row}>
            <Sparkles size={14} color="var(--accent)" />
            <h2 className={styles.panelTitle}>AI 3D Twin Generator · Sarvam Vision + 105B</h2>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Lock size={9} /> LIMITS PENDING APPROVAL
            </span>
          </div>
          <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={onClose}>
            <X size={12} /> Close
          </button>
        </div>

        <div className={styles.panelBody}>
          <div className={styles.grid2}>
            {/* Left: Multimodal Inputs */}
            <div className={styles.stack}>
              <div>
                <label className={styles.label}>Quick Example Presets</label>
                <div className={styles.row}>
                  {EXAMPLE_CHIPS.map((c) => (
                    <button
                      key={c.label}
                      type="button"
                      className={`${styles.btn} ${styles.btnSm}`}
                      onClick={() => setPrompt(c.prompt)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.grid2}>
                <div>
                  <label className={styles.label}>Language (10 Indian + English)</label>
                  <select className={styles.select} value={language} onChange={(e) => setLanguage(e.target.value)}>
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={styles.label}>Industry Sector</label>
                  <select className={styles.select} value={industry} onChange={(e) => setIndustry(e.target.value as IndustryId)}>
                    {INDUSTRIES.map((i) => (
                      <option key={i.id} value={i.id}>{i.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className={styles.label}>Machine / Line Description</label>
                <textarea
                  className={styles.textarea}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe machine geometry, parts, axes, sensors, or upload a photo/nameplate..."
                />
              </div>

              <div>
                <label className={styles.label}>Optional Photo / Diagram / Nameplate</label>
                <label className={styles.dropzone}>
                  <div className={styles.row}>
                    {imagePreview ? <ImagePlus size={16} /> : <Upload size={16} />}
                    <span className={styles.muted}>
                      {imageName ? `Attached: ${imageName}` : "Drop or choose machine photo / P&ID / nameplate"}
                    </span>
                  </div>
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                </label>
                {imagePreview && (
                  <img
                    src={imagePreview}
                    alt="Uploaded equipment reference"
                    className={styles.previewImg}
                  />
                )}
              </div>

              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy} onClick={handleSynthesize}>
                <Sparkles size={13} /> {busy ? "Synthesizing 3D Assembly…" : "Synthesize 3D Digital Twin"}
              </button>

              {errorMsg && (
                <div className={styles.notice} role="alert">
                  <Lock size={13} color="var(--t-accent)" style={{ flexShrink: 0 }} />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>

            {/* Right: Live Orbiting 3D Preview + Spec Breakdown */}
            <div className={styles.stack}>
              <div className={styles.previewBox}>
                {activeMachine ? (
                  <>
                    {!webglError ? (
                      <div ref={previewRef} className={styles.fill} />
                    ) : (
                      <div className={styles.previewEmpty}>
                        <div>
                          <div className={styles.num}>{activeMachine.asset_code} · {activeMachine.archetype.toUpperCase()}</div>
                          <div className={`${styles.muted} ${styles.mtSm}`}>
                            WebGL unavailable — {activeMachine.geometry_spec.primitives.length} procedural parts ready to materialize.
                          </div>
                        </div>
                      </div>
                    )}
                    <div className={styles.hudTopLeft}>
                      <span className={`${styles.badge} ${styles.badgeLive}`}>
                        {result?.provider.toUpperCase()} · {activeMachine.geometry_spec.primitives.length} PARTS
                      </span>
                      <span className={styles.badge}>
                        {activeMachine.geometry_spec.sensor_pins.length} SENSOR PINS
                      </span>
                    </div>
                  </>
                ) : (
                  <div className={styles.previewEmpty}>
                    <div>
                      <Sparkles size={22} color="var(--t-muted)" />
                      <div className={`${styles.muted} ${styles.mtSm}`}>
                        Click <strong>Synthesize 3D Digital Twin</strong> to generate a live-orbiting procedural Three.js assembly with sensor pins.
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {result && activeMachine && (
                <>
                  {result.machines.length > 1 && (
                    <div className={styles.segBar}>
                      {result.machines.map((m, i) => (
                        <button
                          key={m.asset_code}
                          type="button"
                          className={`${styles.segBtn} ${i === activeIdx ? styles.segBtnActive : ""}`}
                          onClick={() => setActiveIdx(i)}
                        >
                          {m.asset_code} · {m.archetype}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className={styles.panel}>
                    <div className={styles.panelBody}>
                      <div className={styles.between}>
                        <strong className={styles.num}>{activeMachine.asset_code} · {activeMachine.name}</strong>
                        <span className={styles.badge}>{activeMachine.connector_hint.protocol}</span>
                      </div>
                      <div className={`${styles.muted} ${styles.mtSm}`}>
                        KG Links: {activeMachine.kg_links.spare_parts.join(", ")} · Lessons: {activeMachine.kg_links.matched_lessons.join(", ")}
                      </div>
                      <div className={styles.mtSm}>
                        <div className={styles.label}>Proposed Signals (Limits Require Engineer Sign-Off)</div>
                        <div className={styles.row}>
                          {activeMachine.recommended_signals.map((sig) => (
                            <span key={sig.name} className={`${styles.badge} ${styles.badgeAccent}`}>
                              {sig.name}{sig.proposed_limit !== null ? ` ≤ ${sig.proposed_limit}` : ""} {sig.unit}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <button type="button" className={`${styles.btn} ${styles.btnAccent}`} disabled={matBusy} onClick={handleMaterialize}>
                    <CheckCircle2 size={13} />
                    {matBusy ? "Materializing…" : `Approve & Materialize ${result.machines.length} Twin(s) onto 3D Factory`}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
