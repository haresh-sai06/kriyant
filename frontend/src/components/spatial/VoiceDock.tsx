"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Mic, Square, VolumeX } from "lucide-react";
import type { FloorPresentation } from "@/lib/spatial/floor";
import {
  COMMAND_GROUPS,
  beginPlayback,
  beginRecording,
  cancelCapture,
  denyMicrophone,
  failTranscription,
  finishPlayback,
  interruptPlayback,
  noteExternalSelection,
  notePlaybackProvider,
  submitQuestion,
  completeTranscription,
  beginTranscription,
  type VoiceAnswer,
  type VoiceScope,
  type VoiceSession,
  type VoiceWorld,
  createVoiceSession,
} from "@/lib/spatial/voice";
import styles from "./spatial.module.css";

import VoiceOrb from "./VoiceOrb";
import css from "./process.module.css";
import {apiRequest} from "@/lib/api";

const ERROR_LABEL: Record<string, string> = {
  microphone: "Microphone",
  transcription: "Transcription",
  evidence: "Evidence",
  playback: "Playback",
};

export function VoiceDock({
  scope,
  world,
  language,
  stageMounted,
  selectedId,
  preferredSignalByAsset,
  onFocus,
  onClear,
  onSignal,
  onPresentation,
}: {
  scope: VoiceScope;
  world: VoiceWorld;
  language: string;
  stageMounted: boolean;
  selectedId: string | null;
  preferredSignalByAsset: Readonly<Record<string, string>>;
  onFocus: (assetId: string) => void;
  onClear: () => void;
  onSignal: (assetId: string, signalId: string) => void;
  onPresentation: (presentation: FloorPresentation) => void;
}) {
  const [session, setSession] = useState<VoiceSession>(() => createVoiceSession(scope));
  const [turns,setTurns]=useState<string[]>([]);
  const [expanded,setExpanded]=useState(false);
  const [input,setInput]=useState<MediaStream|null>(null);
  const [draft, setDraft] = useState("");
  const sessionRef = useRef(session);
  const worldRef = useRef(world);
  const languageRef = useRef(language);
  const stageRef = useRef(stageMounted);
  const signalsRef = useRef(preferredSignalByAsset);
  const mounted = useRef(true);
  const turnRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const appliedTurn = useRef<number | null>(null);
  sessionRef.current = session;
  worldRef.current = world;
  languageRef.current = language;
  stageRef.current = stageMounted;
  signalsRef.current = preferredSignalByAsset;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      releaseCapture();
      if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    };
  }, []);

  useEffect(() => {
    setSession((current) => noteExternalSelection(current, selectedId));
  }, [selectedId]);

  useEffect(() => {
    turnRef.current = -1;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    setSession((current) => {
      const stopped = current.turn.phase === "recording" || current.turn.phase === "transcribing"
        ? cancelCapture(current, current.turn.id)
        : current;
      return interruptPlayback(stopped);
    });
  }, [language]);

  useEffect(() => {
    if (session.turn.phase !== "ready" || !session.turn.draft) return;
    if (appliedTurn.current === session.turn.id) return;
    appliedTurn.current = session.turn.id;
    setDraft(session.turn.draft);
  }, [session.turn.id, session.turn.phase, session.turn.draft]);

  function releaseCapture() {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function applyEffect(answer: VoiceAnswer | null) {
    const effect = answer?.effect;
    if (!effect || effect.kind === "none") return;
    if (effect.kind === "clear-selection") {
      onPresentation("floor");
      onClear();
      return;
    }
    onPresentation(effect.presentation ?? "floor");
    if (effect.signalId) onSignal(effect.assetId, effect.signalId);
    onFocus(effect.assetId);
  }

  function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    turnRef.current = -1;
    releaseCapture();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    const next = submitQuestion(
      sessionRef.current,
      trimmed,
      worldRef.current,
      Date.now(),
      languageRef.current,
      stageRef.current,
      signalsRef.current,
    );
    sessionRef.current = next;
    setSession(next);
    applyEffect(next.turn.answer);
    if(next.turn.answer){
      const entry=trimmed+"\n"+next.turn.answer.text;
      setTurns(old=>[...old,entry].slice(-40));
      setDraft("");
      playAnswer();
    }
  }

  async function beginMic() {
    const begun = beginRecording(sessionRef.current);
    if (!begun.ok) return;
    sessionRef.current = begun.session;
    setSession(begun.session);
    turnRef.current = begun.turnId;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      if (mounted.current) {
        setSession((current) => denyMicrophone(
          current,
          begun.turnId,
          "This browser has no microphone API. Type the question. Nothing was recorded.",
        ));
      }
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (!mounted.current || turnRef.current !== begun.turnId) return;
      setSession((current) => denyMicrophone(current, begun.turnId));
      return;
    }
    if (!mounted.current || turnRef.current !== begun.turnId) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      stream.getTracks().forEach((track) => track.stop());
      setSession((current) => denyMicrophone(
        current,
        begun.turnId,
        "This browser cannot record a clip. Type the question. The microphone was stopped.",
      ));
      return;
    }
    streamRef.current = stream;
    setInput(stream);
    let recorder:MediaRecorder;
    try{recorder=new MediaRecorder(stream)}catch{
      releaseCapture();setSession(current=>denyMicrophone(current,begun.turnId));return;
    }
    recorderRef.current = recorder;
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach(track=>track.stop());
      if(!mounted.current||turnRef.current!==begun.turnId)return;
      streamRef.current=null;
      setInput(null);
      const type=recorder.mimeType.split(";")[0]||"audio/webm";
      const body=new FormData();
      body.append("file",new Blob(chunks,{type}),"question."+type.split("/")[1]);
      body.append("language_code",languageRef.current);
      setSession(current=>beginTranscription(current,begun.turnId));
      try{
        const result=await apiRequest<{transcript:string;provider:string}>("/v1/enterprise/assistant/listen",{headers:{"X-Org-Id":scope.orgId},method:"POST",body});
        if(!mounted.current||turnRef.current!==begun.turnId)return;
        if(result.provider!=="sarvam_saaras_live"||!result.transcript.trim())throw Error();
        const ready=completeTranscription(beginTranscription(begun.session,begun.turnId),begun.turnId,result.transcript);
        sessionRef.current=ready;
        setDraft(result.transcript);
        ask(result.transcript);

      }catch{
        if(mounted.current&&turnRef.current===begun.turnId)setSession(current=>failTranscription(current,begun.turnId,"Speech unavailable. Type a question or check Sarvam settings."));
      }
    };
    const limit=window.setTimeout(()=>{if(recorder.state==="recording")recorder.stop()},20000);
    recorder.addEventListener("stop",()=>clearTimeout(limit),{once:true});
    recorder.start();
  }

  function cancelRecording() {
    const turnId = turnRef.current;
    turnRef.current = -1;
    releaseCapture();
    setSession((current) => cancelCapture(current, turnId));
  }

  function finishRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    recorder.stop();
  }

  function stopAudio() {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    setSession((current) => interruptPlayback(current));
  }

  function playAnswer() {
    const begun = beginPlayback(sessionRef.current);
    if (!begun.ok) return;
    const plan = begun.session.turn.answer?.speech;
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth || !plan) {
      const unavailable = notePlaybackProvider(
        begun.session,
        begun.token,
        "unavailable",
        "Speech playback is unavailable in this browser. The caption remains.",
      );
      sessionRef.current = unavailable;
      setSession(unavailable);
      return;
    }
    synth.cancel();
    const marked = notePlaybackProvider(begun.session, begun.token, "browser", null);
    sessionRef.current = marked;
    setSession(marked);
    const utterance = new SpeechSynthesisUtterance(plan.caption);
    utterance.rate=1.08;
    utterance.lang = plan.spokenCode;
    const token = begun.token;
    utterance.onend = () => {
      if (!mounted.current) return;
      setSession((current) => {
        const next = finishPlayback(current, token);
        sessionRef.current = next;
        return next;
      });
    };
    utterance.onerror=utterance.onend;
    synth.speak(utterance);
  }

  function onFormKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Escape" || session.turn.phase !== "recording") return;
    event.preventDefault();
    event.stopPropagation();
    cancelRecording();
  }

  const recording = session.turn.phase === "recording";
  const transcribing = session.turn.phase === "transcribing";
  const answer = session.turn.answer;
  const error = session.turn.error;

  if(!expanded)return <button className={css.ask} onClick={()=>setExpanded(true)} aria-expanded={false}><VoiceOrb large={false} stream={null} playing={false}/>Ask Kriyant <Mic size={17}/></button>;
  return (
    <section className={css.panel} aria-label="Factory questions" id="spatial-voice-dock">
      <header><strong>{recording?"Listening…":transcribing?"Transcribing…":session.turn.playing?"Kriyant · Speaking":"Ask Kriyant"}</strong>
      <button className={styles.barButton} onClick={()=>{cancelRecording();stopAudio();setExpanded(false)}}>Close</button></header>
      <VoiceOrb large stream={recording?input:null} playing={session.turn.playing}/>
      <p>Try “Which machine needs me?” Microphone clips go to Sarvam for transcription after stopping or after 20 seconds.</p>
      <form
        className={styles.voiceForm}
        onSubmit={(event) => {
          event.preventDefault();
          ask(draft);
        }}
        onKeyDown={onFormKeyDown}
      >
        <label className={styles.voiceField} htmlFor="spatial-voice-question">
          <span className={styles.voiceLabel}>Question</span>
          <input
            id="spatial-voice-question"
            className={styles.voiceInput}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            autoComplete="off"
            enterKeyHint="send"
          />
        </label>
        <div className={styles.voiceActions}>
          <button type="button" className={styles.barButton} aria-pressed={recording} disabled={recording || transcribing} onClick={() => void beginMic()}>
            <Mic size={16} aria-hidden="true" />
            Microphone
          </button>
          {recording ? (
            <>
              <button type="button" className={styles.barButton} onClick={cancelRecording}>
                Cancel recording
              </button>
              <button type="button" className={styles.barButton} onClick={finishRecording}>
                <Square size={14} aria-hidden="true" />
                Stop recording and ask
              </button>
            </>
          ) : null}
          <button type="submit" className={styles.barButton} disabled={!draft.trim()}>
            Ask
          </button>
          <button type="button" className={styles.barButton} onClick={stopAudio}>
            <VolumeX size={16} aria-hidden="true" />
            Stop audio
          </button>
        </div>
      </form>
      {recording ? (
        <p className={styles.voiceLive} role="status">Recording. This is one clip, not a continuous listener. Cancel discards it.</p>
      ) : null}
      {transcribing ? <p role="status">Transcribing this clip.</p> : null}
      {error ? (
        <p className={styles.voiceError} role="alert">
          <span className={styles.kicker}>{ERROR_LABEL[error.kind] ?? "Error"}</span>
          {error.message}
        </p>
      ) : null}
      <details className={styles.voiceCommands}>
        <summary>History</summary>
        {turns.slice(0,-1).map((t,i)=><p key={i} style={{whiteSpace:"pre-line"}}>{t}</p>)}
        {turns.length>0&&<p>{turns[turns.length-1].split("\n")[0]}</p>}
      {answer ? (
        <div className={styles.voiceResult} aria-live="polite">
          <p className={styles.voiceAnswer}>{answer.text}</p>
          {answer.alternatives.length > 0 ? (
            <ul className={styles.assetRows}>
              {answer.alternatives.map((option, index) => (
                <li key={option.id}>
                  <button type="button" className={styles.assetButton} onClick={() => ask(option.label)}>
                    <span className={styles.assetName}>{index === 0 ? "Priority" : "Alternative"}</span>
                    <span>{option.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <p className={styles.kicker}>Caption</p>
          <p className={styles.voiceCaption} lang="en">{answer.caption}</p>
          <p className={styles.voiceNote}>{answer.speech.note}</p>
          {answer.source.href ? (
            <a className={styles.textButton} href={answer.source.href}>
              {answer.source.label}
            </a>
          ) : (
            <p className={styles.voiceNote}>{answer.source.label}. {answer.source.detail}</p>
          )}
          <button type="button" className={styles.barButton} onClick={playAnswer}>
            Play answer
          </button>
        </div>
      ) : null}
      </details>
      <details className={styles.voiceCommands}>
        <summary>Supported commands</summary>
        <p>These commands do not start, stop, or connect equipment.</p>
        <ul>
          {COMMAND_GROUPS.map((group) => (
            <li key={group.intent}>
              <strong>{group.title}.</strong> {group.phrases.join(" · ")}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
