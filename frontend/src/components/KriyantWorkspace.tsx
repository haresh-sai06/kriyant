"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { apiRequest, ExperienceRecord, MonitoringRule, SensorReading, WorkspacePayload } from "@/lib/api";

export type View = "overview" | "machine" | "experience" | "process" | "agent";
const navigation: { key: View; name: string; path: string; icon: string }[] = [
  { key: "overview", name: "Command center", path: "/", icon: "⊞" },
  { key: "machine", name: "Machine twin", path: "/machine", icon: "∿" },
  { key: "experience", name: "Experience twin", path: "/experience", icon: "▤" },
  { key: "process", name: "Process twin", path: "/process", icon: "↪" },
  { key: "agent", name: "Agent studio", path: "/agent", icon: "◉" },
];
const roles = [
  { name: "Voice agent", detail: "Saaras · instruction capture" },
  { name: "Planning agent", detail: "Sarvam 105B · rule and replay" },
  { name: "Monitoring agent", detail: "Durable worker · telemetry and tickets" },
  { name: "Evidence agent", detail: "Reviewed lessons · source retrieval" },
  { name: "Handover agent", detail: "Token Factory + Bulbul · cited brief" },
];
const languages = { "ta-IN": "Tamil", "hi-IN": "Hindi", "kn-IN": "Kannada", "en-IN": "English" };
const post = <T,>(path: string, body: unknown) => apiRequest<T>(path, { method: "POST", body: JSON.stringify(body) });
const date = (value: string) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const label = (value: string) => value.replaceAll("_", " ");
const twinPath = "/api/twins/M-12";

