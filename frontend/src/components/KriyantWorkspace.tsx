"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  apiRequest,
  MonitoringRule,
  SensorReading,
  ShiftHandover,
  WorkspacePayload,
} from "@/lib/api";

const LANGUAGES = [
  { code: "hi-IN", label: "Hindi / Hinglish (hi-IN)" },
  { code: "ta-IN", label: "Tamil / Tanglish (ta-IN)" },
  { code: "kn-IN", label: "Kannada / Kanglish (kn-IN)" },
  { code: "en-IN", label: "Indian English (en-IN)" },
];

function speakBrowserFallback(text: string, languageCode: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = languageCode;
  window.speechSynthesis.speak(utterance);
}

function TelemetryChart({
  readings,
  threshold,
}: {
  readings: SensorReading[];
  threshold: number;
}) {
  if (!readings.length) {
    return <p className="muted">No telemetry readings yet.</p>;
  }

  const width = 520;
  const height = 140;
  const pad = 18;
  const values = readings.map((r) => r.value);
  const maxVal = Math.max(12, threshold + 2, ...values);
  const minVal = 0;

  const toX = (idx: number) =>
    readings.length === 1
      ? width / 2
      : pad + (idx / (readings.length - 1)) * (width - pad * 2);
  const toY = (val: number) =>
    height - pad - ((val - minVal) / (maxVal - minVal)) * (height - pad * 2);

  const points = readings.map((r, idx) => `${toX(idx)},${toY(r.value)}`).join(" ");
  const thresholdY = toY(threshold);

  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="140" role="img" aria-label="Machine 12 Vibration Chart">
        <line
          x1={pad}
          y1={thresholdY}
          x2={width - pad}
          y2={thresholdY}
          stroke="#f59e0b"
          strokeDasharray="5 4"
          strokeWidth="1.5"
        />
        <text x={width - pad - 118} y={thresholdY - 5} fill="#fcd34d" fontSize="11">
          Limit: {threshold} mm/s
        </text>
        <polyline
          fill="none"
          stroke="#38bdf8"
          strokeWidth="2.5"
          points={points}
        />
        {readings.map((r, idx) => {
          const breaching = r.value > threshold;
          return (
            <circle
              key={r.id}
              cx={toX(idx)}
              cy={toY(r.value)}
              r="4"
              fill={breaching ? "#ef4444" : "#10b981"}
            >
              <title>{`${r.value} mm/s @ ${r.recorded_at}`}</title>
            </circle>
          );
        })}
      </svg>
    </div>
  );
}

