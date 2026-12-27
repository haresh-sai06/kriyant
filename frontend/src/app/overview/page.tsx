"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Bot,
  Box,
  Building2,
  Cpu,
  Gauge,
  Mic,
  PlugZap,
  Radar,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  WifiOff,
  Wrench,
  Zap,
} from "lucide-react";
import {
  type EdgeGateway,
  type HandoverBrief,
  type IncidentSummary,
  type MachineSummary,
  ORG_CHANGED_EVENT,
  type PredictionAlert,
  SUPPORTED_LANGUAGES,
  type VoiceCommandResponse,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { ENTERPRISE_TABS } from "@/components/chrome/EnterpriseRibbon";
import { WorkspaceSurfaceSlot } from "@/components/spatial/WorkspaceSurfaceSlot";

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

export default function HomePage() {
  const router = useRouter();
  const {
    activeOrg,
    orgId,
    language,
    setTerminalOpen,
    apiOffline,
    apiError,
    onboardingRequired,
    loadingSession,
    refreshSession,
  } = useEnterprise();

  const [machines, setMachines] = useState<MachineSummary[]>([]);
  const [predictions, setPredictions] = useState<PredictionAlert[]>([]);
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [gateways, setGateways] = useState<EdgeGateway[]>([]);
  const [handover, setHandover] = useState<HandoverBrief | null>(null);
  const [voiceText, setVoiceText] = useState("");
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceResult, setVoiceResult] = useState<VoiceCommandResponse | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [simNotice, setSimNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!orgId || onboardingRequired || apiOffline) {
      setMachines([]);
      setPredictions([]);
      setIncidents([]);
      setGateways([]);
      setHandover(null);
      return;
    }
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
  }, [orgId, onboardingRequired, apiOffline]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const onChanged = () => loadDashboard();
    window.addEventListener(ORG_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(ORG_CHANGED_EVENT, onChanged);
  }, [loadDashboard]);

  async function handleVoiceSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!voiceText.trim()) return;
    setVoiceBusy(true);
    setVoiceError(null);
    setVoiceResult(null);
    try {
      const res = await enterpriseApi.voiceCommand({
        text: voiceText.trim(),
        language,
        asset_id: machines[0]?.id,
      });
      setVoiceResult(res);
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : "Failed to reach Voice Agent service."
      );
    } finally {
      setVoiceBusy(false);
    }
  }

  async function triggerSim(action: string, fault?: string, assetId?: string) {
    setSimNotice(`Dispatching ${action}${fault ? ` (${fault})` : ""}…`);
    try {
      await enterpriseApi.simulatorControl({ action, fault, asset_id: assetId });
      setSimNotice(`Simulator executed: ${action}${fault ? ` → ${fault}` : ""}.`);
      loadDashboard();
    } catch (err) {
      setSimNotice(
        err instanceof Error ? err.message : "Machine Simulator unreachable."
      );
    }
  }

  const activeLang = SUPPORTED_LANGUAGES.find((l) => l.code === language) ?? SUPPORTED_LANGUAGES[0];

  // ── Explicit Offline State (Zero Fake Data) ────────────────────────────────
  if (apiOffline) {
    return (
      <div className="ent-page">
        <div className="ent-panel" style={{ borderLeft: "3px solid var(--crit)", padding: "28px 30px" }}>
          <div className="ent-row" style={{ gap: 10 }}>
            <WifiOff size={20} style={{ color: "var(--crit)" }} />
            <h1 className="ent-h1" style={{ fontSize: 22 }}>Core API Unreachable</h1>
          </div>
          <p className="ent-lead" style={{ marginTop: 10 }}>
            Kriyant operates strictly on live backend data and does not fabricate fallback metrics.
            Start the enterprise stack (`python run_enterprise.py`) and reconnect.
          </p>
          {apiError && (
            <div className="ent-mono ent-xs ent-muted" style={{ marginTop: 10 }}>
              Error: {apiError}
            </div>
          )}
          <div className="ent-row" style={{ marginTop: 18 }}>
            <button type="button" className="ent-btn primary" onClick={() => refreshSession()}>
              <RefreshCw size={13} /> Retry Connection
            </button>
            <button type="button" className="ent-btn" onClick={() => setTerminalOpen(true)}>
              <Terminal size={13} /> Open Terminal
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Session Resolving Skeleton (prevents Command Center flash) ────────────
  if (loadingSession && !activeOrg) {
    return (
      <div className="ent-page" aria-label="Loading workspace session">
        <div className="ent-stack">
          <div className="ent-skeleton" style={{ height: 32, width: "42%" }} />
          <div className="ent-skeleton" style={{ height: 18, width: "68%" }} />
          <div className="ent-cols-3 ent-mt-md">
            <div className="ent-skeleton" style={{ height: 108 }} />
            <div className="ent-skeleton" style={{ height: 108 }} />
            <div className="ent-skeleton" style={{ height: 108 }} />
          </div>
          <div className="ent-skeleton ent-mt-sm" style={{ height: 76 }} />
        </div>
      </div>
    );
  }

  // ── Clean First-Run Welcome & Onboarding Launch (0 Organisations) ──────────
  if (onboardingRequired) {
    return (
      <div className="ent-page">
        <header className="ent-header" style={{ paddingBottom: 28 }}>
          <div>
            <div className="ent-eyebrow">
              <span>KRIYANT</span>
              <span className="sep">/</span>
              <span className="dim">FIRST-RUN SETUP</span>
            </div>
            <h1 className="ent-h1">Welcome to Kriyant Industrial Intelligence OS</h1>
            <p className="ent-lead">
              Your workspace is clean with zero pre-seeded data. Complete the 8-step onboarding
              wizard to register your organisation, factories, edge gateways, industrial connectors,
              machine twins, knowledge SOPs, voice languages, and governance policies.
            </p>
          </div>
          <div className="ent-header-actions">
            <Link href="/organisation?mode=onboarding" className="ent-btn accent">
              <Sparkles size={14} /> Start 8-Step Onboarding <ArrowRight size={14} />
            </Link>
          </div>
        </header>

        <section className="ent-cols-3">
          <div className="ent-panel ent-stack">
            <div className="ent-panel-title">
              <Building2 size={16} /> 1. Structure &amp; Hierarchy
            </div>
            <p className="ent-sm ent-muted">
              Define your real company, industry sector, plant sites, departments, production lines,
              warehouses, and shift calendars.
            </p>
          </div>
          <div className="ent-panel ent-stack">
            <div className="ent-panel-title">
              <PlugZap size={16} /> 2. Edge &amp; 3D Twins
            </div>
            <p className="ent-sm ent-muted">
              Bind read-only industrial connectors across 10 protocols and synthesize interactive 3D
              Digital Twins from descriptions or photos using Sarvam AI.
            </p>
          </div>
          <div className="ent-panel ent-stack">
            <div className="ent-panel-title">
              <ShieldCheck size={16} /> 3. Governance &amp; Voice
            </div>
            <p className="ent-sm ent-muted">
              Configure custom roles, independent approval gates, immutable safety invariants, and
              multilingual voice automation across 10 Indian languages + English.
            </p>
          </div>
        </section>

        <section className="ent-section ent-panel">
          <div className="ent-between">
            <div>
              <div className="ent-panel-title">Ready to launch your first plant?</div>
              <div className="ent-panel-desc">
                Every record you configure is persisted atomically to the live database.
              </div>
            </div>
            <div className="ent-row">
              <button type="button" className="ent-btn" onClick={() => setTerminalOpen(true)}>
                <Terminal size={13} /> Open Terminal
              </button>
              <Link href="/organisation?mode=onboarding" className="ent-btn primary">
                Launch Onboarding Wizard <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ── Live Onboarded Executive Command Center ────────────────────────────────
  const scores = machines.flatMap(m=>m.health_score===null?[]:[m.health_score]);
  const avgHealth = scores.length
    ? Math.round(scores.reduce((a,b)=>a+b,0)/scores.length)
    : null;
  const rulList = machines.map((m) => m.rul_hours).filter((v) => v > 0);
  const lowestRul = rulList.length ? Math.min(...rulList) : null;
  const lowestRulMachine = lowestRul != null ? machines.find((m) => m.rul_hours === lowestRul) : null;
  const openIncidents = incidents.filter((i) => i.status !== "resolved").length;
  const sapDrafts = predictions.filter((p) => p.sap_draft_id).length;
  const totalBuffered = gateways.reduce((acc, g) => acc + (g.buffer?.buffered_rows ?? 0), 0);

  return (
    <div className="ent-page">
      <WorkspaceSurfaceSlot
        surface="overview"
        title="Enterprise Command Overview"
        subtitle="Consolidated workspace summary with direct access to Enterprise, Studio, and Operations dashboards."
      >
      {/* Bold Architectural Header */}
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg?.name ?? (loadingSession ? "Loading…" : "Workspace")}</span>
            <span className="sep">/</span>
            <span className="dim">{(activeOrg?.industry ?? "PLANT").toUpperCase()}</span>
            <span className="sep">/</span>
            <span className="dim">EXECUTIVE COMMAND</span>
          </div>
          <h1 className="ent-h1">Operational Command Center</h1>
          <p className="ent-lead">
            Live fleet health, deterministic anomaly supervision, multilingual voice workflow
            compilation, and SAP S/4HANA draft readiness synced directly from your database.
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
          <div
            className={`ent-kpi-val ${
              avgHealth == null ? "" : avgHealth < 70 ? "crit" : avgHealth < 85 ? "warn" : "ok"
            }`}
          >
            {avgHealth != null ? `${avgHealth}%` : "—"}
          </div>
          <div className="ent-kpi-sub">
            {machines.length ? `Across ${machines.length} twin asset(s)` : "No assets registered"}
          </div>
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
          <div className={`ent-kpi-val ${lowestRul != null && lowestRul < 24 ? "accent" : ""}`}>
            {lowestRul != null ? `${lowestRul.toFixed(1)}h` : "—"}
          </div>
          <div className="ent-kpi-sub">
            {lowestRulMachine ? `${lowestRulMachine.code} · ${lowestRulMachine.name}` : "Awaiting forecasts"}
          </div>
        </div>

        <div className="ent-kpi">
          <div className="ent-kpi-top">
            <span>Open Incidents</span>
            <Wrench size={13} />
          </div>
          <div className={`ent-kpi-val ${openIncidents > 0 ? "crit" : "ok"}`}>{openIncidents}</div>
          <div className="ent-kpi-sub">{incidents.length} tracked in org</div>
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
          <div className="ent-kpi-sub">{gateways.length} gateway(s) registered</div>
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
            placeholder="Describe a monitoring rule in any of 10 Indian languages or English…"
            aria-label="Quick voice command"
          />
          <button type="submit" className="ent-btn accent sm" disabled={voiceBusy || !voiceText.trim()}>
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

        {voiceError && (
          <div className="ent-notice crit" style={{ marginTop: 10 }}>
            {voiceError}
          </div>
        )}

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
        <div className="ent-panel">
          <div className="ent-panel-head">
            <div>
              <div className="ent-panel-title">
                <Cpu size={15} />
                Fleet Health Snapshot
              </div>
              <div className="ent-panel-desc">
                Real registered Digital Twin assets for {activeOrg?.name}.
              </div>
            </div>
            <Link href="/machine-twin" className="ent-btn sm">
              All Twins <ArrowUpRight size={12} />
            </Link>
          </div>

          {machines.length === 0 ? (
            <div style={{ padding: "24px 12px", textAlign: "center" }}>
              <p className="ent-sm ent-muted">No machine twins registered yet in this organisation.</p>
              <div className="ent-row" style={{ justifyContent: "center", marginTop: 12 }}>
                <Link href="/factory" className="ent-btn sm primary">
                  <Sparkles size={12} /> Generate 3D Twin
                </Link>
                <Link href="/organisation?mode=onboarding" className="ent-btn sm">
                  Add in Onboarding
                </Link>
              </div>
            </div>
          ) : (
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
                    }}
                  >
                    <div className="ent-between">
                      <span className="ent-mono" style={{ fontSize: 12, fontWeight: 600 }}>
                        {m.code}
                      </span>
                      <span className={`ent-badge ${tone}`}>{m.status}</span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{m.name}</div>
                    <div className="ent-meter">
                      <div
                        className={`ent-meter-fill ${tone}`}
                        style={{ width: `${Math.max(0, Math.min(100, m.health_score??0))}%` }}
                      />
                    </div>
                    <div className="ent-between ent-mono ent-xs ent-muted">
                      <span>
                        Health {m.health_score===null?"Unavailable":m.health_score+"%"} · RUL {m.rul_hours > 0 ? `${m.rul_hours.toFixed(0)}h` : "—"}
                      </span>
                      <span>
                        {m.primary_signal}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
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

            {predictions.length === 0 ? (
              <p className="ent-sm ent-muted">
                No predictive drift alerts yet. Stream telemetry through your Edge Gateway to start RUL forecasting.
              </p>
            ) : (
              <div className="ent-stack" style={{ gap: 10 }}>
                {predictions.slice(0, 5).map((p) => (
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
                      <span className="ent-mono" style={{ fontSize: 12, fontWeight: 600 }}>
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
            )}
          </div>

          <div className="ent-panel">
            <div className="ent-panel-head">
              <div>
                <div className="ent-panel-title">
                  <AudioLines size={15} />
                  Active Shift Handover
                </div>
                <div className="ent-panel-desc">
                  Grounded brief synthesized from verified incidents &amp; citations.
                </div>
              </div>
              <Link href="/operations#handover" className="ent-btn sm">
                Open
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
              <p className="ent-sm ent-muted">No handover briefs recorded yet for this organisation.</p>
            )}
          </div>
        </div>
      </section>

      {/* Simulator Quick-Action Bar */}
      <section className="ent-section ent-panel">
        <div className="ent-between">
          <div>
            <div className="ent-panel-title">
              <Zap size={14} />
              Machine Simulator Controls
            </div>
            <div className="ent-panel-desc">
              Optional protocol-level fault injection against the standalone simulator (`:8030` / `:5020`).
            </div>
          </div>
          <div className="ent-row">
            <button
              type="button"
              className="ent-btn sm"
              onClick={() => triggerSim("inject", "bearing_drift", machines[0]?.id)}
            >
              Bearing Drift
            </button>
            <button
              type="button"
              className="ent-btn sm"
              onClick={() => triggerSim("inject", "sustained_breach", machines[0]?.id)}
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
          <span className="ent-badge ok">Live Database</span>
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
      </WorkspaceSurfaceSlot>
    </div>
  );
}
