"use client";

import {useRouter} from "next/navigation";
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
  target?: {id:string;label:string;industry:string};
  onClose: () => void;
  onMaterialized: (assets: MachineAsset[], message: string) => void;
}

export default function TwinSynthesizer({ open, onClose, onMaterialized, target }: TwinSynthesizerProps) {
  const router=useRouter();
  const [prompt, setPrompt] = useState("");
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
    const bounds=new THREE.Box3().setFromObject(assembly.group);
    const center=bounds.getCenter(new THREE.Vector3());
    const radius=bounds.getBoundingSphere(new THREE.Sphere()).radius;
    const resize=new ResizeObserver(()=>{
      const width=container.clientWidth, height=container.clientHeight;
      if(!width||!height)return;
      camera.aspect=width/height;
      camera.updateProjectionMatrix();
      renderer.setSize(width,height);
    });
    resize.observe(container);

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
      const dist = Math.max(1.5, radius * 2.85 / Math.min(camera.aspect,1));
      camera.position.set(Math.sin(yaw)*dist,dist*.35,Math.cos(yaw)*dist).add(center);
      camera.lookAt(center);
      assembly.animate(t);
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      resize.disconnect();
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
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>4_000_000){
      setErrorMsg("Choose a PNG, JPEG or WebP image under 4 MB."); return;
    }
    setResult(null);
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
      industry:target ? target.industry as IndustryId : industry,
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
    const out = await materializeTwins(result.machines, false, target?.id);
    if (!out.ok) {
      setErrorMsg(`Materialize failed: ${out.message}`);
      setMatBusy(false);
      return;
    }
    onMaterialized(out.created, out.message);
    if(!target && out.created.length) router.push("/factory?workflow=review");
    setMatBusy(false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="3D model preview"
      className={`${styles.modalBackdrop} ${styles.modelBackdrop}`}
    >
      <div className={`${styles.panel} ${styles.modalPanel}`}>
        <div className={styles.panelHead}>
          <div className={styles.row}>
            <Sparkles size={14} color="var(--accent)" />
            <h2 className={styles.panelTitle}>3D model preview</h2>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Lock size={9} /> ILLUSTRATIVE MODEL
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
              <p className={styles.muted}>
                {target ? "Attach a model to "+target.label+". " : ""}
                Generating a preview sends the description and any selected image to Sarvam.
                Dimensions are estimates. The model does not set operating limits.
              </p>
              <div className={styles.grid2}>
                <div>
                  <label className={styles.label}>Language (10 Indian + English)</label>
                  <select className={styles.select} value={language} onChange={(e) => setLanguage(e.target.value)}>
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.label}</option>
                    ))}
                  </select>
                </div>
                {!target&&<div>
                  <label className={styles.label}>Industry Sector</label>
                  <select className={styles.select} value={industry} onChange={(e) => setIndustry(e.target.value as IndustryId)}>
                    {INDUSTRIES.map((i) => (
                      <option key={i.id} value={i.id}>{i.label}</option>
                    ))}
                  </select>
                </div>}
              </div>

              <div>
                <label className={styles.label}>Equipment description</label>
                <textarea
                  className={styles.textarea}
                  value={prompt}
                  aria-label="Equipment description" onChange={(e) => {setPrompt(e.target.value);setResult(null);}}
                  placeholder="Describe machine geometry, parts, axes, sensors, or upload a photo/nameplate..."
                />
              </div>

              <div>
                <label className={styles.label}>Optional Photo / Diagram / Nameplate</label>
                <label className={styles.dropzone}>
                  <div className={styles.row}>
                    {imagePreview ? <ImagePlus size={16} /> : <Upload size={16} />}
                    <span className={styles.muted}>
                      {imageName ? `Attached: ${imageName}` : "Choose an equipment photo"}
                    </span>
                  </div>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    style={{ display: "none" }}
                    onChange={(e) => handleFile(e.target.files?.[0])}
                  />
                </label>
                {imagePreview && <button type="button" className={styles.btn} onClick={()=>{setImagePreview(null);setImageName(undefined);setResult(null)}}>Remove photo</button>}
                {imagePreview && (
                  <img
                    src={imagePreview}
                    alt="Uploaded equipment reference"
                    className={styles.previewImg}
                  />
                )}
              </div>

              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={busy||(!prompt.trim()&&!imagePreview)} data-preview-twin onClick={handleSynthesize}>
                <Sparkles size={13} /> {busy ? "Synthesizing 3D Assembly…" : "Generate preview"}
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
                        {result?.provider==="sarvam_live"?"Sarvam":activeMachine.geometry_spec.reference?"Manufacturer reference":"Template"} · {activeMachine.geometry_spec.primitives.length} PARTS
                      </span>
                      <span className={styles.badge}>
                        {activeMachine.geometry_spec.sensor_pins.length} SENSOR PINS
                      </span>
                      {activeMachine.geometry_spec.reference && <a
                        className={styles.badge}
                        href={activeMachine.geometry_spec.reference.source_url}
                        target="_blank" rel="noreferrer">
                        {activeMachine.geometry_spec.reference.model} specs · Approximate geometry
                      </a>}
                    </div>
                  </>
                ) : (
                  <div className={styles.previewEmpty}>
                    <div>
                      <Sparkles size={22} color="var(--t-muted)" />
                      <div className={`${styles.muted} ${styles.mtSm}`}>
                        Click <strong>Generate preview</strong> to generate an interactive 3D model.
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
                      <p className={styles.muted}>Review the shape before saving. Live readings and monitoring rules stay unchanged.</p>
                    </div>
                  </div>

                  <button type="button" className={`${styles.btn} ${styles.btnAccent}`} disabled={matBusy} data-save-twin onClick={handleMaterialize}>
                    <CheckCircle2 size={13} />
                    {matBusy ? "Saving…" : target ? "Attach model to twin" : "Save to 3D factory"}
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