export default function KriyantWorkspace() {
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Step 1: Saaras transcription
  const [languageCode, setLanguageCode] = useState("hi-IN");
  const [sampleScenario, setSampleScenario] = useState<
    "ravi_missing_limit" | "ravi_complete_rule" | "corrected_speech"
  >("ravi_complete_rule");
  const [rawTranscript, setRawTranscript] = useState("");
  const [correctedTranscript, setCorrectedTranscript] = useState("");
  const [transcriptMeta, setTranscriptMeta] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);

  // Step 2: Sarvam 105B draft & optional clarification override
  const [explicitThreshold, setExplicitThreshold] = useState<string>("");
  const [readbackAudio, setReadbackAudio] = useState<string | null>(null);

  // Step 3: Supervisor approval
  const [supervisorName, setSupervisorName] = useState("Meera Nair");
  const [supervisorRole, setSupervisorRole] = useState<"supervisor" | "operator">("supervisor");

  // Step 4: Simulator
  const [processImmediately, setProcessImmediately] = useState(true);

  // Step 5: Shift Handover
  const [incomingOwner, setIncomingOwner] = useState("Karthik Iyer");

  const fetchWorkspace = useCallback(async () => {
    try {
      const data = await apiRequest<WorkspacePayload>("/api/workspace?machine_id=M-12");
      setWorkspace(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect to Kriyant API.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWorkspace();
    const timer = setInterval(fetchWorkspace, 4000);
    return () => clearInterval(timer);
  }, [fetchWorkspace]);

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      recorder.onstop = null;
      recorder.stop();
      recorder.stream.getTracks().forEach((track) => track.stop());
    }
  }, []);

  const latestRule: MonitoringRule | undefined = workspace?.rules[0];
  const activeRule: MonitoringRule | undefined = workspace?.rules.find(
    (r) => r.status === "active"
  );
  const latestHandover: ShiftHandover | undefined = workspace?.handovers[0];

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await fn();
      await fetchWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleTranscribeSample = () =>
    runAction("transcribe", async () => {
      const res = await apiRequest<{
        transcript: string;
        provider: string;
        model: string;
      }>("/api/voice/transcribe", {
        method: "POST",
        body: JSON.stringify({
          language_code: languageCode,
          sample_scenario: sampleScenario,
        }),
      });
      setRawTranscript(res.transcript);
      setCorrectedTranscript(res.transcript);
      setTranscriptMeta(`${res.provider} (${res.model})`);
      setNotice("Sample transcript loaded. Review or correct it before drafting.");
    });

  const transcribeAudio = (file: File) =>
    runAction("upload_audio", async () => {
      const form = new FormData();
      form.append("language_code", languageCode);
      form.append("file", file);
      const res = await apiRequest<{
        transcript: string;
        provider: string;
        model: string;
      }>("/api/voice/transcribe-audio", {
        method: "POST",
        body: form,
      });
      setRawTranscript(res.transcript);
      setCorrectedTranscript(res.transcript);
      setTranscriptMeta(`${res.provider} (${res.model})`);
      setNotice(res.provider === "sarvam_saaras_live" ? "Audio transcribed by Saaras." : "Demo transcript loaded. Live transcription is unavailable.");
    });

  const handleAudioUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void transcribeAudio(file);
  };

  const toggleRecording = async () => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
      return;
    }
    let stream: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("Recording is unavailable in this browser. Upload a clip or type the instruction.");
      }
      setRecording(true);
      setError(null);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const timer = window.setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 25_000);
      recorder.onstop = () => {
        window.clearTimeout(timer);
        recorder.stream.getTracks().forEach((track) => track.stop());
        recorderRef.current = null;
        setRecording(false);
        const mime = recorder.mimeType.split(";", 1)[0] || "audio/webm";
        const extension = mime.split("/")[1] || "webm";
        if (chunks.length) void transcribeAudio(new File(chunks, `instruction.${extension}`, { type: mime }));
        else setError("No audio was captured. Try again or upload a clip.");
      };
      recorder.start();
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop());
      recorderRef.current = null;
      setRecording(false);
      setError(err instanceof Error ? err.message : "Could not start recording.");
    }
  };

  const handleDraftRule = () =>
    runAction("draft_rule", async () => {
      if (!correctedTranscript.trim()) {
        throw new Error("Capture or enter a transcript first.");
      }
      const parsedLimit =
        explicitThreshold.trim() !== "" ? Number(explicitThreshold.trim()) : null;
      const rule = await apiRequest<MonitoringRule>("/api/rules/draft", {
        method: "POST",
        body: JSON.stringify({
          machine_id: "M-12",
          author_name: "Ravi Kumar",
          author_role: "operator",
          language_code: languageCode,
          raw_transcript: rawTranscript || correctedTranscript,
          corrected_transcript: correctedTranscript,
          explicit_threshold: parsedLimit,
        }),
      });
      if (rule.status === "needs_clarification") {
        setNotice(
          `Draft ${rule.rule_code} is INACTIVE — clarification needed before replay or approval.`
        );
      } else {
        setNotice(
          `Draft ${rule.rule_code} validated via ${rule.draft_provider}. Run simulated replay next.`
        );
      }
    });

  const handleSpeakReadback = (text: string) =>
    runAction("speak_readback", async () => {
      const res = await apiRequest<{
        audio_base64: string | null;
        provider: string;
      }>("/api/voice/speak", {
        method: "POST",
        body: JSON.stringify({ text, language_code: languageCode }),
      });
      setReadbackAudio(res.audio_base64);
      if (!res.audio_base64) {
        speakBrowserFallback(text, languageCode);
        setNotice("Playing rule readback via browser speech synthesis fallback (Bulbul live audio activates with SARVAM_API_KEY).");
      } else {
        setNotice(`Generated Bulbul readback audio (${res.provider}).`);
      }
    });

  const handleReplay = (ruleId: number) =>
    runAction("replay", async () => {
      const res = await apiRequest<{ replay_passed: boolean }>(
        `/api/rules/${ruleId}/replay`,
        {
          method: "POST",
          body: JSON.stringify({ scenario: "acceptance_suite" }),
        }
      );
      setNotice(
        res.replay_passed
          ? "Simulated replay PASSED (brief spike ignored, gap reset timer, sustained breach triggered). Ready for supervisor approval."
          : "Simulated replay FAILED — review scenario results."
      );
    });

  const handleApproval = (ruleId: number, decision: "approve" | "reject") =>
    runAction("approval", async () => {
      const rule = await apiRequest<MonitoringRule>(`/api/rules/${ruleId}/approval`, {
        method: "POST",
        body: JSON.stringify({
          supervisor_name: supervisorName,
          supervisor_role: supervisorRole,
          decision,
        }),
      });
      setNotice(
        decision === "approve"
          ? `Rule ${rule.rule_code} approved by ${rule.approved_by} and is now ACTIVE.`
          : `Rule ${rule.rule_code} was REJECTED by ${rule.approved_by}.`
      );
    });

  const handleSimulateTelemetry = (
    scenario: "brief_spike" | "data_gap_reset" | "sustained_breach" | "recovery_repeat"
  ) =>
    runAction(`sim_${scenario}`, async () => {
      const res = await apiRequest<{
        readings_inserted: number;
        job_id: number | null;
        worker_result: Record<string, unknown> | null;
      }>("/api/simulator/telemetry", {
        method: "POST",
        body: JSON.stringify({
          machine_id: "M-12",
          scenario,
          clear_previous_readings: scenario !== "recovery_repeat",
          process_immediately: processImmediately,
        }),
      });
      if (res.worker_result) {
        const triggered = Boolean(res.worker_result.triggered);
        const ticketNo = res.worker_result.ticket_number as string | undefined;
        const created = Boolean(res.worker_result.ticket_created);
        if (triggered && ticketNo) {
          setNotice(
            created
              ? `Sustained breach confirmed -> opened incident & Demo ERP ticket ${ticketNo}.`
              : `Idempotent worker check -> existing ticket ${ticketNo} reused (zero duplicates).`
          );
        } else {
          setNotice(
            `Worker evaluated '${scenario}': ${String(res.worker_result.explanation || "no ticket opened")}`
          );
        }
      } else {
        setNotice(
          `Inserted ${res.readings_inserted} readings and enqueued durable job #${res.job_id} for the background worker.`
        );
      }
    });

  const handleWorkerTick = () =>
    runAction("worker_tick", async () => {
      const res = await apiRequest<{ processed: boolean; message?: string }>(
        "/api/worker/tick",
        { method: "POST" }
      );
      setNotice(
        res.processed
          ? "Durable worker processed one queued job."
          : res.message || "No pending jobs."
      );
    });

  const handleCreateHandover = () =>
    runAction("handover", async () => {
      const ho = await apiRequest<ShiftHandover>("/api/handovers", {
        method: "POST",
        body: JSON.stringify({
          machine_id: "M-12",
          from_shift: "Shift A",
          to_shift: "Shift B",
          outgoing_owner: "Ravi Kumar",
          incoming_owner: incomingOwner,
          language_code: languageCode,
          speak_aloud: true,
        }),
      });
      if (!ho.audio_base64) {
        speakBrowserFallback(ho.spoken_text, ho.language_code);
      }
      setNotice(
        `Shift handover generated via ${ho.summary_provider} (${ho.summary_model}) with ${ho.audio_provider}.`
      );
    });

  const handleReset = () =>
    runAction("reset", async () => {
      await apiRequest("/api/demo/reset", { method: "POST" });
      setRawTranscript("");
      setCorrectedTranscript("");
      setExplicitThreshold("");
      setReadbackAudio(null);
      setNotice("Demo state reset to clean Machine 12 baseline.");
    });

  if (loading) {
    return (
      <main className="container">
        <div className="card">Loading Kriyant workspace...</div>
      </main>
    );
  }

  return (
    <main className="container">
      {/* Top Header */}
      <header className="topbar">
        <div className="brand">
          <h1>Kriyant — Voice-Programmable Factory Memory</h1>
          <p>
            Fictional Demo Asset: <strong>{workspace?.machine.name || "Machine 12"}</strong> ·
            Monitors evidence &amp; handovers only (never controls machines or diagnoses failures)
          </p>
        </div>
        <div className="pill-row">
          <span
            className={`pill ${
              workspace?.sarvam_mode === "live" ? "pill-green" : "pill-amber"
            }`}
          >
            Sarvam Mode: {workspace?.sarvam_mode === "live" ? "LIVE API" : "DEMO FALLBACK"}
          </span>
          <span
            className={`pill ${
              workspace?.machine.status === "alerting"
                ? "pill-red"
                : workspace?.machine.status === "watching"
                ? "pill-blue"
                : "pill-green"
            }`}
          >
            M-12 Status: {(workspace?.machine.status || "nominal").toUpperCase()}
          </span>
          <button
            className="btn"
            onClick={() => void fetchWorkspace()}
            disabled={busy !== null}
          >
            Refresh
          </button>
          <button
            className="btn btn-red"
            onClick={handleReset}
            disabled={busy !== null}
          >
            Reset Demo
          </button>
        </div>
      </header>

      {error && <div className="banner banner-error">Error: {error}</div>}
      {notice && <div className="banner banner-ok">{notice}</div>}

      {/* Steps 1 & 2 */}
      <section className="grid-2">
        <div className="card">
          <div className="step-badge">Step 1 · Saaras ASR</div>
          <div className="card-header">
            <h2>Worker Voice Input &amp; Transcript Correction</h2>
            <span className="pill pill-blue">Saaras</span>
          </div>

          <div className="form-row">
            <div>
              <label className="field-label">Worker Language</label>
              <select
                value={languageCode}
                onChange={(e) => setLanguageCode(e.target.value)}
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Demo Speech Preset</label>
              <select
                value={sampleScenario}
                onChange={(e) =>
                  setSampleScenario(
                    e.target.value as
                      | "ravi_missing_limit"
                      | "ravi_complete_rule"
                      | "corrected_speech"
                  )
                }
              >
                <option value="ravi_complete_rule">
                  Complete Rule (7.5 mm/s, 5 min, notify + ticket)
                </option>
                <option value="ravi_missing_limit">
                  Missing Limit (tests safety rejection)
                </option>
                <option value="corrected_speech">Corrected Speech</option>
              </select>
            </div>
          </div>

          <div className="btn-row">
            <button
              className="btn btn-primary"
              onClick={handleTranscribeSample}
              disabled={busy !== null}
            >
              {busy === "transcribe" ? "Loading…" : "Load sample transcript"}
            </button>
            <button className="btn" onClick={() => void toggleRecording()} disabled={busy !== null} aria-pressed={recording}>
              {recording ? "Stop and transcribe" : "Record with microphone"}
            </button>
            <label className="btn" style={{ display: "inline-flex", alignItems: "center" }}>
              Upload WAV/MP3
              <input
                type="file"
                accept="audio/*"
                onChange={handleAudioUpload}
                style={{ display: "none" }}
              />
            </label>
          </div>

          {transcriptMeta && (
            <p className="muted" style={{ marginTop: 8 }}>
              Provider: <span className="mono">{transcriptMeta}</span>
            </p>
          )}

          <div style={{ marginTop: 10 }}>
            <label className="field-label">
              Editable / Corrected Transcript (Ravi Kumar)
            </label>
            <textarea
              value={correctedTranscript}
              onChange={(e) => setCorrectedTranscript(e.target.value)}
              placeholder="Record, upload or type a mixed-language monitoring request…"
            />
          </div>
        </div>

        <div className="card">
          <div className="step-badge">Step 2 · Sarvam 105B + Strict Backend Validator</div>
          <div className="card-header">
            <h2>Structured Rule Draft &amp; Readback</h2>
            <span className="pill pill-blue">Sarvam 105B</span>
          </div>

          <div className="form-row">
            <div>
              <label className="field-label">
                Optional Approved Limit Clarification (mm/s)
              </label>
              <input
                type="number"
                step="0.1"
                value={explicitThreshold}
                onChange={(e) => setExplicitThreshold(e.target.value)}
                placeholder="Leave blank to test transcript only (e.g. 7.5)"
              />
            </div>
            <div>
              <label className="field-label">Approved Envelope (M-12)</label>
              <div className="box" style={{ marginTop: 0, padding: "8px 10px" }}>
                vibration_mm_s: <strong>1.0–12.0 mm/s</strong> (default 7.5)
              </div>
            </div>
          </div>

          <div className="btn-row">
            <button
              className="btn btn-primary"
              onClick={handleDraftRule}
              disabled={busy !== null}
            >
              {busy === "draft_rule" ? "Drafting..." : "Draft & Validate Rule (Sarvam 105B)"}
            </button>
            {latestRule && (
              <button
                className="btn"
                onClick={() => handleSpeakReadback(latestRule.readback_text)}
                disabled={busy !== null}
              >
                Read Rule Aloud (Bulbul)
              </button>
            )}
          </div>

          {latestRule && (
            <div className="box">
              <div className="pill-row" style={{ marginBottom: 8 }}>
                <span className="mono">{latestRule.rule_code}</span>
                <span
                  className={`pill ${
                    latestRule.status === "active"
                      ? "pill-green"
                      : latestRule.status === "needs_clarification" ||
                        latestRule.status === "rejected"
                      ? "pill-red"
                      : "pill-amber"
                  }`}
                >
                  {latestRule.status.toUpperCase()}
                </span>
                <span className="muted mono">{latestRule.draft_provider}</span>
              </div>
              <div className="mono">
                metric={String(latestRule.metric)} | threshold=
                {latestRule.threshold ?? "MISSING"} {latestRule.unit || ""} | duration=
                {latestRule.duration_seconds ?? "MISSING"}s | actions=
                {latestRule.actions_json.join(", ") || "none"}
              </div>
              <p style={{ margin: "8px 0 0" }}>{latestRule.readback_text}</p>
              {latestRule.validation_errors_json.length > 0 && (
                <ul className="error-list">
                  {latestRule.validation_errors_json.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              )}
              {readbackAudio && (
                <audio controls src={`data:audio/wav;base64,${readbackAudio}`} />
              )}
            </div>
          )}
        </div>
      </section>

      {/* Steps 3 & 4 */}
      <section className="grid-2">
        <div className="card">
          <div className="step-badge">Step 3 · Simulated Replay &amp; Supervisor Gate</div>
          <div className="card-header">
            <h2>Replay Acceptance Suite &amp; Approval</h2>
            <span className="pill pill-amber">Human-in-the-Loop</span>
          </div>

          {!latestRule ? (
            <p className="muted">Draft a rule in Step 2 to unlock simulated replay and approval.</p>
          ) : (
            <>
              <div className="btn-row">
                <button
                  className="btn btn-primary"
                  onClick={() => handleReplay(latestRule.id)}
                  disabled={
                    busy !== null || latestRule.status === "needs_clarification"
                  }
                >
                  {busy === "replay" ? "Replaying..." : `Run Simulated Replay (${latestRule.rule_code})`}
                </button>
              </div>

              {latestRule.replay_summary_json && (
                <div className="list" style={{ marginTop: 10 }}>
                  {latestRule.replay_summary_json.results.map((r) => (
                    <div key={r.name} className="list-item">
                      <div className="pill-row" style={{ justifyContent: "space-between" }}>
                        <strong className="mono">{r.name}</strong>
                        <span className={`pill ${r.passed ? "pill-green" : "pill-red"}`}>
                          {r.passed ? "PASS" : "FAIL"} (triggered: {String(r.triggered)})
                        </span>
                      </div>
                      <div className="muted" style={{ marginTop: 4 }}>
                        {r.explanation}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="form-row" style={{ marginTop: 12 }}>
                <div>
                  <label className="field-label">Approver Name</label>
                  <input
                    type="text"
                    value={supervisorName}
                    onChange={(e) => setSupervisorName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Approver Role (tests RBAC)</label>
                  <select
                    value={supervisorRole}
                    onChange={(e) =>
                      setSupervisorRole(e.target.value as "supervisor" | "operator")
                    }
                  >
                    <option value="supervisor">supervisor (permitted)</option>
                    <option value="operator">operator (blocked 403)</option>
                  </select>
                </div>
              </div>

              <div className="btn-row">
                <button
                  className="btn btn-green"
                  onClick={() => handleApproval(latestRule.id, "approve")}
                  disabled={busy !== null}
                >
                  Approve &amp; Activate Rule
                </button>
                <button
                  className="btn btn-red"
                  onClick={() => handleApproval(latestRule.id, "reject")}
                  disabled={busy !== null}
                >
                  Reject Draft
                </button>
              </div>
            </>
          )}
        </div>

        <div className="card">
          <div className="step-badge">Step 4 · Durable Worker &amp; Demo ERP Ticket</div>
          <div className="card-header">
            <h2>Simulated Telemetry &amp; Idempotent Execution</h2>
            <span className="pill pill-green">PostgreSQL Queue</span>
          </div>

          <p className="muted" style={{ marginTop: 0 }}>
            Active Rule:{" "}
            <strong>
              {activeRule
                ? `${activeRule.rule_code} (${activeRule.metric} ${activeRule.operator} ${activeRule.threshold} ${activeRule.unit} for ${activeRule.duration_seconds}s)`
                : "None yet — approve a replayed rule in Step 3"}
            </strong>
          </p>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "0.84rem" }}>
            <input
              type="checkbox"
              checked={processImmediately}
              onChange={(e) => setProcessImmediately(e.target.checked)}
            />
            Process durable job inline immediately (uncheck to let standalone background worker consume it)
          </label>

          <div className="btn-row">
            <button
              className="btn"
              onClick={() => handleSimulateTelemetry("brief_spike")}
              disabled={busy !== null || !activeRule}
            >
              1. Brief Spike (No Ticket)
            </button>
            <button
              className="btn"
              onClick={() => handleSimulateTelemetry("data_gap_reset")}
              disabled={busy !== null || !activeRule}
            >
              2. Data Gap Reset (No Ticket)
            </button>
            <button
              className="btn btn-primary"
              onClick={() => handleSimulateTelemetry("sustained_breach")}
              disabled={busy !== null || !activeRule}
            >
              3. Sustained Signal (1 Ticket)
            </button>
            <button
              className="btn"
              onClick={() => handleSimulateTelemetry("recovery_repeat")}
              disabled={busy !== null || !activeRule}
            >
              4. Retry / Recovery (No Duplicate)
            </button>
            <button
              className="btn"
              onClick={handleWorkerTick}
              disabled={busy !== null}
            >
              Run Worker Tick
            </button>
          </div>

          {workspace && (
            <TelemetryChart
              readings={workspace.readings}
              threshold={activeRule?.threshold ?? 7.5}
            />
          )}

          {workspace && workspace.tickets.length > 0 && (
            <div className="box" style={{ borderColor: "rgba(239, 68, 68, 0.5)" }}>
              <div className="pill-row" style={{ justifyContent: "space-between" }}>
                <strong>
                  Demo ERP Ticket: {workspace.tickets[0].ticket_number}
                </strong>
                <span className="pill pill-red">
                  Total Tickets: {workspace.tickets.length}
                </span>
              </div>
              <p style={{ margin: "6px 0" }}>{workspace.tickets[0].title}</p>
              <p className="muted" style={{ margin: "0 0 8px" }}>
                {workspace.tickets[0].description}
              </p>
              <div className="mono muted">
                Evidence cited:{" "}
                {workspace.tickets[0].evidence
                  .map((c) => `[${c.record_id}] ${c.title}`)
                  .join(" | ")}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Step 5: Token Factory Grounded Summary + Bulbul Spoken Handover */}
      <section className="card" style={{ marginBottom: 16 }}>
        <div className="step-badge">Step 5 · Process Twin · Token Factory + Bulbul TTS</div>
        <div className="card-header">
          <h2>Unresolved Shift Handover (Grounded Summary &amp; Spoken Audio)</h2>
          <div className="pill-row">
            <span className="pill pill-blue">Token Factory</span>
            <span className="pill pill-green">Bulbul TTS</span>
          </div>
        </div>

        <div className="form-row">
          <div>
            <label className="field-label">Incoming Shift Owner (Shift B)</label>
            <input
              type="text"
              value={incomingOwner}
              onChange={(e) => setIncomingOwner(e.target.value)}
            />
          </div>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <button
              className="btn btn-primary"
              onClick={handleCreateHandover}
              disabled={busy !== null}
            >
              {busy === "handover"
                ? "Generating Handover..."
                : "Generate Grounded Handover & Speak (Token Factory + Bulbul)"}
            </button>
          </div>
        </div>

        {latestHandover && (
          <div className="box">
            <div className="pill-row" style={{ marginBottom: 8 }}>
              <span className="pill pill-amber">
                {latestHandover.from_shift} ({latestHandover.outgoing_owner}) -&gt;{" "}
                {latestHandover.to_shift} ({latestHandover.incoming_owner})
              </span>
              <span className="pill pill-blue">
                {latestHandover.summary_provider} ({latestHandover.summary_model})
              </span>
              <span className="pill pill-green">Audio: {latestHandover.audio_provider}</span>
            </div>
            <p style={{ margin: "6px 0" }}>{latestHandover.grounded_summary}</p>
            {latestHandover.audio_base64 ? (
              <audio
                controls
                src={`data:audio/wav;base64,${latestHandover.audio_base64}`}
              />
            ) : (
              <button
                className="btn"
                onClick={() =>
                  speakBrowserFallback(
                    latestHandover.spoken_text,
                    latestHandover.language_code
                  )
                }
              >
                Replay Spoken Handover (Browser TTS Fallback)
              </button>
            )}
          </div>
        )}
      </section>

      {/* Three Twins & Audit Trail */}
      <section className="grid-3">
        <div className="card">
          <h3>Experience Twin (Cited Memory)</h3>
          <div className="list">
            {workspace?.experience_records.map((rec) => {
              const eligible = rec.consent_granted && Boolean(rec.reviewed_by);
              return (
                <div key={rec.id} className="list-item">
                  <div className="pill-row" style={{ justifyContent: "space-between" }}>
                    <strong className="mono">{rec.id}</strong>
                    <span className={`pill ${eligible ? "pill-green" : "pill-red"}`}>
                      {eligible ? "Consented & Reviewed" : "Excluded (Unreviewed)"}
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, marginTop: 4 }}>{rec.title}</div>
                  <div className="muted" style={{ marginTop: 3 }}>
                    {rec.summary}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <h3>Durable Worker Queue (PostgreSQL)</h3>
          <div className="list">
            {workspace?.jobs.length ? (
              workspace.jobs.slice(0, 6).map((j) => (
                <div key={j.id} className="list-item">
                  <div className="pill-row" style={{ justifyContent: "space-between" }}>
                    <span className="mono">
                      Job #{j.id} · {j.job_type}
                    </span>
                    <span
                      className={`pill ${
                        j.status === "completed"
                          ? "pill-green"
                          : j.status === "failed"
                          ? "pill-red"
                          : "pill-amber"
                      }`}
                    >
                      {j.status} (try {j.attempts})
                    </span>
                  </div>
                  {j.locked_by && (
                    <div className="muted mono" style={{ marginTop: 3 }}>
                      worker: {j.locked_by}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <p className="muted">No durable jobs enqueued yet.</p>
            )}
          </div>
        </div>

        <div className="card">
          <h3>Audit Trail (Append-Only)</h3>
          <div className="list">
            {workspace?.audit_logs.length ? (
              workspace.audit_logs.slice(0, 8).map((a) => (
                <div key={a.id} className="list-item">
                  <div className="pill-row" style={{ justifyContent: "space-between" }}>
                    <strong className="mono">{a.action}</strong>
                    <span className="muted mono">{a.role}</span>
                  </div>
                  <div className="muted" style={{ marginTop: 2 }}>
                    {a.actor} · {a.entity_type} #{a.entity_id}
                  </div>
                </div>
              ))
            ) : (
              <p className="muted">Audit events will appear here as you run the flow.</p>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
