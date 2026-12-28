"use client";

import { Asset, Fleet, Registration, openAsset } from "./Fleet";
import { AlertPlayback } from "./AlertPlayback";
import { LANGUAGE_LABELS as languages } from "@/lib/languages";
import { useAccount } from "./Session";
import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { InspectionRegion } from "@/components/spatial/InspectionSlot";
import { studioSignals } from "@/lib/spatial/inspect";
import { apiRequest, ExperienceRecord, MonitoringRule, SensorReading, WorkspacePayload } from "@/lib/api";

export type View = "overview" | "machine" | "experience" | "process" | "agent";
import { Ribbon, tabs } from "./Ribbon";
import { Factory, History, RulePlan } from "./StudioViews";
import { Press, Samples } from "./PressView";
import { ArrowUpRight, Mic } from "lucide-react";
const roles = [
  { name: "Voice agent", detail: "Saaras · instruction capture" },
  { name: "Planning agent", detail: "Sarvam 105B · rule and replay" },
  { name: "Monitoring agent", detail: "Durable worker · telemetry and tickets" },
  { name: "Evidence agent", detail: "Reviewed lessons · source retrieval" },
  { name: "Handover agent", detail: "Token Factory + Bulbul · cited brief" },
];
const post = <T,>(path: string, body: unknown) => apiRequest<T>(path, { method: "POST", body: JSON.stringify(body) });
const date = (value: string) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const label = (value: string) => value.replaceAll("_", " ");