function LessonTranslation({ record }: { record: ExperienceRecord }) {
  const [target, setTarget] = useState(record.language_code === "ta-IN" ? "en-IN" : "ta-IN");
  const [result, setResult] = useState("");
  const [pending, setPending] = useState(false);
  async function translate() {
    setPending(true);
    try {
      const response = await post<{ text: string }>(
        `${twinPath}/experience/${record.id}/translate?language=${encodeURIComponent(target)}`, {},
      );
      setResult(response.text);
    } catch (error) {
      setResult(error instanceof Error ? error.message : "Translation unavailable.");
    } finally {
      setPending(false);
    }
  }
  return <div className="result">
    <div className="inline wrap">
      <select aria-label="Translate into" className="translation-language" value={target} disabled={pending} onChange={(e) => { setTarget(e.target.value); setResult(""); }}>
        {Object.entries(languages).filter(([id]) => id !== record.language_code).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select>
      <button className="button" disabled={pending} onClick={() => void translate()}>{pending ? "Translating…" : "Translate lesson"}</button>
    </div>
    {result && <p role="status">{result}</p>}
  </div>;
}

function Trend({ readings, limit }: { readings: SensorReading[]; limit: number }) {
  const values = readings.filter((reading) => reading.metric === "vibration_mm_s").slice(-28);
  const max = Math.max(12, limit + 1, ...values.map((reading) => reading.value));
  const x = (index: number) => 42 + index / Math.max(values.length - 1, 1) * 690;
  const y = (value: number) => 168 - value / max * 140;
  const line = values.map((reading, index) => `${x(index)},${y(reading.value)}`).join(" ");
  return <div className="trend">
    <svg viewBox="0 0 760 202" role="img" aria-label="Simulated vibration over time in millimeters per second">
      {[0, 1, 2, 3].map((i) => <g key={i}><line x1="42" x2="732" y1={y(max * i / 3)} y2={y(max * i / 3)} className="gridline" /><text x="3" y={y(max * i / 3) + 4}>{(max * i / 3).toFixed(1)}</text></g>)}
      <line x1="42" x2="732" y1={y(limit)} y2={y(limit)} className="limit" />
      {values.length > 0 && <><polygon points={`42,168 ${line} ${x(values.length - 1)},168`} className="area" /><polyline points={line} className="trace" />{values.map((point, index) => <circle key={point.id} cx={x(index)} cy={y(point.value)} r="3"><title>{point.value} mm/s at {date(point.recorded_at)}</title></circle>)}</>}
      {values.length > 0 && <><text x="42" y="194">{date(values[0].recorded_at)}</text><text x="732" textAnchor="end" y="194">{date(values.at(-1)!.recorded_at)}</text></>}
    </svg>
    {!values.length && <p className="muted">Run a simulated signal to populate the timeline.</p>}
  </div>;
}

export default function KriyantWorkspace({ view = "overview" }: { view?: View }) {
  const [data, setData] = useState<WorkspacePayload | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [language, setLanguage] = useState("ta-IN");
  const [transcript, setTranscript] = useState("");
  const [original, setOriginal] = useState("");
  const [voiceSource, setVoiceSource] = useState("");
  const [recording, setRecording] = useState(false);
  const [audio, setAudio] = useState("");
  const [query, setQuery] = useState("");
  const [records, setRecords] = useState<ExperienceRecord[] | null>(null);
  const [lessonTitle, setLessonTitle] = useState("");
  const [lesson, setLesson] = useState("");
  const [consent, setConsent] = useState(false);
  const [owner, setOwner] = useState("Karthik Iyer");
  const [receiverShift, setReceiverShift] = useState("Night shift");
  const [findings, setFindings] = useState<Record<number, string>>({});
  const recorder = useRef<MediaRecorder | null>(null);
  const refresh = useCallback(async () => {
    const result = await apiRequest<WorkspacePayload>("/api/workspace");
    setData(result);
  }, []);

  useEffect(() => {
    let mounted = true;
    const pull = () => { if (!document.hidden) void refresh().catch((e) => { if (mounted) setError(e.message); }); };
    pull();
    const timer = window.setInterval(pull, 6000);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [refresh]);

  useEffect(() => () => {
    const current = recorder.current;
    if (current && current.state !== "inactive") {
      current.onstop = null;
      current.stop();
      current.stream.getTracks().forEach((track) => track.stop());
    }
  }, []);

  async function run(name: string, action: () => Promise<string>) {
    setBusy(name);
    setError("");
    setNotice("");
    try { setNotice(await action()); await refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Action could not be completed."); }
    finally { setBusy(""); }
  }

  const open = data?.incidents.filter((item) => item.status === "open") ?? [];
  const currentRule = data?.rules[0];
  const activeRule = data?.rules.find((item) => item.status === "active");
  const latest = data?.readings.filter((item) => item.metric === "vibration_mm_s").at(-1);
  const handover = data?.handovers[0];
  const experience = records ?? data?.experience_records.filter((item) => item.consent_granted) ?? [];
  const reviewed = data?.experience_records.filter((item) => item.consent_granted && item.reviewed_by).length ?? 0;
  const limit = (activeRule?.metric === "vibration_mm_s" ? activeRule.threshold : null) ?? data?.machine.approved_limits.vibration_mm_s?.default_approved ?? 7.5;
  const nav = navigation.find((item) => item.key === view)!;
  const supervisor = { reviewer: "Meera Nair", role: "supervisor" };

  function loadTranscript(text: string, provider: string) {
    setOriginal(text);
    setTranscript(text);
    setVoiceSource(provider);
  }

  async function transcribe(file: File) {
    return run("transcribe", async () => {
      const body = new FormData();
      body.set("file", file);
      body.set("language_code", language);
      const result = await apiRequest<{ transcript: string; provider: string }>("/api/voice/transcribe-audio", { method: "POST", body });
      loadTranscript(result.transcript, result.provider);
      return "Transcript ready to review.";
    });
  }

  async function record() {
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    let stream: MediaStream | undefined;
    try {
      setError("");
      setRecording(true);
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const capture = new MediaRecorder(stream);
      recorder.current = capture;
      const parts: Blob[] = [];
      capture.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
      const timeout = setTimeout(() => { if (capture.state === "recording") capture.stop(); }, 25_000);
      capture.onstop = () => {
        clearTimeout(timeout);
        capture.stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
        setRecording(false);
        const mime = capture.mimeType.split(";")[0] || "audio/webm";
        if (parts.length) void transcribe(new File(parts, `instruction.${mime.split("/")[1]}`, { type: mime }));
        else setError("The clip was empty. Try recording again.");
      };
      capture.start();
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      setRecording(false);
      setError("Microphone unavailable. Upload a clip or type an instruction.");
    }
  }

  function program(event: FormEvent) {
    event.preventDefault();
    void run("program", async () => {
      const result = await post<MonitoringRule>("/api/agent/instructions", {
        raw_transcript: original || transcript, corrected_transcript: transcript, language_code: language,
      });
      setAudio("");
      if (result.validation_errors_json.length) return "The agent needs clarification before the rule can run.";
      return result.replay_passed ? "Replay passed. The rule is waiting for supervisor approval." : "Replay failed. Review the proposed rule.";
    });
  }

  function simulate(scenario: string) {
    void run("simulate", async () => {
      const result = await post<{ job_id: number }>("/api/simulator/telemetry", { scenario, process_immediately: false });
      return `Simulated readings recorded. Monitoring job #${result.job_id} queued.`;
    });
  }

  const metric = <><span className="metric-value">{latest?.value.toFixed(1) ?? "—"}</span><span className="metric-unit">mm/s</span></>;
  const stale = !latest || Date.now() - new Date(latest.recorded_at).getTime() > 90_000;
  const status = (data?.machine.status === "alerting" && open.length) ? "Attention needed" : activeRule ? "Monitoring" : data ? "Standby" : "Connecting";

  return <div className="shell">
    <aside className="sidebar">
      <Link className="brand" href="/"><span className="brand-mark">K</span><span>Kriyant</span></Link>
      <span className="nav-caption">WORKSPACE</span>
      <nav aria-label="Workspace">{navigation.map((item) => <Link href={item.path} key={item.key} aria-current={view === item.key ? "page" : undefined}><span className="nav-icon">{item.icon}</span>{item.name}</Link>)}</nav>
      <div className="sidebar-bottom"><span className="connection-dot" /><div><b>Factory simulation</b><small>Line B · Machine 12</small></div></div>
    </aside>
    <main className="workspace">
      <header className="topbar"><span>Operations <span className="slash">/</span> {nav.name}</span><span className="system-status"><i />{data?.sarvam_mode === "live" ? "Sarvam connected" : data ? "Demo mode" : "Connecting"}</span></header>
      <div className="content">
        <div className="page-title"><div><p className="context">LINE B <span> / </span> M-12</p><h1>{nav.name}</h1></div>{view === "overview" && <Link className="button primary" href="/agent">Open agent studio <span>↗</span></Link>}</div>
        {error && <div className="message error" role="alert">{error}</div>}
        {notice && <div className="message" role="status">{notice}</div>}
        {!data && !error && <p role="status" className="muted">Loading the factory workspace…</p>}

        {view === "overview" && <>
          <div className="metrics">
            <Link href="/machine" className="metric"><span>Vibration</span><div>{metric}</div><small>Machine twin ↗</small></Link>
            <Link href="/experience" className="metric"><span>Reviewed records</span><b className="metric-value">{reviewed}</b><small>Experience twin ↗</small></Link>
            <Link href="/process" className="metric"><span>Open incidents</span><b className="metric-value">{open.length}</b><small>Process twin ↗</small></Link>
          </div>
          <div className="split">
            <section className="panel"><div className="panel-head"><div><h2>Machine 12</h2><p>Vibration timeline · simulated telemetry</p></div><span className="badge">{status}</span></div><Trend readings={data?.readings ?? []} limit={limit} /><div className="legend"><span><i />Reading</span><span><i />Rule threshold</span></div></section>
            <section className="panel"><div className="panel-head"><div><h2>Agent activity</h2><p>Latest recorded events</p></div></div><div className="activity">{data?.audit_logs.slice(0, 6).map((event) => <div key={event.id}><i /><div><b>{label(event.action)}</b><small>{event.actor} · {date(event.created_at)}</small></div></div>)}{data && !data.audit_logs.length && <p className="muted">No activity recorded yet.</p>}</div></section>
          </div>
        </>}

        {view === "machine" && <div className="split">
          <section className="panel"><div className="panel-head"><div><h2>Machine 12</h2><p>Hydraulic spindle press · telemetry simulator</p></div><span className="badge">{status}</span></div><div className="reading">{metric}<p className="muted">{latest ? `Last signal ${date(latest.recorded_at)} · ${stale ? "Stale" : "Fresh"} · ${latest.source}` : "Signal unavailable"}</p></div><Trend readings={data?.readings ?? []} limit={limit} /><div className="legend"><span><i />Reading</span><span><i />Rule threshold · {limit} mm/s</span></div></section>
          <section className="panel"><div className="panel-head"><div><h2>Signal simulator</h2><p>Feed a trace into the monitoring queue.</p></div></div><div className="stack">{[["brief_spike", "Brief spike"], ["data_gap_reset", "Telemetry gap"], ["sustained_breach", "Sustained vibration"], ["recovery_repeat", "Retry last episode"]].map(([id, title]) => <button type="button" className="button" disabled={!!busy} key={id} onClick={() => simulate(id)}>{title}<span>↗</span></button>)}</div><div className="rule-note">{activeRule ? `Active rule ${activeRule.rule_code} · ${activeRule.duration_seconds}s` : "Approve a rule in Agent Studio to evaluate these signals."}</div></section>
          <section className="panel span-all"><div className="panel-head"><div><h2>Monitoring jobs</h2><p>Durable queue · latest evaluations</p></div></div><div className="rows">{data?.jobs.slice(0, 8).map((job) => <div key={job.id}><span>Job #{job.id} · {label(job.job_type)}</span><span className="badge">{job.status}</span></div>)}{data && !data.jobs.length && <p className="muted">No jobs queued yet.</p>}</div></section>
        </div>}

        {view === "experience" && <div className="split">
          <section className="panel"><div className="panel-head"><div><h2>Repair memory</h2><p>Consented lessons and reviewed maintenance records.</p></div></div>
            <form className="inline search" onSubmit={(e) => { e.preventDefault(); void run("search", async () => { setRecords(await apiRequest<ExperienceRecord[]>(`${twinPath}/experience?q=${encodeURIComponent(query)}`)); return ""; }); }}>
              <input aria-label="Search repair memory" placeholder="Search by keyword or record ID" value={query} onChange={(e) => { setQuery(e.target.value); setRecords(null); }} /><button className="button" disabled={!!busy}>Search</button>
            </form>
            <div className="stack">{experience.map((item) => <article className="record" key={item.id}><div className="inline record-head"><small>{item.id}</small><span className="badge">{item.reviewed_by ? "Reviewed" : "Pending review"}</span></div><h3>{item.title}</h3><p>{item.summary}</p><small>{item.reviewed_by ? `Reviewed by ${item.reviewed_by}` : item.author_name}</small>{!item.reviewed_by && <button className="button compact" disabled={!!busy} onClick={() => void run("review", async () => { await post(`${twinPath}/experience/${item.id}/review`, supervisor); setRecords(null); return "Lesson reviewed. It can now be cited as evidence."; })}>Review as supervisor</button>}{item.reviewed_by && <LessonTranslation record={item} />}
                {item.record_type === "operator_lesson" && <button className="button compact" disabled={!!busy} onClick={() => void run("retire", async () => { await post(`${twinPath}/experience/${item.id}/retire`, supervisor); setRecords(null); return "Lesson retired from new searches and citations."; })}>Retire lesson</button>}</article>)}{data && !experience.length && <p className="muted">No matching records.</p>}</div>
          </section>
          <section className="panel"><div className="panel-head"><div><h2>Capture a lesson</h2><p>Add a fictional observation to the review queue.</p></div></div><form className="stack" onSubmit={(e) => { e.preventDefault(); void run("save", async () => { await post(`${twinPath}/experience`, { title: lessonTitle, summary: lesson, consent_granted: consent }); setLessonTitle(""); setLesson(""); setConsent(false); setRecords(null); return "Lesson saved for supervisor review."; }); }}>
            <label>Title<input required maxLength={160} value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} /></label>
            <label>Observation<textarea required maxLength={2000} value={lesson} onChange={(e) => setLesson(e.target.value)} /></label>
            <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Consent to retain this lesson</label>
            <button className="button primary" disabled={!consent || !!busy}>Save lesson</button>
          </form></section>
        </div>}

        {view === "process" && <div className="split">
          <section className="panel"><div className="panel-head"><div><h2>Maintenance work</h2><p>Incidents, evidence, and shift ownership.</p></div><span className="badge">{open.length} open</span></div><div className="stack">{data?.incidents.map((incident) => {
            const ticket = data.tickets.find((item) => item.incident_id === incident.id);
            return <article className="record" key={incident.id}><div className="inline record-head"><small>{ticket?.ticket_number ?? `Incident #${incident.id}`}</small><span className="badge">{incident.status}</span></div><h3>{ticket?.title ?? "Sustained signal"}</h3><p>{incident.alert_message}</p><p><strong>{incident.owner_name}</strong> · {incident.assigned_shift}</p><div className="chips">{incident.evidence_citations.map((item) => <Link href="/experience" key={item.record_id} title={item.title}>{item.record_id}</Link>)}</div>{incident.status === "open" && <div className="stack result">
              {incident.acknowledged_by ? <small>Acknowledged by {incident.acknowledged_by}</small> : <button className="button compact" disabled={!!busy} onClick={() => void run("acknowledge", async () => { await post(`${twinPath}/process/incidents/${incident.id}/acknowledge`, { actor: incident.owner_name }); return "Alert acknowledged. The work remains open."; })}>Acknowledge alert</button>}
              <label>Inspection findings<textarea maxLength={1200} value={findings[incident.id] ?? ""} onChange={(e) => setFindings({ ...findings, [incident.id]: e.target.value })} /></label>
              <button className="button compact" disabled={!!busy || !findings[incident.id]?.trim()} onClick={() => void run("resolve", async () => { await post(`${twinPath}/process/incidents/${incident.id}/resolve`, { ...supervisor, findings: findings[incident.id] }); return "Inspection recorded and ticket closed."; })}>Record findings and resolve</button>
            </div>}</article>;
          })}{data && !data.incidents.length && <p className="muted">No incidents. Sustained vibration on an active rule creates one here.</p>}</div></section>
          <section className="panel"><div className="panel-head"><div><h2>Shift handover</h2><p>Transfer open work and generate a cited briefing.</p></div></div><form className="stack" onSubmit={(e) => { e.preventDefault(); void run("handover", async () => { await post("/api/handovers", { from_shift: open[0]?.assigned_shift ?? "Current shift", outgoing_owner: open[0]?.owner_name ?? "Ravi Kumar", to_shift: receiverShift, incoming_owner: owner, language_code: language }); return "Handover saved and open work transferred."; }); }}>
            <label>Incoming owner<input required value={owner} maxLength={80} onChange={(e) => setOwner(e.target.value)} /></label><label>Incoming shift<input required value={receiverShift} maxLength={40} onChange={(e) => setReceiverShift(e.target.value)} /></label><label>Briefing language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{Object.entries(languages).map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label><button className="button primary" disabled={!!busy}>Generate handover</button>
          </form>{handover && <article className="record result"><small>{handover.from_shift} → {handover.to_shift}</small><p>{handover.grounded_summary}</p>{handover.audio_base64 && <audio controls src={`data:audio/wav;base64,${handover.audio_base64}`} />}</article>}</section>
        </div>}

        {view === "agent" && <div className="split">
          <div className="stack">
            <section className="panel"><div className="panel-head"><div><h2>Program a monitoring rule</h2><p>Speak naturally. The agent drafts and tests the instruction before activation.</p></div></div>
              <form className="stack" onSubmit={program}><label>Instruction language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{Object.entries(languages).map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label>
                <div className="inline wrap"><button type="button" className={`button ${recording ? "recording" : ""}`} disabled={!!busy} aria-pressed={recording} onClick={() => void record()}>{recording ? "■ Stop and transcribe" : "● Record instruction"}</button><label className="button upload">Upload audio<input type="file" accept="audio/*" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void transcribe(file); }} /></label><button type="button" className="plain" disabled={!!busy || recording} onClick={() => void run("example", async () => { const result = await post<{ transcript: string }>("/api/voice/transcribe", { language_code: language }); loadTranscript(result.transcript, "sample transcript"); return ""; })}>Use example</button></div>
                <label>Instruction<textarea required maxLength={2000} value={transcript} placeholder="Watch Machine 12 vibration above 7.5 mm/s for five minutes and tell maintenance…" onChange={(e) => setTranscript(e.target.value)} /></label>
                {voiceSource && <small className="muted">Source · {label(voiceSource)}</small>}
                <button className="button primary" disabled={!!busy || recording || !transcript.trim()}>{busy === "program" ? "Planning and running replay…" : "Draft and test rule"} <span>→</span></button>
              </form>
            </section>
            {currentRule && <section className="panel"><div className="panel-head"><div><h2>{currentRule.rule_code}</h2><p>{label(currentRule.draft_provider)}</p></div><span className="badge">{label(currentRule.status)}</span></div>
              <p className="copy">{currentRule.readback_text}</p>
              {currentRule.validation_errors_json.length > 0 && <div className="message error"><strong>Clarification needed</strong><ul>{currentRule.validation_errors_json.map((item) => <li key={item}>{item}</li>)}</ul></div>}
              {currentRule.replay_summary_json && <div className="rows">{currentRule.replay_summary_json.results.map((result) => <div key={result.name}><span>{label(result.name)}</span><span className="badge">{result.passed ? "Passed" : "Failed"}</span></div>)}</div>}
              <div className="inline wrap result"><button className="button" disabled={!!busy} onClick={() => void run("readback", async () => { const result = await post<{ audio_base64: string | null }>("/api/voice/speak", { text: currentRule.readback_text, language_code: language }); setAudio(result.audio_base64 ?? ""); return result.audio_base64 ? "Readback ready." : "Spoken readback is unavailable."; })}>Listen to rule</button>{currentRule.status === "replayed" && <button className="button primary" disabled={!!busy} onClick={() => void run("approve", async () => { await post(`/api/rules/${currentRule.id}/approval`, { supervisor_name: supervisor.reviewer, supervisor_role: supervisor.role }); return "Rule active. The monitoring worker will evaluate incoming readings."; })}>Approve as supervisor</button>}{currentRule.status === "active" && <Link className="button" href="/machine">Open machine twin ↗</Link>}</div>
              {audio && <audio controls src={`data:audio/wav;base64,${audio}`} />}
            </section>}
          </div>
          <section className="panel"><div className="panel-head"><div><h2>Agent roles</h2><p>From instruction to shift handover.</p></div></div><div className="activity">{roles.map((role) => <div key={role.name}><i /><div><b>{role.name}</b><small>{role.detail}</small></div></div>)}</div></section>
        </div>}
      </div>
    </main>
  </div>;
}
