"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  AudioLines,
  Bot,
  Box,
  Cpu,
  Gauge,
  Mic,
  Play,
  Radar,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Terminal,
  Wrench,
  Zap,
} from "lucide-react";
import {
  DEMO_GATEWAYS,
  DEMO_INCIDENTS,
  DEMO_MACHINES,
  DEMO_PREDICTIONS,
  type EdgeGateway,
  type HandoverBrief,
  type IncidentSummary,
  type MachineSummary,
  type PredictionAlert,
  SUPPORTED_LANGUAGES,
  type VoiceCommandResponse,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { ENTERPRISE_TABS } from "@/components/chrome/EnterpriseRibbon";

const MODULE_DESCRIPTIONS: Record<string, string> = {
  home: "Executive KPI strip, voice dispatch, drift alerts & module launcher.",
  organisation: "Multi-plant hierarchy tree & 8-step onboarding wizard.",
  factory: "Synchronized 3D floor canvas & 2D Knowledge Graph topology.",
  "machine-twin": "Health scores, RUL degradation bands & live telemetry streams.",
  "experience-twin": "SOPs, manuals, verified technician lessons & 10-language translation.",
  "process-twin": "Shift schedules, production orders & active workflow links.",
  "agent-studio": "Voice compiler, visual multi-agent DAG & isolated replay sandbox.",
  integrations: "Edge gateways, SQLite WAL offline buffer & 10-protocol hub.",
  operations: "Incident command, SAP notifications & spoken shift handover.",
  inventory: "Spare parts stock, SAP OData sync & Knowledge Graph links.",
  intelligence: "Predictive RUL ranks, drift workbench & what-if blast radius.",
  administration: "Role matrix, approval policies, safety lockbox & audit trail.",
};

const QUICK_PROMPT =
  "Machine 12 vibration continuous ah five minutes limit cross panna maintenance team ku inform panni, spare parts availability check panni ticket create pannu";

export default function HomePage() {
  const router = useRouter();
  const { activeOrg, language, setTerminalOpen, apiSource, refreshSession } = useEnterprise();

  const [machines, setMachines] = useState<MachineSummary[]>(DEMO_MACHINES);
  const [predictions, setPredictions] = useState<PredictionAlert[]>(DEMO_PREDICTIONS);
  const [incidents, setIncidents] = useState<IncidentSummary[]>(DEMO_INCIDENTS);
  const [gateways, setGateways] = useState<EdgeGateway[]>(DEMO_GATEWAYS);
  const [handover, setHandover] = useState<HandoverBrief | null>(null);
  const [voiceText, setVoiceText] = useState(QUICK_PROMPT);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceResult, setVoiceResult] = useState<VoiceCommandResponse | null>(null);
  const [simNotice, setSimNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    const [m, p, inc, gw, ho] = await Promise.all([
      enterpriseApi.getMachines(),
      enterpriseApi.getPredictions(),
      enterpriseApi.getIncidents(),
      enterpriseApi.getGateways(),
      enterpriseApi.getHandovers(),
    ]);
    setMachines(m.data);
    setPredictions(p.data);
    setIncidents(inc.data);
    setGateways(gw.data);
    setHandover(ho.data[0] ?? null);
    setLoading(false);
  }

  useEffect(() => {
    loadDashboard();
  }, [activeOrg.id]);

  const avgHealth = machines.length
    ? Math.round(machines.reduce((acc, m) => acc + m.health_score, 0) / machines.length)
    : 0;
  const lowestRul = machines.length
    ? Math.min(...machines.map((m) => m.rul_hours))
    : 0;
  const lowestRulMachine = machines.find((m) => m.rul_hours === lowestRul);
  const openIncidents = incidents.filter((i) => i.status !== "resolved").length;
  const sapDrafts = predictions.filter((p) => p.sap_draft_id).length;
  const totalBuffered = gateways.reduce((acc, g) => acc + (g.buffer?.buffered_rows ?? 0), 0);

  async function handleVoiceSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!voiceText.trim()) return;
    setVoiceBusy(true);
    const res = await enterpriseApi.voiceCommand({
      text: voiceText.trim(),
      language,
      asset_id: "M-12",
    });
    setVoiceResult(res.data);
    setVoiceBusy(false);
  }

  async function triggerSim(action: string, fault?: string, assetId = "M-12") {
    setSimNotice(`Dispatching ${action}${fault ? ` (${fault})` : ""}…`);
    try {
      await enterpriseApi.simulatorControl({ action, fault, asset_id: assetId });
      setSimNotice(`Simulator executed: ${action}${fault ? ` → ${fault} on ${assetId}` : ""}.`);
      loadDashboard();
    } catch {
      setSimNotice("Machine Simulator offline — start `python run_enterprise.py` for live Modbus TCP fault injection.");
    }
  }

  const activeLang = SUPPORTED_LANGUAGES.find((l) => l.code === language) ?? SUPPORTED_LANGUAGES[0];

  return (
    <div className="ent-page">
      {/* Bold Architectural Header */}
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg.name}</span>
            <span className="sep">/</span>
            <span className="dim">{activeOrg.industry.toUpperCase()}</span>
            <span className="sep">/</span>
            <span className="dim">EXECUTIVE COMMAND</span>
          </div>
          <h1 className="ent-h1">Operational Command Center</h1>
          <p className="ent-lead">
            Unified fleet health, deterministic anomaly supervision, multilingual voice workflow
            compilation, and SAP S/4HANA draft readiness across {activeOrg.plant_count} plant
            {activeOrg.plant_count === 1 ? "" : "s"}.
          </p>
        </div>

        <div className="ent-header-actions">
          <button
            type="button"
            className="ent-btn"
            onClick={() => {
              refreshSession();
              loadDashboard();
            }}
          >
            <RefreshCw size={13} />
            {loading ? "Syncing…" : "Refresh"}
          </button>
          <button type="button" className="ent-btn" onClick={() => setTerminalOpen(true)}>
            <Terminal size={13} />
            Terminal
          </button>
          <Link href="/factory" className="ent-btn primary">
            <Box size={13} />
            Open 3D Factory
          </Link>
        </div>
      </header>

      {/* Live 6-KPI Hairline Strip */}
      <section className="ent-grid-hairline ent-kpi-grid" aria-label="Fleet KPIs">
        <div className="ent-kpi">
          <div className="ent-kpi-top">
            <span>Fleet Health</span>
            <Gauge size={13} />
          </div>
          <div className={`ent-kpi-val ${avgHealth < 70 ? "crit" : avgHealth < 85 ? "warn" : "ok"}`}>
            {avgHealth}%
          </div>
          <div className="ent-kpi-sub">Across {machines.length} twin assets</div>
        </div>

        <div className="ent-kpi">
          <div className="ent-kpi-top">
            <span>Active Machines</span>
            <Cpu size={13} />
          </div>
          <div className="ent-kpi-val">{machines.length}</div>
          <div className="ent-kpi-sub">
            {machines.filter((m) => m.status === "critical").length} critical ·{" "}
            {machines.filter((m) => m.status === "warning").length} drift
          </div>
        </div>

        <div className="ent-kpi">
          <div className="ent-kpi-top">
            <span>Lowest RUL</span>
            <Activity size={13} />
          </div>
          <div className={`ent-kpi-val ${lowestRul < 24 ? "accent" : ""}`}>
            {lowestRul.toFixed(1)}h
          </div>
          <div className="ent-kpi-sub">
            {lowestRulMachine ? `${lowestRulMachine.code} · ${lowestRulMachine.name}` : "Nominal"}
          </div>
        </div>

        <div className="ent-kpi">
          <div className="ent-kpi-top">
            <span>Open Incidents</span>
            <Wrench size={13} />
          </div>
          <div className={`ent-kpi-val ${openIncidents > 0 ? "crit" : "ok"}`}>{openIncidents}</div>
          <div className="ent-kpi-sub">{incidents.length} tracked this window</div>
        </div>

        <div className="ent-kpi">
          <div className="ent-kpi-top">
            <span>SAP Drafts</span>
            <ShieldCheck size={13} />
          </div>
          <div className="ent-kpi-val">{sapDrafts}</div>
          <div className="ent-kpi-sub">Awaiting human release</div>
        </div>

        <div className="ent-kpi">
          <div className="ent-kpi-top">
            <span>Edge Buffer</span>
            <Zap size={13} />
          </div>
          <div className="ent-kpi-val">{totalBuffered.toLocaleString()}</div>
          <div className="ent-kpi-sub">SQLite WAL queued rows</div>
        </div>
      </section>

      {/* Multilingual Quick Voice Command Bar */}
      <section className="ent-section" aria-label="Quick multilingual voice command">
        <form onSubmit={handleVoiceSubmit} className="ent-voice-bar">
          <span className="ent-badge accent" style={{ height: 26, paddingInline: 9 }}>
            <Mic size={11} />
            {activeLang.label}
          </span>
          <input
            id="quick-voice-input"
            className="ent-voice-input"
            value={voiceText}
            onChange={(e) => setVoiceText(e.target.value)}
            placeholder="Speak or type a monitoring rule in any of 10 Indian languages or English…"
            aria-label="Quick voice command"
          />
          <button type="submit" className="ent-btn accent sm" disabled={voiceBusy}>
            <Send size={12} />
            {voiceBusy ? "Compiling…" : "Compile Rule"}
          </button>
          <button
            type="button"
            className="ent-btn sm"
            onClick={() => router.push("/agent-studio")}
          >
            <Bot size={12} />
            Agent Studio
          </button>
        </form>

        {voiceResult && (
          <div className="ent-panel" style={{ marginTop: 10, borderLeft: "3px solid var(--accent)" }}>
            <div className="ent-between">
              <div className="ent-row">
                <span className="ent-badge accent">{voiceResult.intent}</span>
                <span className="ent-badge">{voiceResult.provider}</span>
                {voiceResult.requires_approval && (
                  <span className="ent-badge warn">Pending Human Approval</span>
                )}
              </div>
              <Link href="/agent-studio" className="ent-btn sm">
                Open in DAG Designer <ArrowUpRight size={12} />
              </Link>
            </div>
            <p className="ent-sm" style={{ marginTop: 8, color: "var(--ink)" }}>
              {voiceResult.readback}
            </p>
            {voiceResult.safety_checks && voiceResult.safety_checks.length > 0 && (
              <div className="ent-row" style={{ marginTop: 8 }}>
                {voiceResult.safety_checks.map((chk) => (
                  <span key={chk} className="ent-badge ok">
                    {chk}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main Split: Fleet Health Grid + Proactive Drift & Active Shift */}
      <section className="ent-section ent-cols-asym">
        {/* Fleet Health Mini-Grid */}
        <div className="ent-panel">
          <div className="ent-panel-head">
            <div>
              <div className="ent-panel-title">
                <Cpu size={15} />
                Fleet Health Snapshot
              </div>
              <div className="ent-panel-desc">
                Click any asset to open its full Machine Twin with RUL band and telemetry history.
              </div>
            </div>
            <Link href="/machine-twin" className="ent-btn sm">
              All Twins <ArrowUpRight size={12} />
            </Link>
          </div>

          <div className="ent-cols-2" style={{ gap: 10 }}>
            {machines.slice(0, 8).map((m) => {
              const tone =
                m.status === "critical" ? "crit" : m.status === "warning" ? "warn" : "ok";
              return (
                <Link
                  key={m.id}
                  href={`/machine-twin?asset=${encodeURIComponent(m.id)}`}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    padding: "12px 14px",
                    border: "1px solid var(--rule)",
                    borderRadius: "var(--r-sm)",
                    background: "var(--paper-elev)",
                    transition: "border-color 120ms ease",
                  }}
                >
                  <div className="ent-between">
                    <span className="ent-mono" style={{ fontSize: 12, fontWeight: 650 }}>
                      {m.code}
                    </span>
                    <span className={`ent-badge ${tone}`}>{m.status}</span>
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{m.name}</div>
                  <div className="ent-meter">
                    <div
                      className={`ent-meter-fill ${tone}`}
                      style={{ width: `${Math.max(4, Math.min(100, m.health_score))}%` }}
                    />
                  </div>
                  <div className="ent-between ent-mono ent-xs ent-muted">
                    <span>
                      Health {m.health_score}% · RUL {m.rul_hours.toFixed(0)}h
                    </span>
                    <span>
                      {m.primary_value} {m.primary_unit}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Right Rail: Drift Alerts + Active Shift Summary */}
        <div className="ent-stack">
          <div className="ent-panel">
            <div className="ent-panel-head">
              <div>
                <div className="ent-panel-title">
                  <Radar size={15} />
                  Proactive Drift Alerts
                </div>
                <div className="ent-panel-desc">
                  EWMA / CUSUM / Z-Score drift detectors (read-only on PLCs).
                </div>
              </div>
              <Link href="/intelligence" className="ent-btn sm">
                Workbench
              </Link>
            </div>

            <div className="ent-stack" style={{ gap: 10 }}>
              {predictions.map((p) => (
                <div
                  key={p.id}
                  style={{
                    padding: "11px 12px",
                    border: "1px solid var(--rule-subtle)",
                    borderLeft: `3px solid ${p.severity === "crit" ? "var(--crit)" : "var(--warn-tone)"}`,
                    borderRadius: "var(--r-sm)",
                    background: "var(--paper-elev)",
                  }}
                >
                  <div className="ent-between">
                    <span className="ent-mono" style={{ fontSize: 11.5, fontWeight: 650 }}>
                      {p.asset_id} · {p.detector}
                    </span>
                    <span className={`ent-badge ${p.severity === "crit" ? "crit" : "warn"}`}>
                      RUL {p.rul_hours.toFixed(1)}h
                    </span>
                  </div>
                  <p className="ent-xs" style={{ marginTop: 6, color: "var(--ink-secondary)", lineHeight: 1.45 }}>
                    {p.summary}
                  </p>
                  {p.sap_draft_id && (
                    <div className="ent-row" style={{ marginTop: 6 }}>
                      <span className="ent-badge info">SAP Draft: {p.sap_draft_id}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="ent-panel">
            <div className="ent-panel-head">
              <div>
                <div className="ent-panel-title">
                  <AudioLines size={15} />
                  Active Shift Handover
                </div>
                <div className="ent-panel-desc">
                  Grounded brief synthesized from verified incidents & citations.
                </div>
              </div>
              <Link href="/operations#handover" className="ent-btn sm">
                Play Audio
              </Link>
            </div>
            {handover ? (
              <div className="ent-stack" style={{ gap: 8 }}>
                <div className="ent-between ent-xs ent-mono ent-muted">
                  <span>{handover.from_shift} → {handover.to_shift}</span>
                  <span className="ent-badge">{handover.language}</span>
                </div>
                <p className="ent-sm" style={{ color: "var(--ink-secondary)", lineHeight: 1.5 }}>
                  {handover.summary}
                </p>
                <div className="ent-row">
                  <span className="ent-badge warn">{handover.unresolved_count} unresolved</span>
                  <span className="ent-badge">{handover.id}</span>
                </div>
              </div>
            ) : (
              <p className="ent-sm ent-muted">No handover brief published yet for this shift.</p>
            )}
          </div>
        </div>
      </section>

      {/* Simulator Quick-Action Bar */}
      <section className="ent-section ent-panel">
        <div className="ent-between">
          <div>
            <div className="ent-panel-title">
              <Play size={14} />
              Machine Simulator Quick Controls
            </div>
            <div className="ent-panel-desc">
              Inject protocol-level faults into the standalone Modbus TCP / OPC UA simulator (`:8030` / `:5020`).
            </div>
          </div>
          <div className="ent-row">
            <button
              type="button"
              className="ent-btn sm"
              onClick={() => triggerSim("inject", "bearing_drift", "M-12")}
            >
              <Zap size={12} /> Bearing Drift (M-12)
            </button>
            <button
              type="button"
              className="ent-btn sm"
              onClick={() => triggerSim("inject", "thermal_runaway", "FUR-01")}
            >
              Thermal Runaway (FUR-01)
            </button>
            <button
              type="button"
              className="ent-btn sm"
              onClick={() => triggerSim("inject", "sustained_breach", "M-12")}
            >
              Sustained Breach
            </button>
            <button
              type="button"
              className="ent-btn sm danger"
              onClick={() => triggerSim("clear")}
            >
              <RotateCcw size={12} /> Reset Nominal
            </button>
          </div>
        </div>
        {simNotice && (
          <div className="ent-notice" style={{ marginTop: 12 }}>
            {simNotice}
          </div>
        )}
      </section>

      {/* Jump Tiles to All 12 Modules */}
      <section className="ent-section" aria-label="All 12 platform modules">
        <div className="ent-between" style={{ marginBottom: 12 }}>
          <span className="ent-label">Platform Modules · 12 Workspaces</span>
          <span className="ent-badge">{apiSource === "live" ? "Connected to Core API" : "Demo Preview Mode"}</span>
        </div>
        <div className="ent-module-grid">
          {ENTERPRISE_TABS.map((tab, idx) => {
            const Icon = tab.icon;
            return (
              <Link key={tab.id} href={tab.href} className="ent-module-card">
                <div className="ent-module-card-head">
                  <Icon size={16} strokeWidth={1.8} />
                  <span className="ent-module-card-idx">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                </div>
                <div className="ent-module-card-title">{tab.label}</div>
                <div className="ent-module-card-desc">
                  {MODULE_DESCRIPTIONS[tab.id] ?? "Open workspace module."}
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