function LessonTranslation({ record, twinPath }: { record: ExperienceRecord; twinPath: string }) {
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

export default function KriyantWorkspace({ view = "overview", factory=false }: { factory?:boolean; view?: View }) {
  const { language: shellLanguage } = useEnterprise();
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
  const [reference,setReference]=useState("");
  const [selected,setSelected]=useState<number>();
  const [spoken,setSpoken]=useState("");
  const [lessonLanguage, setLessonLanguage] = useState("en-IN");
  const [lessonTitle, setLessonTitle] = useState("");
  const [lesson, setLesson] = useState("");
  const [consent, setConsent] = useState(false);
  const [owner, setOwner] = useState("");
  const [receiverShift, setReceiverShift] = useState("");
  const [findings, setFindings] = useState<Record<number, string>>({});
  const recorder = useRef<MediaRecorder | null>(null);
  const [assets,setAssets]=useState<Asset[]>([]);
  const [empty,setEmpty]=useState(false);
  const twinPath = "/api/twins/"+data?.machine.id;
  const refresh = useCallback(async () => {
    const fleet=await apiRequest<Asset[]>("/api/workspace/fleet");
    const selected=fleet.find(a=>a.id===sessionStorage.getItem("kriyant.asset"))??fleet[0];
    const result = await apiRequest<WorkspacePayload>("/api/workspace"+(selected?"?machine_id="+encodeURIComponent(selected.id):""));
    setAssets(fleet);
    setEmpty(!result.machine);
    setData(result.machine ? result : null);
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
  const currentRule = selected ? data?.rules.find(r=>r.id===selected) : data?.rules[0];
  useEffect(()=>{setAudio("");setSpoken("")},[currentRule?.id,language,transcript]);
  const activeRule = data?.rules.find((item) => item.status === "active");
  const asset=assets.find(a=>a.id===data?.machine.id);
  const studioPack = useMemo(() => studioSignals({
    readings: data?.readings ?? [],
    limits: data?.machine.approved_limits ?? {},
  }), [data]);
  const recordedIndustry = (asset?.industry ?? "").trim();
  const studioInspectionInput = useMemo(() => {
    if (!data || view !== "machine" || factory) return null;
    return {
      surface: "studio-machine" as const,
      industry: recordedIndustry || null,
      industrySource: recordedIndustry ? "asset-record" as const : "absent" as const,
      assetName: data.machine.name,
      language: shellLanguage,
      labels: studioPack.labels,
      lineId: data.machine.line || data.machine.id,
      lineLabel: data.machine.line,
      equipmentId: data.machine.id,
      equipmentName: data.machine.name,
      equipmentCode: data.machine.id,
      signals: studioPack.signals,
      bindings: [],
      assembly: null,
      geometry: null,
      geometryReviewed: false,
      archetype: null,
      archetypeTrusted: false,
      webgl: false,
      groups: null,
      window: null,
      canUpload: false,
      canSynthesize: false,
      fetchMode: "LIVE" as const,
      candidate: null,
    };
  }, [data, view, factory, recordedIndustry, shellLanguage, studioPack]);
  const signalKey=activeRule?.metric??Object.keys(data?.machine.approved_limits??{})[0];
  const signal=data?.machine.approved_limits[signalKey];
  const latest = data?.readings.filter((item) => item.metric === signalKey).at(-1);
  const handover = data?.handovers[0];
  const experience = records ?? data?.experience_records.filter((item) => item.consent_granted) ?? [];
  const reviewed = data?.experience_records.filter((item) => item.consent_granted && item.reviewed_by).length ?? 0;
  const limit = activeRule?.threshold ?? signal?.default_approved ?? 0;
  const title = factory ? "Factory overview" : view === "overview" ? "Command center" : tabs[view][0];
  const user = useAccount();
  const localOpen = user.role === "local";
  const canReview = localOpen || user.role === "supervisor";
  const supervisor = localOpen ? {} : { reviewer: user.name, role: user.role };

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
        machine_id: data?.machine.id, raw_transcript: original || transcript, corrected_transcript: transcript, language_code: language,
      });
      setSelected(result.id);
      setAudio("");
      if (result.validation_errors_json.length) return "The agent needs clarification before the rule can run.";
      return result.replay_passed ? "Replay passed. The rule is waiting for approval." : "Replay failed. Review the proposed rule.";
    });
  }

  function simulate(scenario: string) {
    void run("simulate", async () => {
      const result = await post<{ job_id: number }>("/api/simulator/telemetry", { machine_id: data?.machine.id, scenario, process_immediately: false });
      return `Simulated readings recorded. Monitoring job #${result.job_id} queued.`;
    });
  }

  const metric = <><span className="metric-value">{latest?.value.toFixed(1) ?? "—"}</span><span className="metric-unit">{signal?.unit}</span></>;
  const stale = !latest || ["bad","uncertain"].includes(latest.source) || Date.now() - new Date(latest.recorded_at).getTime() > 15_000;
  const status = data && stale ? "Unknown" : (data?.machine.status === "alerting" && open.length) ? "Attention needed" : activeRule ? "Monitoring" : data ? "Standby" : "Connecting";

  if(!data) return <main className="workspace" style={{maxWidth:560,margin:"8vh auto",padding:20}}>
    <section className="panel"><p className="context">KRIYANT / WORKSPACE</p>
      {error && <p role="alert">{error}</p>}
      {empty ? <Registration first/> : !error && <p>Loading workspace…</p>}
    </section>
  </main>;
  const plant = (asset?.site??"")+" / "+data.machine.line+" / "+data.machine.id;
  return <div className="shell">
    <Ribbon plant={plant} view={view} status={data?.sarvam_mode === "live" ? "Sarvam connected" : data ? "Demo mode" : "Connecting"}
      refresh={() => void refresh().then(() => setNotice("Workspace refreshed.")).catch(e => setError(e.message))}
      exportData={data?.readings.length ? () => {
        const rows = data.readings.map(r => [r.id, new Date(r.recorded_at).toISOString(), r.metric, r.value].join(","));
        const url = URL.createObjectURL(new Blob([["id,recorded_at,metric,value", ...rows].join("\n")], {type:"text/csv"}));
        const link = document.createElement("a");
        link.href = url;
        link.download = data.machine.id+"-signals.csv";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } : undefined}/>
    <main className="workspace">
      <div className={view === "overview" ? "home" : "content"}>
        <div className="inline wrap">
          <select aria-label="Selected machine" value={data.machine.id} disabled={!!busy} onChange={e=>openAsset(e.target.value)}>
            {assets.map(a=><option value={a.id} key={a.id}>{a.site} / {a.line} / {a.name} · {a.id}</option>)}
          </select>
          <Link className="button compact" href="/factory">Equipment registry</Link>
        </div>
        {view !== "overview" && <div className="page-title"><div><p className="context">{plant}</p><h1>{title}</h1></div></div>}
        {error && <div className="message error" role="alert">{error}</div>}
        {notice && <div className="message" role="status">{notice}</div>}
        {!data && !error && <p role="status" className="muted">Loading the factory workspace…</p>}

        {view === "overview" && <>
          <div className="desk">
            <section className="scene" id="snapshot" tabIndex={-1}>
              <div className="asset"><p className="context">{plant}</p><h1>{data.machine.name}</h1>
                <p>{data.machine.line}</p>
                <Link className="button primary" href="/agent"><Mic size={16}/> Voice rule</Link>
              </div>
              <Press high={!!latest && latest.value > limit}/>
              <Link href="/machine" className="instrument">
                <span>{signal?.label} <ArrowUpRight size={15}/></span>{metric}
                <small>Simulated · {latest ? stale ? "Stale" : "Fresh" : "No signal"}</small>
              </Link>
            </section>
            <aside className="inspector">
              <p className="context">INSPECTOR</p><h2>{status}</h2>
              <p className="muted">{activeRule ? activeRule.rule_code+" · "+activeRule.duration_seconds+"s" : "No active rule"}</p>
              <Link href="/process">Open incidents <b>{open.length}</b><ArrowUpRight/></Link>
              <Link href="/experience">Reviewed records <b>{reviewed}</b><ArrowUpRight/></Link>
            <section id="activity" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Agent activity</h2><p>Latest recorded events</p></div></div><div className="activity">{data?.audit_logs.slice(0, 4).map((event) => <div key={event.id}><i /><div><b>{label(event.action)}</b><small>{event.actor} · {date(event.created_at)}</small></div></div>)}{data && !data.audit_logs.length && <p className="muted">No activity recorded yet.</p>}</div></section>
            </aside>
          </div>
          <Samples readings={data.readings.filter(r=>r.metric===signalKey)} limit={limit} unit={signal?.unit??""}/>
        </>}

        {factory && <><Fleet assets={assets}/><Factory data={data}/></>}
        {view === "machine" && !factory && <div className="split">
          <section id="signal" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>{data.machine.name}</h2><p>{data.machine.line} · {asset?.source}</p></div><span className="badge">{status}</span></div><div className="reading">{metric}<p className="muted">{latest ? `Last signal ${date(latest.recorded_at)} · ${stale ? "Stale" : "Fresh"} · ${latest.source}` : "Signal unavailable"}</p></div><InspectionRegion input={studioInspectionInput}><Press high={!stale && !!latest && latest.value > limit}/></InspectionRegion>{data && <History data={data}/>}</section>
          {asset?.source==="gateway" ? <section className="panel"><h2>Equipment feed</h2>
            <p>{asset.industry} · {asset.site} / {asset.line}</p>
            <p>ERP equipment ID · {asset.equipment_ref || "Unmapped"}</p>
            <p>Signal · {signalKey} ({signal?.unit})</p>
            <p>Approved upper limit · {limit} {signal?.unit}</p>
            <code style={{overflowWrap:"anywhere"}}>POST /api/twins/{asset.id}/machine/samples</code>
            <p className="muted">Send timestamped samples from an approved gateway. Simulation is disabled for this asset.</p>
          </section> : <section id="simulator" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Signal simulator</h2><p>Feed a trace into the monitoring queue.</p></div></div><div className="stack">{[["brief_spike", "Brief spike"], ["data_gap_reset", "Telemetry gap"], ["sustained_breach", "Sustained excursion"], ["recovery_repeat", "Retry last episode"]].map(([id, title]) => <button type="button" className="button" disabled={!!busy} key={id} onClick={() => simulate(id)}>{title}<span>↗</span></button>)}</div><div className="rule-note">{activeRule ? `Active rule ${activeRule.rule_code} · ${activeRule.duration_seconds}s` : "Approve a rule in Agent Studio to evaluate these signals."}</div></section>}
          <section id="jobs" tabIndex={-1} className="panel span-all"><div className="panel-head"><div><h2>Monitoring jobs</h2><p>Durable queue · latest evaluations</p></div></div><div className="rows">{data?.jobs.slice(0, 8).map((job) => <div key={job.id}><span>Job #{job.id} · {label(job.job_type)}</span><span className="badge">{job.status}</span></div>)}{data && !data.jobs.length && <p className="muted">No jobs queued yet.</p>}</div></section>
        </div>}

        {view === "experience" && <div className="split">
          <section id="library" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Repair memory</h2><p>Consented lessons and reviewed maintenance records.</p></div></div>
            <form className="inline search" onSubmit={(e) => { e.preventDefault(); void run("search", async () => { setRecords(await apiRequest<ExperienceRecord[]>(`${twinPath}/experience?q=${encodeURIComponent(query)}`)); return ""; }); }}>
              <input aria-label="Search repair memory" placeholder="Search by keyword or record ID" value={query} onChange={(e) => { setQuery(e.target.value); setRecords(null); }} /><button className="button" disabled={!!busy}>Search</button>
            </form>
            <div className="stack">{experience.map((item) => <article className="record" key={item.id}><div className="inline record-head"><small>{item.id}</small><span className="badge">{item.reviewed_by ? "Reviewed" : "Pending review"}</span></div><h3>{item.title}</h3><p>{item.summary}</p>{item.tags?.filter(t=>t.startsWith("Reference:")).map(t=><p key={t}>{t}</p>)}<small>{item.reviewed_by ? `Reviewed by ${item.reviewed_by}` : item.author_name}</small>{canReview && (localOpen || item.author_name!==user.name) && !item.reviewed_by && <button className="button compact" disabled={!!busy} onClick={() => void run("review", async () => { await post(`${twinPath}/experience/${item.id}/review`, supervisor); setRecords(null); return "Lesson reviewed. It can now be cited as evidence."; })}>Approve lesson</button>}{item.reviewed_by && <LessonTranslation twinPath={twinPath} record={item} />}
                {canReview && item.record_type === "operator_lesson" && <button className="button compact" disabled={!!busy} onClick={() => void run("retire", async () => { await post(`${twinPath}/experience/${item.id}/retire`, supervisor); setRecords(null); return "Lesson retired from new searches and citations."; })}>Retire lesson</button>}</article>)}{data && !experience.length && <p className="muted">No matching records.</p>}</div>
          </section>
          <section id="lesson" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Capture a lesson</h2><p>Add a fictional observation to the review queue.</p></div></div><form className="stack" onSubmit={(e) => { e.preventDefault(); void run("save", async () => { await post(`${twinPath}/experience`, { language_code: lessonLanguage, title: lessonTitle, summary: lesson, reference, consent_granted: consent }); setReference(""); setLessonTitle(""); setLesson(""); setConsent(false); setRecords(null); return "Lesson saved for review."; }); }}>
            <label>Lesson language<select value={lessonLanguage} onChange={(e) => setLessonLanguage(e.target.value)}>
              {Object.entries(languages).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
            </select></label>
            <label>Title<input required maxLength={160} value={lessonTitle} onChange={(e) => setLessonTitle(e.target.value)} /></label>
            <label>Repair reference<input value={reference} maxLength={120} placeholder="Work order or manual section" onChange={e=>setReference(e.target.value)} /></label>
            <label>Observation<textarea required maxLength={2000} value={lesson} onChange={(e) => setLesson(e.target.value)} /></label>
            <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> Consent to retain this lesson</label>
            <button className="button primary" disabled={!consent || !!busy}>Save lesson</button>
          </form></section>
        </div>}

        {view === "process" && user.subject && <section id="incidents" className="panel">
          <div className="panel-head"><h2>Maintenance work · {data.machine.id}</h2>
            <div className="inline wrap"><Link className="button" href="/incidents">All incidents</Link>
            <Link id="handover" className="button primary" href="/handover">Shift handover</Link></div>
          </div>
          {data.incidents.map(item=><article key={item.id} className="record">
            <div className="inline record-head"><Link href={"/incidents/"+item.id}>{item.alert_message} ↗</Link>
              <span className="badge">{item.owner_name}</span></div>
            <p>ERP · {item.ticket} · {new Date(item.created_at).toLocaleString()}</p>
          </article>)}
          {!data.incidents.length && <p>No incidents for this asset.</p>}
        </section>}
        {view === "process" && !user.subject && <div className="split">
          <section id="incidents" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Maintenance work</h2><p>Incidents, evidence, and shift ownership.</p></div><span className="badge">{open.length} open</span></div><div className="stack">{data?.incidents.map((incident) => {
            const ticket = data.tickets.find((item) => item.incident_id === incident.id);
            return <article className="record" key={incident.id}><div className="inline record-head"><small>{ticket?.ticket_number ?? `Incident #${incident.id}`}</small><span className="badge">{incident.status}</span></div><h3>{ticket?.title ?? "Sustained signal"}</h3><p>{incident.alert_message}</p><AlertPlayback key={incident.alert_message} message={incident.alert_message} /><p><strong>{incident.owner_name}</strong> · {incident.assigned_shift}</p><div className="chips">{incident.evidence_citations.map((item) => <Link href="/experience" key={item.record_id} title={item.title}>{item.record_id}</Link>)}</div>{incident.status === "open" && <div className="stack result">
              {incident.acknowledged_by ? <small>Acknowledged by {incident.acknowledged_by}</small> : <button className="button compact" disabled={!!busy} onClick={() => void run("acknowledge", async () => { await post(`${twinPath}/process/incidents/${incident.id}/acknowledge`, { actor: incident.owner_name }); return "Alert acknowledged. The work remains open."; })}>Acknowledge alert</button>}
              {canReview && <><label>Inspection findings<textarea maxLength={1200} value={findings[incident.id] ?? ""} onChange={(e) => setFindings({ ...findings, [incident.id]: e.target.value })} /></label>
              <button className="button compact" disabled={!!busy || !findings[incident.id]?.trim()} onClick={() => void run("resolve", async () => { await post(`${twinPath}/process/incidents/${incident.id}/resolve`, { ...supervisor, findings: findings[incident.id] }); return "Inspection recorded and ticket closed."; })}>Record findings and resolve</button></>}
            </div>}</article>;
          })}{data && !data.incidents.length && <p className="muted">No incidents. Sustained excursion on an active rule creates one here.</p>}</div></section>
          <section id="handover" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Shift handover</h2><p>Transfer open work and generate a cited briefing.</p></div></div><form className="stack" onSubmit={(e) => { e.preventDefault(); void run("handover", async () => { await post("/api/handovers", { machine_id: data?.machine.id, from_shift: open[0]?.assigned_shift ?? "Current shift", outgoing_owner: open[0]?.owner_name ?? "Unassigned", to_shift: receiverShift, incoming_owner: owner, language_code: language }); return "Handover saved and open work transferred."; }); }}>
            <label>Incoming owner<input required value={owner} maxLength={80} onChange={(e) => setOwner(e.target.value)} /></label><label>Incoming shift<input required value={receiverShift} maxLength={40} onChange={(e) => setReceiverShift(e.target.value)} /></label><label>Briefing language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{Object.entries(languages).map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label><button className="button primary" disabled={!!busy}>Generate handover</button>
          </form>{handover && <article className="record result"><small>{handover.from_shift} → {handover.to_shift}</small><p>{handover.grounded_summary}</p>{handover.audio_base64 && <audio controls src={`data:audio/wav;base64,${handover.audio_base64}`} />}</article>}</section>
        </div>}

        {view === "agent" && <div className="split">
          <div className="stack">
            <section id="instruction" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Program a monitoring rule</h2><p>Speak naturally. The agent drafts and tests the instruction before activation.</p></div></div>
              <form className="stack" onSubmit={program}><label>Instruction language<select value={language} onChange={(e) => setLanguage(e.target.value)}>{Object.entries(languages).map(([id, name]) => <option value={id} key={id}>{name}</option>)}</select></label>
                <div className="inline wrap"><button type="button" className={`button ${recording ? "recording" : ""}`} disabled={!!busy} aria-pressed={recording} onClick={() => void record()}>{recording ? "■ Stop and transcribe" : "● Record instruction"}</button><label className="button upload">Upload audio<input type="file" accept="audio/*" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void transcribe(file); }} /></label></div>
                <label>Instruction<textarea required maxLength={2000} value={transcript} placeholder="Describe the signal, threshold, duration and action…" onChange={(e) => setTranscript(e.target.value)} /></label>
                <button type="button" className="button" disabled={!transcript.trim() || !!busy || recording} onClick={()=>void run("listen",async()=>{
                  setAudio("");setSpoken("");
                  const response=await post<{audio_base64:string|null}>("/api/voice/speak",{text:transcript,language_code:language});
                  setAudio(response.audio_base64??"");
                  return response.audio_base64?"Play the edited transcript below.":"Audio unavailable. Check the transcript and continue by typing.";
                })}>Listen to edited transcript</button>
                {audio && !spoken && <audio controls src={"data:audio/wav;base64,"+audio}/>}
                {voiceSource && <small className="muted">Source · {label(voiceSource)}</small>}
                <button className="button primary" disabled={!!busy || recording || !transcript.trim()}>{busy === "program" ? "Planning and running replay…" : "Draft and test rule"} <span>→</span></button>
              </form>
            </section>
            {!!data?.rules.length && <label>Review version<select value={currentRule?.id??""} onChange={e=>setSelected(Number(e.target.value))}>
              {data.rules.map(r=><option key={r.id} value={r.id}>{r.rule_code} · {r.status} · {r.author_name}</option>)}
            </select></label>}
            {currentRule && <section className="panel"><div className="panel-head"><div><h2>{currentRule.rule_code}</h2><p>{label(currentRule.draft_provider)}</p></div><span className="badge">{label(currentRule.status)}</span></div>
              <p className="copy">{currentRule.readback_text}</p>
              <RulePlan rule={currentRule}/>
              <div className="inline wrap">
                <button className="button" disabled={!!busy} onClick={()=>{
                  setLanguage(currentRule.language_code);
                  loadTranscript(currentRule.corrected_transcript,"new draft");
                  document.querySelector<HTMLTextAreaElement>("#instruction textarea")?.focus()
                }}>Create new draft</button>
                {canReview && currentRule.status==="active" && <button className="button" disabled={!!busy} onClick={()=>void run("pause",async()=>{
                  await post("/api/rules/"+currentRule.id+"/pause",{});
                  return "Monitoring paused. Create and test a new version to resume.";
                })}>Pause monitoring</button>}
                {!localOpen && currentRule.status==="replayed" && currentRule.author_name===user.name && <small>Awaiting a different supervisor.</small>}
              </div>
              {currentRule.validation_errors_json.length > 0 && <div className="message error"><strong>Clarification needed</strong><ul>{currentRule.validation_errors_json.map((item) => <li key={item}>{item}</li>)}</ul></div>}
              {currentRule.replay_summary_json && <div className="rows">{currentRule.replay_summary_json.results.map((result) => <div key={result.name}><span>{label(result.name)}</span><span className="badge">{result.passed ? "Passed" : "Failed"}</span></div>)}</div>}
              <div className="inline wrap result"><button className="button" disabled={!!busy} onClick={() => void run("readback", async () => { const result = await post<{ text:string; audio_base64: string | null }>("/api/voice/speak", { translate_from_english:true, text: currentRule.readback_text, language_code: language }); setSpoken(result.text); setAudio(result.audio_base64 ?? ""); return result.audio_base64 ? "Readback ready." : "Spoken readback is unavailable."; })}>Listen to rule</button>{canReview && (localOpen || currentRule.author_name!==user.name) && (!transcript || transcript.trim()===currentRule.corrected_transcript) && currentRule.status === "replayed" && <button className="button primary" disabled={!!busy} onClick={() => void run("approve", async () => { await post(`/api/rules/${currentRule.id}/approval`, { supervisor_name: supervisor.reviewer, supervisor_role: supervisor.role }); return "Rule active. The monitoring worker will evaluate incoming readings."; })}>Activate rule</button>}{currentRule.status === "active" && <Link className="button" href="/machine">Open machine twin ↗</Link>}</div>
              {spoken && <p>{spoken}</p>}{spoken && audio && <audio controls src={`data:audio/wav;base64,${audio}`} />}
            </section>}
          </div>
          <section id="roles" tabIndex={-1} className="panel"><div className="panel-head"><div><h2>Agent roles</h2><p>From instruction to shift handover.</p></div></div><div className="activity">{roles.map((role) => <div key={role.name}><i /><div><b>{role.name}</b><small>{role.detail}</small></div></div>)}</div></section>
        </div>}
      </div>
    </main>
  </div>;
}
