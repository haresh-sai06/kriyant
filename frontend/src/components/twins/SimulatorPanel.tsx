"use client";

import React, { useState } from "react";
import { Play, RotateCcw, Square, Zap } from "lucide-react";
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
  const [streaming, setStreaming] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("Simulator ready · Modbus TCP :5020");

  const handleStream = async (start: boolean) => {
    setBusy(true);
    const res = await sendSimulatorControl({ action: start ? "start" : "stop" });
    setStreaming(start);
    setStatusMsg(`${res.source}: ${start ? "Streaming live protocol frames" : "Stream paused"}`);
    setBusy(false);
  };

  const handleIndustry = async (next: IndustryId) => {
    setIndustry(next);
    setBusy(true);
    const res = await sendSimulatorControl({ action: "industry", industry: next });
    setStatusMsg(`${res.source}: ${res.message}`);
    onIndustrySwitch?.(next);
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
    onFaultApplied?.(fault, res.message);
    setBusy(false);
  };

  return (
    <div className={styles.simBar}>
      <div className={styles.row}>
        <span className={styles.badge}>
          <span className={styles.badgeDot} /> SIMULATOR · {streaming ? "RUNNING" : "PAUSED"}
        </span>
        <select
          className={styles.select}
          style={{ width: 165, height: 28, padding: "0 8px", fontSize: 11.5 }}
          value={industry}
          onChange={(e) => handleIndustry(e.target.value as IndustryId)}
          aria-label="Simulator industry template"
        >
          {INDUSTRIES.map((ind) => (
            <option key={ind.id} value={ind.id}>
              {ind.label}
            </option>
          ))}
        </select>
        <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={busy} onClick={() => handleStream(!streaming)}>
          {streaming ? <Square size={11} /> : <Play size={11} />}
          {streaming ? "Stop Stream" : "Start Stream"}
        </button>
      </div>

      <div className={styles.row}>
        <span className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 10.5 }}>
          INJECT ON {assetId}:
        </span>
        {FAULTS.map((f) => (
          <button
            key={f.id}
            type="button"
            disabled={busy}
            className={`${styles.btn} ${styles.btnSm} ${f.id === "bearing_drift" || f.id === "thermal_runaway" ? styles.btnAccent : ""}`}
            onClick={() => handleFault(f.id)}
          >
            {f.id === "reset" ? <RotateCcw size={10} /> : <Zap size={10} />}
            {f.label}
          </button>
        ))}
      </div>

      <div className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 10.5, width: "100%" }}>
        {statusMsg}
      </div>
    </div>
  );
}
