"use client";

import React, { useEffect, useState } from "react";
import { RotateCcw, Zap } from "lucide-react";
import { INDUSTRIES, sendSimulatorControl, type FaultType, type IndustryId } from "@/lib/twinApi";
import styles from "./twins.module.css";

interface SimulatorPanelProps {
  assetId: string;
  onFaultApplied?: (fault: FaultType, message: string) => void;
  onIndustrySwitch?: (industry: IndustryId) => void;
}

const FAULTS: Array<{ id: FaultType; label: string }> = [
  { id: "bearing_drift", label: "Bearing Drift" },
  { id: "thermal_runaway", label: "Thermal Runaway" },
  { id: "brief_spike", label: "Brief Spike" },
  { id: "sustained_breach", label: "Sustained Breach" },
  { id: "sensor_gap", label: "Sensor Gap" },
  { id: "reset", label: "Reset" },
];

export default function SimulatorPanel({ assetId, onFaultApplied, onIndustrySwitch }: SimulatorPanelProps) {
  const [industry, setIndustry] = useState<IndustryId>("automotive");
  const [streaming, setStreaming] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [applied,setApplied]=useState("");
  const [statusMsg, setStatusMsg] = useState("Checking simulator…");

  useEffect(() => {
    let active = true;
    setApplied("");
    setStreaming(null);
    void sendSimulatorControl({ action: "status", assetId }).then(result => {
      if (!active) return;
      setStreaming(result.streaming ?? null);
      setStatusMsg(result.ok ? "" : result.message);
    });
    return () => { active = false; };
  }, [assetId]);

  const handleStream = async (start: boolean) => {
    setBusy(true);
    const res = await sendSimulatorControl({ action: start ? "start" : "stop", assetId });
    if (res.ok) setStreaming(res.streaming ?? start);
    setStatusMsg(res.ok ? (start ? "Streaming simulated readings" : "Stream paused") : res.message);
    setBusy(false);
  };

  const handleIndustry = async (next: IndustryId) => {
    setBusy(true);
    const res = await sendSimulatorControl({ action: "industry", industry: next, assetId });
    setStatusMsg(`${res.source}: ${res.message}`);
    if (res.ok) {
      setIndustry(next);
      onIndustrySwitch?.(next);
    }
    setBusy(false);
  };

  const handleFault = async (fault: FaultType) => {
    setBusy(true);
    const res = await sendSimulatorControl({
      action: fault === "reset" ? "clear" : "inject",
      assetId,
      fault,
    });
    setStatusMsg(`${res.source}: ${res.message}`);
    setApplied(res.ok?fault:"");
    if (res.ok) onFaultApplied?.(fault, res.message);
    setBusy(false);
  };

  return (
    <div className={styles.simBar}>
      <div className={styles.row}>
        <span className={styles.badge}>
          <span className={styles.badgeDot} /> SIMULATOR · {streaming === null ? "STATUS UNKNOWN" : streaming ? "RUNNING" : "PAUSED"}
        </span>
        <select
          className={styles.select}
          style={{ width: 165, height: 28, padding: "0 8px", fontSize: 12 }}
          value={industry}
          onChange={(e) => handleIndustry(e.target.value as IndustryId)}
          aria-label="Simulator industry template"
          disabled={busy || streaming === null}
        >
          {INDUSTRIES.map((ind) => (
            <option key={ind.id} value={ind.id}>
              {ind.label}
            </option>
          ))}
        </select>
        <button type="button" className={styles.twinSwitch} disabled={busy || streaming === null}
          role="switch" aria-checked={!!streaming} aria-label="Selected machine stream"
          onClick={() => handleStream(!streaming)}>
          <span aria-hidden="true"/>Stream · {streaming ? "On" : "Off"}
        </button>
      </div>

      <div className={styles.row}>
        <span className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 11 }}>
          INJECT ON {assetId}:
        </span>
        {FAULTS.map((f) => (
          <button
            key={f.id} data-fault={f.id} data-applied={!busy && applied===f.id}
            type="button"
            disabled={busy || streaming !== true}
            className={`${styles.btn} ${styles.btnSm} ${f.id === "bearing_drift" || f.id === "thermal_runaway" ? styles.btnAccent : ""}`}
            onClick={() => handleFault(f.id)}
          >
            {f.id === "reset" ? <RotateCcw size={10} /> : <Zap size={10} />}
            {f.label}
          </button>
        ))}
      </div>

      <div className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 11, width: "100%" }}>
        {statusMsg}
      </div>
    </div>
  );
}
