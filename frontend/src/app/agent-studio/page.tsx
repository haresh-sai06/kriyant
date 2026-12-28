"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Save, Sparkles, Volume2, Workflow } from "lucide-react";
import WorkflowDesigner from "@/components/studio/WorkflowDesigner";
import AgentTracePanel from "@/components/studio/AgentTracePanel";
import {
  AGENT_REGISTRY,
  SUPPORTED_LANGUAGES,
  createWorkflow,
  fetchAgents,
  fetchTraces,
  fetchWorkflows,
  runVoiceCommand,
  subscribeOrgChanged,
  type AgentInfo,
  type AgentTrace,
  type DataSourceMode,
  type EnterpriseWorkflow,
} from "@/lib/twinApi";
import { AutomationSlot } from "@/components/spatial/AutomationSlot";
import { classifyExecutionEvidence, type AutomationRecord, type MonitoringState } from "@/lib/spatial/automation";
import {TwinMark} from "@/components/twins/TwinMark";
import styles from "@/components/twins/twins.module.css";

export default function AgentStudioPage() {
  const [workflows, setWorkflows] = useState<EnterpriseWorkflow[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [agents, setAgents] = useState<AgentInfo[]>(AGENT_REGISTRY);
  const [traces, setTraces] = useState<AgentTrace[]>([]);
  const [source, setSource] = useState<DataSourceMode>("LIVE");
  const [prompt, setPrompt] = useState("");
  const [language, setLanguage] = useState("en-IN");
  const [compiling, setCompiling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [voiceSummary, setVoiceSummary] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [tab, setTab] = useState<"designer" | "traces">("designer");
  useEffect(() => {
    function followRibbon() { setTab(location.hash === "#traces" ? "traces" : "designer"); }
    followRibbon();
    window.addEventListener("hashchange", followRibbon);
    return () => window.removeEventListener("hashchange", followRibbon);
  }, []);

  const loadData = useCallback(async () => {
    const [wfRes, agRes, trRes] = await Promise.all([fetchWorkflows(), fetchAgents(), fetchTraces()]);
    setWorkflows(wfRes.workflows);
    setSource(wfRes.source);
    setErrorMsg(wfRes.error ?? null);
    setAgents(agRes.agents);
    setTraces(trRes.traces);
    setActiveId((prev) =>
      wfRes.workflows.some((w) => w.id === prev) ? prev : wfRes.workflows[0]?.id ?? ""
    );
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeOrgChanged(() => { void loadData(); });
  }, [loadData]);

  const activeWorkflow = workflows.find((w) => w.id === activeId) ?? workflows[0] ?? null;

  const handleCompile = async () => {
    if (!prompt.trim()) return;
    setCompiling(true);
    setErrorMsg(null);
    const res = await runVoiceCommand(prompt.trim(), language);
    if (!res.ok) {
      setErrorMsg(`Voice command failed: ${res.error}`);
      setCompiling(false);
      return;
    }
    setVoiceSummary(`${res.provider.toUpperCase()} · ${res.summary}`);
    if (res.traces.length > 0) setTraces((prev) => [...res.traces, ...prev]);
    if (res.workflowDraft) {
      setWorkflows((prev) => [res.workflowDraft!, ...prev]);
      setActiveId(res.workflowDraft.id);
    }
    if (res.audioBase64) {
      setAudioUrl(`data:${res.audioMime ?? "audio/wav"};base64,${res.audioBase64}`);
    } else {
      setAudioUrl(null);
    }
    setCompiling(false);
  };

  const handleSaveWorkflow = async () => {
    if (!activeWorkflow) return;
    setSaving(true);
    setErrorMsg(null);
    const out = await createWorkflow(activeWorkflow);
    if (!out.ok) {
      setErrorMsg(`Could not persist workflow: ${out.error}`);
    } else {
      setVoiceSummary("Workflow persisted to database (pending independent approval).");
      void loadData();
    }
    setSaving(false);
  };

  const handleUpdateWorkflow = (updated: EnterpriseWorkflow) => {
    setWorkflows((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
  };

  const spatialRecords: AutomationRecord[] = workflows.map((wf) => {
    const isMonitor = wf.id.startsWith("monitor-");
    const wfSource = isMonitor ? "enterprise-live-monitor" : "enterprise-workflow";
    const wfState = ((wf.status as MonitoringState) || "draft");
    return {
      id: wf.id,
      name: wf.name,
      machine: wf.assetId || "Organization scope",
      machineId: wf.assetId || null,
      owner: wf.createdBy || "Studio author",
      authorId: wf.createdBy || "studio-author",
      source: wfSource,
      scopeId: "enterprise-org",
      scopeLabel: `Enterprise (${source})`,
      revision: Number.parseInt(wf.version.replace(/[^0-9]/g, ""), 10) || 1,
      draftDigest: `ent-${wf.id}-${wf.version}`,
      kind: wfState === "active" ? "deployed-monitor" : "draft",
      monitoringState: wfState,
      lastReplay: null,
      failedPrerequisite:
        !isMonitor && wfState === "active"
          ? "wf-* workflows are not evaluated by live.py monitor-* loop"
          : null,
      nextAction: "Inspect in native WorkflowDesigner",
      approvedBy: wf.approvedBy || null,
      activeVersion: wf.status === "active" ? (Number.parseInt(wf.version.replace(/[^0-9]/g, ""), 10) || 1) : null,
      runtime: classifyExecutionEvidence({
        id: wf.id,
        source: wfSource,
        monitoringState: wfState,
        activeVersion: wf.status === "active" ? (Number.parseInt(wf.version.replace(/[^0-9]/g, ""), 10) || 1) : null,
      }),
      serverReviewError: null,
      hasGraphEditor: true,
      editorHref: "/agent-studio",
    };
  });

  return (
    <AutomationSlot
      records={spatialRecords}
      scopeLabel={`Enterprise (${source})`}
      sourceHeading="Enterprise Workflows & Live Monitors"
      onOpenClassicGraph={(id) => setActiveId(id)}
    >
    <div className={styles.page} data-studio="agent-studio">
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>WORKFLOW DESIGN</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>{source}</span>
          </div>
          <h1 className={styles.title}>Automation studio</h1>
          <p className={styles.subtitle}>Describe a workflow, review its steps and test it before activation.</p>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.segBar}>
            <button type="button" className={`${styles.segBtn} ${tab === "designer" ? styles.segBtnActive : ""}`} onClick={() => setTab("designer")}>
              <Workflow size={12} /> Workflow Designer
            </button>
            <button type="button" className={`${styles.segBtn} ${tab === "traces" ? styles.segBtnActive : ""}`} onClick={() => setTab("traces")}>
              Agents & traces
            </button>
          </div>
        </div>
        <TwinMark surface="agent-studio"/>
      </header>

      {errorMsg && <div className={styles.notice} style={{ marginBottom: 14 }}><span>{errorMsg}</span></div>}

      <section className={styles.panel} style={{ marginBottom: 14 }}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><Sparkles size={13} /> Describe the automation</h2>
          <div className={styles.row}>
            <select className={styles.select} style={{ width: 190, height: 28, padding: "0 8px" }} value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Voice command language">
              {SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
            {workflows.length > 0 && (
              <select className={styles.select} style={{ width: 220, height: 28, padding: "0 8px" }} value={activeWorkflow?.id ?? ""} onChange={(e) => setActiveId(e.target.value)} aria-label="Active workflow selector">
                {workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.reviewBar}>
            <small>Start with an example</small>
            {[["Maintenance","When vibration exceeds the approved limit for five minutes, check spare stock and draft a maintenance request."],
              ["Shift briefing","Prepare a shift handover with open incidents and unresolved maintenance requests."],
              ["Stock review","List spare parts below minimum stock and draft a replenishment request for review."]].map(([name,text])=>
              <button type="button" key={name} className={styles.btn} disabled={compiling} onClick={()=>setPrompt(old=>old.trim()?old+"\n"+text:text)}>{name}</button>)}
          </div>
          <div className={styles.commandEntry}>
            <textarea
              className={styles.textarea}
              style={{ minHeight: 54, flex: 1 }}
              aria-label="Automation instruction" value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder='Describe an automation in Tamil, Tanglish, Hindi, or English (e.g. "If Press vibration stays above limit for 5 minutes, check spare stock and draft a SAP notification")'
            />
            <div className={styles.stack} style={{ gap: 6, width: 180, flexShrink: 0 }}>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} style={{ justifyContent: "center" }} disabled={compiling || !prompt.trim()} onClick={handleCompile}>
                <Sparkles size={13} /> {compiling ? "Compiling…" : "Compile DAG"}
              </button>
              {activeWorkflow && activeWorkflow.id.startsWith("draft-") && (
                <button type="button" className={styles.btn} style={{ justifyContent: "center" }} disabled={saving} onClick={handleSaveWorkflow}>
                  <Save size={13} /> {saving ? "Saving…" : "Save to DB"}
                </button>
              )}
            </div>
          </div>

          {voiceSummary && (
            <div className={styles.notice} style={{ marginTop: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <div className={styles.row}>
                <Volume2 size={14} color="var(--t-accent)" />
                <span>{voiceSummary}</span>
              </div>
              {audioUrl && <audio controls src={audioUrl} style={{ height: 30, maxWidth: 260 }} aria-label="Bulbul voice confirmation playback" />}
            </div>
          )}
        </div>
      </section>

      {tab === "designer" ? (
        activeWorkflow ? (
          <WorkflowDesigner workflow={activeWorkflow} onUpdate={handleUpdateWorkflow} />
        ) : (
          <div className={styles.panel}>
            <div className={styles.panelBody} style={{ padding: "48px 24px", textAlign: "center" }}>
              <Workflow size={28} color="var(--t-muted)" />
              <h2 style={{ fontSize: 22, fontWeight: 600, margin: "12px 0 6px" }}>No workflows created yet</h2>
              <p className={styles.muted} style={{ maxWidth: 460, margin: "0 auto" }}>
                Enter an instruction above and click <strong>Compile DAG</strong> to generate your first typed multi-agent workflow.
              </p>
            </div>
          </div>
        )
      ) : (
        <AgentTracePanel agents={agents} traces={traces} />
      )}
    </div>
    </AutomationSlot>
  );
}
