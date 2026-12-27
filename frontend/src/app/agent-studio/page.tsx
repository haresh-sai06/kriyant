"use client";

import React, { useEffect, useState } from "react";
import { Mic, MicOff, Sparkles, Volume2, Workflow } from "lucide-react";
import WorkflowDesigner from "@/components/studio/WorkflowDesigner";
import AgentTracePanel from "@/components/studio/AgentTracePanel";
import {
  DEFAULT_TANGLISH_PROMPT,
  SEED_TRACES,
  SEED_WORKFLOWS,
  SUPPORTED_LANGUAGES,
  fetchWorkflows,
  runVoiceCommand,
  synthesizeToneWavDataUrl,
  type AgentTrace,
  type DataSourceMode,
  type EnterpriseWorkflow,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

export default function AgentStudioPage() {
  const [workflows, setWorkflows] = useState<EnterpriseWorkflow[]>(SEED_WORKFLOWS);
  const [activeId, setActiveId] = useState<string>(SEED_WORKFLOWS[0].id);
  const [source, setSource] = useState<DataSourceMode>("DEMO FALLBACK");
  const [prompt, setPrompt] = useState(DEFAULT_TANGLISH_PROMPT);
  const [language, setLanguage] = useState("ta-IN");
  const [recording, setRecording] = useState(false);
  const [compiling, setCompiling] = useState(false);
  const [traces, setTraces] = useState<AgentTrace[]>(SEED_TRACES);
  const [voiceSummary, setVoiceSummary] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [tab, setTab] = useState<"designer" | "traces">("designer");

  useEffect(() => {
    let active = true;
    fetchWorkflows().then((res) => {
      if (!active) return;
      setWorkflows(res.workflows);
      setSource(res.source);
      if (res.workflows[0]) setActiveId(res.workflows[0].id);
    });
    return () => { active = false; };
  }, []);

  const activeWorkflow = workflows.find((w) => w.id === activeId) ?? workflows[0];

  const handleCompile = async () => {
    if (!prompt.trim()) return;
    setCompiling(true);
    const res = await runVoiceCommand(prompt, language);
    setSource(res.source);
    setVoiceSummary(`${res.provider.toUpperCase()} · ${res.summary}`);
    setWorkflows((prev) => [res.workflowDraft, ...prev]);
    setActiveId(res.workflowDraft.id);
    setTraces(res.traces);
    if (res.audioBase64) {
      setAudioUrl(`data:${res.audioMime ?? "audio/wav"};base64,${res.audioBase64}`);
    } else {
      setAudioUrl(synthesizeToneWavDataUrl(0.65));
    }
    setCompiling(false);
  };

  const handleUpdateWorkflow = (updated: EnterpriseWorkflow) => {
    setWorkflows((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
  };

  const handleToggleMic = () => {
    if (recording) {
      setRecording(false);
      return;
    }
    setRecording(true);
    // Simulated Saaras STT capture stop with Tanglish prompt ready
    setTimeout(() => {
      setRecording(false);
      setPrompt(DEFAULT_TANGLISH_PROMPT);
    }, 1200);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>MULTILINGUAL AGENTIC AUTOMATION</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeMuted}`}>
              {source}
            </span>
          </div>
          <h1 className={styles.title}>Agent Studio & Visual Workflow Designer</h1>
          <p className={styles.subtitle}>
            Speak or type in 10 Indian languages + English (Saaras STT → Sarvam 105B DAG Compiler → Bulbul TTS read-back), replay in an isolated sandbox, and enforce independent approval locks.
          </p>
        </div>
        <div className={styles.headerActions}>
          <div className={styles.segBar}>
            <button type="button" className={`${styles.segBtn} ${tab === "designer" ? styles.segBtnActive : ""}`} onClick={() => setTab("designer")}>
              <Workflow size={12} /> Workflow Designer
            </button>
            <button type="button" className={`${styles.segBtn} ${tab === "traces" ? styles.segBtnActive : ""}`} onClick={() => setTab("traces")}>
              15-Agent Registry & Traces
            </button>
          </div>
        </div>
      </header>

      {/* Voice Command Studio */}
      <section className={styles.panel} style={{ marginBottom: 14 }}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><Mic size={13} /> Voice Command Studio (Saaras STT + Bulbul TTS)</h2>
          <div className={styles.row}>
            <select
              className={styles.select}
              style={{ width: 190, height: 28, padding: "0 8px" }}
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Voice command language"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </select>
            <select
              className={styles.select}
              style={{ width: 220, height: 28, padding: "0 8px" }}
              value={activeWorkflow.id}
              onChange={(e) => setActiveId(e.target.value)}
              aria-label="Active workflow selector"
            >
              {workflows.map((w) => (
                <option key={w.id} value={w.id}>{w.id} · {w.name}</option>
              ))}
            </select>
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.row} style={{ alignItems: "stretch", flexWrap: "nowrap" }}>
            <textarea
              className={styles.textarea}
              style={{ minHeight: 54, flex: 1 }}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Give a maintenance automation instruction in Tamil, Tanglish, Hindi, or English…"
            />
            <div className={styles.stack} style={{ gap: 6, width: 190, flexShrink: 0 }}>
              <button
                type="button"
                className={`${styles.btn} ${recording ? styles.btnAccent : ""}`}
                style={{ justifyContent: "center" }}
                onClick={handleToggleMic}
              >
                {recording ? <MicOff size={13} /> : <Mic size={13} />}
                {recording ? "Listening…" : "Speak (Saaras)"}
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                style={{ justifyContent: "center" }}
                disabled={compiling}
                onClick={handleCompile}
              >
                <Sparkles size={13} /> {compiling ? "Compiling…" : "Compile DAG"}
              </button>
            </div>
          </div>

          {voiceSummary && (
            <div className={styles.notice} style={{ marginTop: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <div className={styles.row}>
                <Volume2 size={14} color="var(--t-accent)" />
                <span>{voiceSummary}</span>
              </div>
              {audioUrl && (
                <audio controls src={audioUrl} style={{ height: 30, maxWidth: 260 }} aria-label="Bulbul voice confirmation playback" />
              )}
            </div>
          )}
        </div>
      </section>

      {tab === "designer" ? (
        <WorkflowDesigner workflow={activeWorkflow} onUpdate={handleUpdateWorkflow} />
      ) : (
        <AgentTracePanel traces={traces} />
      )}
    </div>
  );
}
