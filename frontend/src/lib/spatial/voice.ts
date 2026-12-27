/**
 * Phase 06 factory questions.
 * Pure: no fetch, no microphone, no speech synthesis, no timer.
 * The dock matches a fixed phrase list. It does not call Studio speech or the
 * enterprise workflow compiler. Answers use only the world the caller passes.
 */

import { SUPPORTED_LANGUAGES } from "../languages.ts";
import {
  composeEvidence,
  type EvidencePanel,
  type EvidenceSampleInput,
  type FactoryEvidenceMachine,
} from "./focus.ts";
import {
  ACTIVE_INCIDENT_STATUSES,
  PRODUCTION_RELATIONS,
  emptyPlantCopy,
  type FloorEdgeInput,
  type FloorIncidentRow,
  type FloorPresentation,
} from "./floor.ts";
import { parseInstant } from "./model.ts";
import type { TwinFetchMode } from "./preview.ts";
import type { NavigationResult } from "./types.ts";

export const VOICE_INTENTS = [
  "list_attention",
  "focus_asset",
  "show_signal",
  "check_limit",
  "explain_change",
  "trace_dependencies",
  "show_historical_range",
  "return_to_line",
  "prepare_draft_link",
] as const;

export type VoiceIntentName = (typeof VOICE_INTENTS)[number];

/** Studio rejects audio above this size. This dock never uploads the clip. */
export const FACTORY_CLIP_MAX_BYTES = 10 * 1024 * 1024;

export const DRAFT_LINK_HREF = "/overview#quick-voice-input";

export const FACTORY_SPEECH = {
  transcription: "unavailable",
  upload: false,
  maxClipBytes: FACTORY_CLIP_MAX_BYTES,
  studioTranscribe: "POST /api/voice/transcribe-audio",
  studioSpeak: "POST /api/voice/speak",
  enterpriseCommand: "POST /v1/enterprise/ai/voice/command",
} as const;

export const COMMAND_GROUPS: readonly { intent: VoiceIntentName; title: string; phrases: readonly string[] }[] = [
  {
    intent: "list_attention",
    title: "List attention",
    phrases: [
      "Which machine needs me?",
      "What needs attention?",
      "List attention",
      "எந்த இயந்திரம் எனக்கு தேவை",
      "எந்த machine needs me",
      "Which machine எனக்கு தேவை",
    ],
  },
  {
    intent: "focus_asset",
    title: "Focus an asset",
    phrases: ["Show the press", "Focus PRS-1", "Open the feeder"],
  },
  {
    intent: "show_signal",
    title: "Show the signal",
    phrases: ["Show me why", "Show the signal", "ஏன் காட்டு", "Signal காட்டு"],
  },
  {
    intent: "check_limit",
    title: "Check a limit",
    phrases: ["Has a limit been crossed?", "Has the limit been crossed?", "Is the limit crossed?"],
  },
  {
    intent: "explain_change",
    title: "Explain a change",
    phrases: ["What changed?", "What changed on it?", "என்ன மாறியது"],
  },
  {
    intent: "trace_dependencies",
    title: "Trace dependencies",
    phrases: ["Which machines depend on it?", "What depends on it?", "இதை சார்ந்த இயந்திரங்கள்"],
  },
  {
    intent: "show_historical_range",
    title: "Show a historical range",
    phrases: ["Show the history", "Historical range", "வரலாறு காட்டு"],
  },
  {
    intent: "return_to_line",
    title: "Return to the line",
    phrases: ["Go back", "Return to the line", "திரும்பி வா"],
  },
  {
    intent: "prepare_draft_link",
    title: "Prepare a draft link",
    phrases: ["Prepare a draft", "Draft a rule", "வரைவு இணைப்பு"],
  },
];

const ATTENTION = [
  "which machine needs me",
  "what needs attention",
  "what needs your attention",
  "what needs my attention",
  "list attention",
  "எந்த இயந்திரம் எனக்கு தேவை",
  "எந்த machine needs me",
  "which machine எனக்கு தேவை",
];

const LIMIT_EXACT = [
  "has a limit been crossed",
  "has the limit been crossed",
  "is the limit crossed",
  "is a limit crossed",
];
const LIMIT_PREFIX = ["has a limit been crossed on", "has the limit been crossed on"];

const SIGNAL_EXACT = ["show me why", "show the signal", "show signal", "why", "ஏன் காட்டு", "signal காட்டு"];
const SIGNAL_PREFIX = ["show me why", "show the signal of", "show signal of"];

const CHANGE_EXACT = ["what changed", "what changed on it", "என்ன மாறியது"];
const CHANGE_PREFIX = ["what changed on", "what changed for"];

const DEPEND_EXACT = [
  "which machines depend on it",
  "what depends on it",
  "show dependencies",
  "dependencies",
  "இதை சார்ந்த இயந்திரங்கள்",
];
const DEPEND_PREFIX = ["which machines depend on", "what depends on", "dependencies of", "show dependencies of"];

const HISTORY_EXACT = [
  "show the history",
  "show history",
  "historical range",
  "show historical range",
  "show the historical range",
  "வரலாறு காட்டு",
];
const HISTORY_PREFIX = ["show the history of", "show history of", "historical range of", "show historical range of"];

const BACK = ["go back", "return to the line", "return to line", "back to the line", "திரும்பி வா"];

const DRAFT = ["prepare a draft link", "prepare a draft", "draft a rule", "draft link", "வரைவு இணைப்பு"];

const FOCUS_PREFIX = ["show me", "focus on", "show", "focus", "open", "go to", "காட்டு"];

const PRONOUNS = new Set(["it", "this", "that", "the machine", "அது", "இது"]);

const DOWNSTREAM_FROM_SOURCE = new Set(["feeds", "supplies", "drives", "outputs_to"]);

export interface VoiceScope {
  orgId: string;
  userId: string;
  membershipId: string;
}

export interface VoiceSignal {
  name: string;
  value: number | null;
  unit: string | null;
  observedAt: string | null;
  approvedLimit: { value: number; unit: string } | null;
  history: readonly { at: string; value: number }[];
  freshWithinMs: number | null;
}

export interface VoiceAsset {
  id: string;
  code: string;
  name: string;
  line: string | null;
  signals: readonly VoiceSignal[];
  incidents: readonly { id: string; status: string; text: string | null }[];
  /** True only when the caller supplies a warning that is not a factory status word. */
  warning?: boolean;
}

export interface VoiceEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
}

export interface VoiceWorld {
  orgId: string;
  fetchMode: TwinFetchMode;
  incidentFeed: "ready" | "loading" | "unavailable";
  graphSource: "LIVE" | "OFFLINE" | "absent";
  assets: readonly VoiceAsset[];
  edges: readonly VoiceEdge[];
}

export interface SpeechPlan {
  requestedCode: string;
  registryCode: string | null;
  spokenCode: string;
  nativeVoice: boolean;
  caption: string;
  note: string;
}

export interface VoiceSourceLink {
  label: string;
  href: string | null;
  detail: string;
}

export type VoiceEffect =
  | { kind: "none" }
  | { kind: "clear-selection" }
  | { kind: "focus"; assetId: string; signalId: string | null; presentation: FloorPresentation | null };

export type AnswerChannel = "ok" | "intent" | "evidence";

export interface VoiceAlternative {
  id: string;
  label: string;
}

export interface VoiceAnswer {
  intent: VoiceIntentName | "clarify" | "refuse" | "unsupported";
  channel: AnswerChannel;
  text: string;
  caption: string;
  alternatives: readonly VoiceAlternative[];
  source: VoiceSourceLink;
  effect: VoiceEffect;
  speech: SpeechPlan;
  /** Always empty. Asking a question does not post a process, rule, or handover. */
  writes: readonly [];
}

export interface ClarifyPending {
  prompt: string;
  options: readonly VoiceAlternative[];
}

export interface VoiceMemory {
  selectedId: string | null;
  lastIntent: string | null;
  clarify: ClarifyPending | null;
}

export type TurnPhase = "idle" | "recording" | "transcribing" | "ready";

export type TurnErrorKind = "microphone" | "transcription" | "evidence" | "playback";

export interface VoiceTurn {
  id: number;
  phase: TurnPhase;
  draft: string;
  error: { kind: TurnErrorKind; message: string } | null;
  answer: VoiceAnswer | null;
  playbackToken: number;
  playing: boolean;
  playbackProvider: "browser" | "unavailable" | null;
}

export interface VoiceSession {
  scope: VoiceScope;
  memory: VoiceMemory;
  turn: VoiceTurn;
}

type Parsed =
  | { kind: "attention" }
  | { kind: "show-signal"; query: string | null }
  | { kind: "limit"; query: string | null }
  | { kind: "change"; query: string | null }
  | { kind: "dependencies"; query: string | null }
  | { kind: "history"; query: string | null }
  | { kind: "back" }
  | { kind: "draft" }
  | { kind: "focus"; query: string | null }
  | { kind: "refuse"; message: string }
  | { kind: "unsupported" };

export function voiceScopeKey(scope: VoiceScope): string {
  return `${scope.orgId}\u001f${scope.userId}\u001f${scope.membershipId}`;
}

export function speechPlan(languageCode: string, caption: string): SpeechPlan {
  const code = languageCode.trim();
  const spec = SUPPORTED_LANGUAGES.find((item) => item.code === code) ?? null;
  if (!spec) {
    const odia = code === "or-IN"
      ? "The enterprise ribbon uses or-IN for Odia. The language registry lists Odia as od-IN. "
      : "";
    return {
      requestedCode: code,
      registryCode: null,
      spokenCode: "en-IN",
      nativeVoice: false,
      caption,
      note: `${odia}${code || "The missing code"} is not in the 23-language registry. Playback would use en-IN. The caption is still shown. Studio translate was not called.`,
    };
  }
  if (spec.ttsNative) {
    return {
      requestedCode: code,
      registryCode: spec.code,
      spokenCode: spec.code,
      nativeVoice: true,
      caption,
      note: `${spec.name} is a native Bulbul voice in the registry. This dock does not call Bulbul. Play uses browser speech with ${spec.code} when the browser has it. The caption is shown either way.`,
    };
  }
  return {
    requestedCode: code,
    registryCode: spec.code,
    spokenCode: spec.ttsFallbackCode,
    nativeVoice: false,
    caption,
    note: `${spec.name} has no native Bulbul voice. The registry fallback is ${spec.ttsFallbackCode}. This dock does not call Studio translate or Bulbul. The English caption is shown, and Play would ask the browser for ${spec.ttsFallbackCode}.`,
  };
}

export function transcribeFactoryClip(input: { byteLength: number }): { ok: false; provider: "unavailable"; message: string } {
  if (input.byteLength <= 0) {
    return { ok: false, provider: "unavailable", message: "The clip was empty. Type the question or try the microphone again." };
  }
  if (input.byteLength > FACTORY_CLIP_MAX_BYTES) {
    return {
      ok: false,
      provider: "unavailable",
      message: "The clip is over 10 MB. It was not uploaded. Type the question.",
    };
  }
  return {
    ok: false,
    provider: "unavailable",
    message: "Factory speech-to-text is not connected. The clip was discarded and was not uploaded. Type the question. This dock matches a fixed list of commands, not a general conversation.",
  };
}

export function voiceWorldFromFactory(input: {
  orgId: string;
  fetchMode: TwinFetchMode;
  machines: readonly FactoryEvidenceMachine[];
  incidents: "loading" | "unavailable" | readonly FloorIncidentRow[];
  edges: readonly FloorEdgeInput[];
  graphSource: "LIVE" | "OFFLINE";
}): VoiceWorld {
  const feed = input.incidents === "loading" || input.incidents === "unavailable" ? input.incidents : "ready";
  const rows = Array.isArray(input.incidents) ? input.incidents : [];
  const seen = new Set<string>();
  const assets: VoiceAsset[] = [];
  for (const machine of input.machines) {
    const id = machine.id?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    assets.push({
      id,
      code: machine.code ?? "",
      name: machine.name ?? "",
      line: machine.line?.trim() ? machine.line : null,
      signals: machine.signals.flatMap((signal) => {
        const name = signal.name?.trim();
        if (!name) return [];
        const value = typeof signal.value === "number" && Number.isFinite(signal.value) ? signal.value : null;
        return [{
          name,
          value,
          unit: signal.unit?.trim() ? signal.unit.trim() : null,
          observedAt: null,
          approvedLimit: null,
          history: [],
          freshWithinMs: null,
        }];
      }),
      incidents: rows.filter((row) => row.assetId === id).map((row) => ({
        id: row.id,
        status: row.status,
        text: row.text ?? null,
      })),
      warning: false,
    });
  }
  return {
    orgId: input.orgId,
    fetchMode: input.fetchMode,
    incidentFeed: feed,
    graphSource: input.graphSource,
    assets,
    edges: input.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      relation: edge.relation,
    })),
  };
}

export function normalizeUtterance(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[?.!,;:'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+(please|da)$/u, "")
    .trim();
}

export function parseCommand(text: string): Parsed {
  const normalized = normalizeUtterance(text);
  if (!normalized) return { kind: "unsupported" };
  const refusal = matchRefusal(text, normalized);
  if (refusal) return refusal;
  if (ATTENTION.some((phrase) => normalized === phrase)) return { kind: "attention" };
  const limit = takeQuery(normalized, LIMIT_EXACT, LIMIT_PREFIX);
  if (limit !== undefined) return { kind: "limit", query: limit };
  const signal = takeQuery(normalized, SIGNAL_EXACT, SIGNAL_PREFIX);
  if (signal !== undefined) return { kind: "show-signal", query: signal };
  const change = takeQuery(normalized, CHANGE_EXACT, CHANGE_PREFIX);
  if (change !== undefined) return { kind: "change", query: change };
  const dependencies = takeQuery(normalized, DEPEND_EXACT, DEPEND_PREFIX);
  if (dependencies !== undefined) return { kind: "dependencies", query: dependencies };
  const history = takeQuery(normalized, HISTORY_EXACT, HISTORY_PREFIX);
  if (history !== undefined) return { kind: "history", query: history };
  if (BACK.some((phrase) => normalized === phrase)) return { kind: "back" };
  if (DRAFT.some((phrase) => normalized === phrase)) return { kind: "draft" };
  const focus = takePrefix(normalized, FOCUS_PREFIX);
  if (focus !== undefined) return { kind: "focus", query: focus };
  return { kind: "unsupported" };
}

export function createVoiceSession(scope: VoiceScope): VoiceSession {
  return {
    scope,
    memory: { selectedId: null, lastIntent: null, clarify: null },
    turn: {
      id: 1,
      phase: "idle",
      draft: "",
      error: null,
      answer: null,
      playbackToken: 0,
      playing: false,
      playbackProvider: null,
    },
  };
}

export function changeScope(session: VoiceSession, scope: VoiceScope): VoiceSession {
  if (voiceScopeKey(session.scope) === voiceScopeKey(scope)) return session;
  return createVoiceSession(scope);
}

export function noteExternalSelection(session: VoiceSession, selectedId: string | null): VoiceSession {
  const id = selectedId?.trim() ? selectedId.trim() : null;
  if (session.memory.selectedId === id) return session;
  return { ...session, memory: { ...session.memory, selectedId: id, clarify: null } };
}

export function beginRecording(session: VoiceSession):
  | { ok: true; session: VoiceSession; turnId: number }
  | { ok: false; reason: "busy"; session: VoiceSession } {
  if (session.turn.phase === "recording" || session.turn.phase === "transcribing") {
    return { ok: false, reason: "busy", session };
  }
  const id = session.turn.id + 1;
  return {
    ok: true,
    turnId: id,
    session: {
      ...session,
      turn: {
        ...session.turn,
        id,
        phase: "recording",
        error: null,
        playing: false,
        playbackToken: session.turn.playbackToken + 1,
      },
    },
  };
}

export function denyMicrophone(session: VoiceSession, turnId: number, message?: string): VoiceSession {
  if (session.turn.id !== turnId || session.turn.phase !== "recording") return session;
  return {
    ...session,
    turn: {
      ...session.turn,
      id: session.turn.id + 1,
      phase: "idle",
      error: {
        kind: "microphone",
        message: message ?? "Microphone permission was denied. Type the question. Nothing was recorded.",
      },
    },
  };
}

export function cancelCapture(session: VoiceSession, turnId: number): VoiceSession {
  if (session.turn.id !== turnId) return session;
  if (session.turn.phase !== "recording" && session.turn.phase !== "transcribing") return session;
  return {
    ...session,
    turn: { ...session.turn, id: session.turn.id + 1, phase: "idle", error: null },
  };
}

export function beginTranscription(session: VoiceSession, turnId: number): VoiceSession {
  if (session.turn.id !== turnId || session.turn.phase !== "recording") return session;
  return { ...session, turn: { ...session.turn, phase: "transcribing", error: null } };
}

export function completeTranscription(session: VoiceSession, turnId: number, transcript: string): VoiceSession {
  if (session.turn.id !== turnId || session.turn.phase !== "transcribing") return session;
  const text = transcript.trim();
  if (!text) return failTranscription(session, turnId, "The clip was empty. Type the question or try the microphone again.");
  return { ...session, turn: { ...session.turn, phase: "ready", draft: text, error: null } };
}

export function failTranscription(session: VoiceSession, turnId: number, message: string): VoiceSession {
  if (session.turn.id !== turnId) return session;
  if (session.turn.phase !== "recording" && session.turn.phase !== "transcribing") return session;
  return {
    ...session,
    turn: {
      ...session.turn,
      id: session.turn.id + 1,
      phase: "idle",
      error: { kind: "transcription", message },
    },
  };
}

export function interruptPlayback(session: VoiceSession): VoiceSession {
  return {
    ...session,
    turn: {
      ...session.turn,
      playing: false,
      playbackProvider: null,
      playbackToken: session.turn.playbackToken + 1,
    },
  };
}

export function beginPlayback(session: VoiceSession):
  | { ok: true; session: VoiceSession; token: number }
  | { ok: false; reason: "no-answer" } {
  if (!session.turn.answer) return { ok: false, reason: "no-answer" };
  const token = session.turn.playbackToken + 1;
  return {
    ok: true,
    token,
    session: {
      ...session,
      turn: {
        ...session.turn,
        playbackToken: token,
        playing: true,
        playbackProvider: null,
        error: session.turn.error?.kind === "playback" ? null : session.turn.error,
      },
    },
  };
}

export function notePlaybackProvider(
  session: VoiceSession,
  token: number,
  provider: "browser" | "unavailable",
  message: string | null,
): VoiceSession {
  if (session.turn.playbackToken !== token) return session;
  if (provider === "unavailable") {
    return {
      ...session,
      turn: {
        ...session.turn,
        playing: false,
        playbackProvider: "unavailable",
        error: {
          kind: "playback",
          message: message ?? "Speech playback is unavailable in this browser. The caption remains.",
        },
      },
    };
  }
  return { ...session, turn: { ...session.turn, playbackProvider: "browser" } };
}

export function finishPlayback(session: VoiceSession, token: number): VoiceSession {
  if (session.turn.playbackToken !== token || !session.turn.playing) return session;
  return { ...session, turn: { ...session.turn, playing: false } };
}

export function submitQuestion(
  session: VoiceSession,
  text: string,
  world: VoiceWorld,
  nowMs: number,
  languageCode: string,
  stageMounted: boolean,
  preferredSignalByAsset: Readonly<Record<string, string>>,
): VoiceSession {
  if (!text.trim()) return session;
  const base = interruptPlayback({
    ...session,
    turn: { ...session.turn, id: session.turn.id + 1, phase: "ready", draft: text.trim() },
  });
  if (world.orgId !== session.scope.orgId) {
    return {
      ...base,
      memory: { selectedId: null, lastIntent: null, clarify: null },
      turn: {
        ...base.turn,
        phase: "idle",
        answer: null,
        draft: "",
        error: {
          kind: "evidence",
          message: "The organisation changed before this question was answered. Nothing from the previous organisation was kept.",
        },
      },
    };
  }
  const resolved = resolveAnswer(base, text, world, nowMs, languageCode, stageMounted, preferredSignalByAsset);
  return {
    ...base,
    memory: resolved.memory,
    turn: { ...base.turn, phase: "ready", answer: resolved.answer, error: null },
  };
}

function resolveAnswer(
  session: VoiceSession,
  text: string,
  world: VoiceWorld,
  nowMs: number,
  languageCode: string,
  stageMounted: boolean,
  preferredSignalByAsset: Readonly<Record<string, string>>,
): { answer: VoiceAnswer; memory: VoiceMemory } {
  const parsed = parseCommand(text);
  if (parsed.kind === "refuse") {
    return finish(session, refusalAnswer(parsed.message, languageCode), "refuse", null);
  }
  if (parsed.kind === "attention") return answerAttention(session, world, nowMs, languageCode, stageMounted, preferredSignalByAsset);
  if (parsed.kind === "back") return answerBack(session, languageCode);
  if (parsed.kind === "draft") return finish(session, draftAnswer(languageCode), "prepare_draft_link", null);
  if (parsed.kind === "show-signal" || parsed.kind === "limit" || parsed.kind === "change" || parsed.kind === "dependencies" || parsed.kind === "history" || parsed.kind === "focus") {
    return answerAboutAsset(session, parsed, world, nowMs, languageCode, stageMounted, preferredSignalByAsset);
  }
  const choice = matchClarify(session.memory.clarify, text, world);
  if (choice) {
    return answerAboutAsset(
      { ...session, memory: { ...session.memory, clarify: null } },
      { kind: "show-signal", query: choice },
      world,
      nowMs,
      languageCode,
      stageMounted,
      preferredSignalByAsset,
    );
  }
  if (session.memory.clarify) {
    return finish(session, clarifyAnswer(session.memory.clarify, languageCode), session.memory.lastIntent, session.memory.clarify);
  }
  return finish(session, unsupportedAnswer(languageCode), "unsupported", null);
}

function answerAttention(
  session: VoiceSession,
  world: VoiceWorld,
  nowMs: number,
  languageCode: string,
  stageMounted: boolean,
  preferredSignalByAsset: Readonly<Record<string, string>>,
): { answer: VoiceAnswer; memory: VoiceMemory } {
  if (world.incidentFeed === "loading") {
    return finish(session, evidenceAnswer(
      "Incidents are still loading, so I cannot say which machine needs you.",
      "intent",
      noneSource("The incident list is not in yet. Absence is not shown as zero."),
      { kind: "none" },
      languageCode,
    ), "list_attention", null);
  }
  if (world.incidentFeed === "unavailable") {
    return finish(session, evidenceAnswer(
      "The incident list is unavailable, so I cannot say which machine needs you.",
      "evidence",
      noneSource("The incident fetch did not return a list. Nothing was invented in its place."),
      { kind: "none" },
      languageCode,
    ), "list_attention", null);
  }
  const needing = world.assets.filter((asset) => asset.warning === true || asset.incidents.some((item) => isActiveIncident(item.status)));
  needing.sort((a, b) => {
    const rank = Number(!a.incidents.some((item) => isActiveIncident(item.status))) - Number(!b.incidents.some((item) => isActiveIncident(item.status)));
    if (rank !== 0) return rank;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  if (needing.length === 0) {
    const names = loadedNames(world);
    const extra = names ? ` Loaded machines: ${names}.` : "";
    return finish(session, evidenceAnswer(
      `No open incident is on file, and no supplied warning is on file, for the machines loaded in this organisation. A missing signal is not treated as a request for attention.${extra}`,
      "ok",
      noneSource("Open and acknowledged incidents already on this list. No new incident fetch was started."),
      { kind: "none" },
      languageCode,
    ), "list_attention", null);
  }
  if (needing.length === 1) {
    const only = needing[0];
    if (!only) return finish(session, unsupportedAnswer(languageCode), "unsupported", null);
    const incident = only.incidents.some((item) => isActiveIncident(item.status));
    return answerAboutAsset(
      { ...session, memory: { ...session.memory, selectedId: only.id } },
      { kind: "show-signal", query: only.id },
      world,
      nowMs,
      languageCode,
      stageMounted,
      preferredSignalByAsset,
      "list_attention",
      incident
        ? "This is the only machine with an open incident."
        : "This is a supplied warning, not an open incident. It was not chosen because of its size.",
    );
  }
  const options = needing.map(optionOf);
  const first = options[0];
  const clarify: ClarifyPending = {
    prompt: "Choose the machine to open.",
    options,
  };
  const text = `${first?.label ?? "A machine"} is listed first. ${options.length - 1} other loaded machines also need attention. Choose one. Size is not the order. A missing signal is not treated as attention.`;
  return finish(session, evidenceAnswer(
    text,
    "intent",
    noneSource("These are open or acknowledged incidents already loaded. Nothing was written."),
    { kind: "none" },
    languageCode,
    options,
  ), "list_attention", clarify);
}

function answerBack(session: VoiceSession, languageCode: string): { answer: VoiceAnswer; memory: VoiceMemory } {
  const answer: VoiceAnswer = {
    ...evidenceAnswer(
      "Back on the line. Nothing is selected.",
      "ok",
      noneSource("The selection was cleared in this view. No process was written."),
      { kind: "clear-selection" },
      languageCode,
    ),
    intent: "return_to_line",
  };
  return {
    answer,
    memory: { selectedId: null, lastIntent: "return_to_line", clarify: null },
  };
}

function answerAboutAsset(
  session: VoiceSession,
  parsed: Extract<Parsed, { query: string | null }>,
  world: VoiceWorld,
  nowMs: number,
  languageCode: string,
  stageMounted: boolean,
  preferredSignalByAsset: Readonly<Record<string, string>>,
  intentOverride?: VoiceIntentName,
  prefix?: string,
): { answer: VoiceAnswer; memory: VoiceMemory } {
  const intent = intentOverride ?? intentFor(parsed.kind);
  const target = resolveTarget(parsed.query, session, world);
  if (target.kind === "clarify") {
    const clarify: ClarifyPending = { prompt: target.text, options: target.options };
    return finish(session, evidenceAnswer(target.text, "intent", noneSource(target.detail), { kind: "none" }, languageCode, target.options), intent, clarify);
  }
  if (target.kind !== "asset") {
    return finish(session, evidenceAnswer(target.text, "intent", target.source, { kind: "none" }, languageCode), intent, null);
  }
  const asset = target.asset;
  const preferred = preferredSignalByAsset[asset.id] ?? null;
  const signal = pickSignal(asset, preferred);
  const panel = panelFor(asset, world, signal, nowMs);
  let text = sentenceFor(parsed.kind, asset, signal, panel, world);
  if (prefix) text = `${prefix} ${text}`;
  if (!preferred && asset.signals.length > 1 && parsed.kind !== "dependencies") {
    text = `${text} This uses the first listed signal, not a selected diagnosis.`;
  }
  const presentation: FloorPresentation | null = "floor";
  const effect: VoiceEffect = {
    kind: "focus",
    assetId: asset.id,
    signalId: signal ? `${asset.id}\u001f${signal.name}` : null,
    presentation,
  };
  text = withStage(text, stageMounted, effect);
  const source = sourceFromPanel(panel);
  const channel: AnswerChannel = world.fetchMode === "OFFLINE" || world.incidentFeed === "unavailable" ? "evidence" : "ok";
  return finish(session, evidenceAnswer(text, channel, source, effect, languageCode), intent, null, asset.id);
}

function sentenceFor(
  kind: Parsed["kind"],
  asset: VoiceAsset,
  signal: VoiceSignal | null,
  panel: EvidencePanel,
  world: VoiceWorld,
): string {
  if (kind === "dependencies") return dependencySentence(asset, world);
  if (kind === "change") return changeSentence(asset, signal, panel);
  if (kind === "history") return rangeSentence(asset, signal, panel);
  if (kind === "limit") return limitSentence(asset, signal, panel);
  return signalSentence(asset, signal, panel);
}

function limitSentence(asset: VoiceAsset, signal: VoiceSignal | null, panel: EvidencePanel): string {
  const label = assetLabel(asset);
  const points = timedPoints(signal);
  let trend = " A trend is not substantiated.";
  if (points.length >= 2) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first && last && last.value > first.value) trend = " The recorded points rise.";
    else if (first && last && last.value < first.value) trend = " The recorded points fall.";
    else trend = " The recorded points hold.";
  }
  if (!signal || signal.value === null || !Number.isFinite(signal.value)) {
    return `A limit crossing is not established for ${label}. No measurement is on this record.${trend} This does not name a part.`;
  }
  const limit = signal.approvedLimit;
  const comparable = Boolean(limit && signal.unit && limit.unit === signal.unit);
  if (!comparable || !limit) {
    return `A limit crossing is not established for ${label}. No approved limit in the same unit is on this record.${trend} This does not name a part.`;
  }
  const above = signal.value > limit.value;
  const equal = signal.value === limit.value;
  const crossed = above
    ? "The approved limit has been crossed."
    : equal
      ? "The recorded value is equal to the approved limit. That is not shown as a crossing."
      : "The approved limit has not been crossed.";
  const relation = above ? "above" : equal ? "equal to" : "below";
  const current = panel.claimsCurrent ? "" : " This is not a current claim.";
  return `${crossed} ${label} is ${relation} its ${limit.value} ${limit.unit} limit at ${signal.value} ${signal.unit}.${trend}${current} This does not name a part.`;
}

function signalSentence(asset: VoiceAsset, signal: VoiceSignal | null, panel: EvidencePanel): string {
  const label = assetLabel(asset);
  if (!signal || signal.value === null || !Number.isFinite(signal.value)) {
    return `${label} has no measurement on this record. Nothing was inferred in its place.`;
  }
  const valueText = signal.unit ? `${signal.value} ${signal.unit}` : `${signal.value}`;
  const stamp = signal.observedAt?.trim() || null;
  const open = asset.incidents.some((item) => isActiveIncident(item.status));
  const incidentNote = open ? " An open incident is on file. This does not name a failing part." : "";
  if (!panel.claimsCurrent) {
    const limitNote = signal.approvedLimit ? "" : " No approved limit is on this record.";
    if (!stamp) {
      return `${label} has ${valueText} on record. No sample time is on this record, so this is not a current claim.${limitNote}${incidentNote}`;
    }
    return `Last known ${label} is ${valueText} at ${stamp}. This is not stated as the current reading.${limitNote}${incidentNote}`;
  }
  if (!stamp) {
    return `${label} has ${valueText} on record. No sample time is on this record, so this is not a current claim.${incidentNote}`;
  }
  const limit = signal.approvedLimit;
  if (limit && signal.unit && limit.unit === signal.unit) {
    const relation = signal.value < limit.value ? "below" : signal.value > limit.value ? "above" : "equal to";
    const word = relation === "equal to" ? "equal to its" : `${relation} its`;
    const part = relation === "above" ? " This does not name a failing part." : "";
    return `${label} is at ${valueText}, ${word} ${limit.value} ${limit.unit} limit. Sample time ${stamp}.${part}${incidentNote}`;
  }
  return `${label} is at ${valueText}. Sample time ${stamp}. No approved limit is on this record, so the value is not graded.${incidentNote}`;
}

function changeSentence(asset: VoiceAsset, signal: VoiceSignal | null, panel: EvidencePanel): string {
  const label = assetLabel(asset);
  const points = timedPoints(signal);
  if (points.length < 2) {
    return `A change is not substantiated for ${label}. ${panel.trend}`;
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return `A change is not substantiated for ${label}.`;
  const direction = last.value > first.value ? "rise" : last.value < first.value ? "fall" : "hold";
  const unit = signal?.unit ? ` ${signal.unit}` : "";
  const current = panel.claimsCurrent ? "" : " This is not a current claim.";
  return `Recorded points ${direction} from ${first.value}${unit} at ${first.at} to ${last.value}${unit} at ${last.at}.${current} This does not name a part.`;
}

function rangeSentence(asset: VoiceAsset, signal: VoiceSignal | null, panel: EvidencePanel): string {
  const label = assetLabel(asset);
  const points = timedPoints(signal);
  if (points.length < 2) {
    return `A historical range is not on this record for ${label}. A single number is not a range. ${panel.trend}`;
  }
  let min = points[0];
  let max = points[0];
  for (const point of points) {
    if (!min || point.value < min.value) min = point;
    if (!max || point.value > max.value) max = point;
  }
  if (!min || !max) return `A historical range is not on this record for ${label}.`;
  const unit = signal?.unit ? ` ${signal.unit}` : "";
  const name = signal?.name ?? "signal";
  return `Recorded ${name} on ${label} ranges from ${min.value}${unit} at ${min.at} to ${max.value}${unit} at ${max.at}. Points without a time are not included.`;
}

function dependencySentence(asset: VoiceAsset, world: VoiceWorld): string {
  const label = assetLabel(asset);
  if (world.graphSource !== "LIVE") {
    return `The factory graph is unavailable, so machines that depend on ${label} are not listed. This is not an empty set of dependents.`;
  }
  const byId = new Map(world.assets.map((item) => [item.id, item]));
  const found: { name: string; relation: string }[] = [];
  const seen = new Set<string>();
  for (const edge of world.edges) {
    if (!(PRODUCTION_RELATIONS as readonly string[]).includes(edge.relation)) continue;
    let other: string | null = null;
    if (DOWNSTREAM_FROM_SOURCE.has(edge.relation) && edge.source === asset.id) other = edge.target;
    if (edge.relation === "depends_on" && edge.target === asset.id) other = edge.source;
    if (!other || other === asset.id || seen.has(other)) continue;
    const match = byId.get(other);
    if (!match) continue;
    seen.add(other);
    found.push({ name: assetLabel(match), relation: edge.relation });
  }
  found.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  if (found.length === 0) {
    return `No loaded production link says another accessible machine depends on ${label}.`;
  }
  const list = found.map((item) => `${item.name} (${item.relation})`).join(", ");
  const verb = found.length === 1 ? "depends" : "depend";
  return `${list} ${verb} on ${label} in the factory graph already loaded. This is not a scored impact, and it does not show severity or hours.`;
}

function timedPoints(signal: VoiceSignal | null): { at: string; value: number }[] {
  if (!signal) return [];
  return signal.history.flatMap((point) => {
    if (!Number.isFinite(point.value)) return [];
    const instant = parseInstant(point.at, "source-observed");
    if (instant.epochMs === null) return [];
    const at = typeof point.at === "string" && point.at.trim() ? point.at.trim() : new Date(instant.epochMs).toISOString();
    return [{ at, value: point.value }];
  }).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

function resolveTarget(
  query: string | null,
  session: VoiceSession,
  world: VoiceWorld,
):
  | { kind: "asset"; asset: VoiceAsset }
  | { kind: "clarify"; text: string; detail: string; options: VoiceAlternative[] }
  | { kind: "missing"; text: string; source: VoiceSourceLink } {
  if (world.assets.length === 0) {
    const empty = emptyPlantCopy(world.orgId);
    return {
      kind: "missing",
      text: `${empty.title}. ${empty.detail} This question did not connect a source or create a workspace.`,
      source: { label: empty.action, href: empty.href, detail: empty.detail },
    };
  }
  if (query === null) {
    const selected = session.memory.selectedId ? world.assets.find((asset) => asset.id === session.memory.selectedId) : undefined;
    if (!selected) {
      return {
        kind: "missing",
        text: "Nothing is selected in this organisation, so “it” has no machine. Name a machine, or ask which machine needs you.",
        source: noneSource("Pronoun context is only the current selection in this organisation."),
      };
    }
    return { kind: "asset", asset: selected };
  }
  const matches = matchAssets(query, world.assets);
  if (matches.length === 1 && matches[0]) return { kind: "asset", asset: matches[0] };
  if (matches.length > 1) {
    const options = matches.map(optionOf);
    return {
      kind: "clarify",
      text: `More than one loaded machine matches “${query}”. Choose one: ${options.map((item) => item.label).join(", ")}.`,
      detail: "The name was ambiguous. No machine was selected.",
      options,
    };
  }
  return {
    kind: "missing",
    text: `No accessible machine matches “${query}”. Loaded machines: ${loadedNames(world)}. Say one of those names.`,
    source: noneSource("The match used only machines loaded for this organisation."),
  };
}

function matchAssets(query: string, assets: readonly VoiceAsset[]): VoiceAsset[] {
  const wanted = normalizeUtterance(query);
  if (!wanted) return [];
  const exact = assets.filter((asset) => [asset.id, asset.code, asset.name, optionOf(asset).label].some((value) => normalizeUtterance(value) === wanted));
  if (exact.length > 0) return exact;
  if (wanted.length < 2) return [];
  return assets.filter((asset) => wordsOf(asset.name).includes(wanted) || wordsOf(asset.code).includes(wanted) || wordsOf(asset.id).includes(wanted));
}

function matchClarify(clarify: ClarifyPending | null, text: string, world: VoiceWorld): string | null {
  if (!clarify) return null;
  const normalized = normalizeUtterance(text);
  if (!normalized) return null;
  if (/^(1|the first|first)$/.test(normalized) && clarify.options[0]) return clarify.options[0].id;
  if (/^(2|the second|second)$/.test(normalized) && clarify.options[1]) return clarify.options[1].id;
  for (const option of clarify.options) {
    if (normalizeUtterance(option.label) === normalized || normalizeUtterance(option.id) === normalized) return option.id;
    const asset = world.assets.find((item) => item.id === option.id);
    if (!asset) continue;
    if (normalizeUtterance(asset.code) === normalized || normalizeUtterance(asset.name) === normalized) return asset.id;
  }
  return null;
}

function panelFor(asset: VoiceAsset, world: VoiceWorld, signal: VoiceSignal | null, nowMs: number): EvidencePanel {
  const samples: EvidenceSampleInput[] = signal ? [sampleOf(asset, signal)] : [];
  const detail: NavigationResult = {
    kind: "workspace-only",
    href: "/machine-twin",
    label: asset.name || asset.code || asset.id,
    carriesResourceId: false,
    reason: "The machine twin page does not read an asset id from the URL.",
  };
  return composeEvidence({
    assetId: asset.id,
    code: asset.code,
    name: asset.name,
    line: asset.line,
    operating: { kind: "unknown" },
    connection: world.fetchMode === "OFFLINE" ? "offline" : "unknown",
    fetchMode: world.fetchMode,
    assetLastSeen: null,
    samples,
    selectedSignalId: signal ? `${asset.id}\u001f${signal.name}` : null,
    incidents: asset.incidents,
    detail,
    pins: [],
    nowMs,
    incidentFeed: world.incidentFeed,
  });
}

function sampleOf(asset: VoiceAsset, signal: VoiceSignal): EvidenceSampleInput {
  const unit = signal.unit?.trim() ? signal.unit.trim() : null;
  const limit = signal.approvedLimit;
  const value = signal.value !== null && Number.isFinite(signal.value) ? signal.value : null;
  return {
    signalId: `${asset.id}\u001f${signal.name}`,
    metricName: signal.name,
    value,
    unit,
    observedAt: parseInstant(signal.observedAt, "source-observed"),
    quality: "unspecified",
    comparable: value !== null && !!limit && !!unit && limit.unit === unit,
    approvedLimit: limit,
    history: signal.history.map((point) => ({ at: parseInstant(point.at, "source-observed"), value: point.value })),
    freshWithinMs: signal.freshWithinMs,
  };
}

function sourceFromPanel(panel: EvidencePanel): VoiceSourceLink {
  const action = panel.actions[0];
  return {
    label: action?.label ?? "Factory evidence",
    href: action?.href ?? null,
    detail: action?.detail ?? "This answer uses the factory list already loaded for this organisation.",
  };
}

function draftAnswer(languageCode: string): VoiceAnswer {
  return evidenceAnswer(
    "A draft is not saved from here. Open the existing voice rule field when you want to write a rule. This dock does not send the question.",
    "intent",
    {
      label: "Voice rule field",
      href: DRAFT_LINK_HREF,
      detail: "This opens the existing enterprise voice field. Submitting a rule there is a separate action.",
    },
    { kind: "none" },
    languageCode,
  );
}

function refusalAnswer(message: string, languageCode: string): VoiceAnswer {
  return evidenceAnswer(
    message,
    "intent",
    noneSource("This dock did not call a process, rule, handover, simulator, gateway, or workflow route."),
    { kind: "none" },
    languageCode,
  );
}

function unsupportedAnswer(languageCode: string): VoiceAnswer {
  return evidenceAnswer(
    "This dock matches a fixed list of factory commands. It is not a general conversation. Try “Which machine needs me?” or open Supported commands.",
    "intent",
    noneSource("No command was run."),
    { kind: "none" },
    languageCode,
  );
}

function clarifyAnswer(clarify: ClarifyPending, languageCode: string): VoiceAnswer {
  return evidenceAnswer(
    `${clarify.prompt} Choose one of: ${clarify.options.map((item) => item.label).join(", ")}.`,
    "intent",
    noneSource("The previous choice is still open. No machine was selected."),
    { kind: "none" },
    languageCode,
    clarify.options,
  );
}

function evidenceAnswer(
  text: string,
  channel: AnswerChannel,
  source: VoiceSourceLink,
  effect: VoiceEffect,
  languageCode: string,
  alternatives: readonly VoiceAlternative[] = [],
): VoiceAnswer {
  return {
    intent: "show_signal",
    channel,
    text,
    caption: text,
    alternatives,
    source,
    effect,
    speech: speechPlan(languageCode, text),
    writes: [],
  };
}

function finish(
  session: VoiceSession,
  answer: VoiceAnswer,
  intent: string | null,
  clarify: ClarifyPending | null,
  selectedId?: string | null,
): { answer: VoiceAnswer; memory: VoiceMemory } {
  const effect = answer.effect;
  const nextSelected = effect.kind === "clear-selection"
    ? null
    : effect.kind === "focus"
      ? effect.assetId
      : selectedId === undefined
        ? session.memory.selectedId
        : selectedId;
  return {
    answer: { ...answer, intent: intentName(intent, answer) },
    memory: {
      selectedId: nextSelected,
      lastIntent: intent,
      clarify,
    },
  };
}

function intentName(intent: string | null, answer: VoiceAnswer): VoiceAnswer["intent"] {
  if (answer.alternatives.length > 0 && answer.effect.kind === "none" && intent !== "refuse" && intent !== "unsupported") return "clarify";
  if (intent === "refuse" || intent === "unsupported" || intent === "clarify") return intent;
  if (isIntentName(intent)) return intent;
  return answer.intent;
}

function isIntentName(value: string | null): value is VoiceIntentName {
  return VOICE_INTENTS.some((intent) => intent === value);
}

function intentFor(kind: Parsed["kind"]): VoiceIntentName {
  if (kind === "show-signal") return "show_signal";
  if (kind === "limit") return "check_limit";
  if (kind === "change") return "explain_change";
  if (kind === "dependencies") return "trace_dependencies";
  if (kind === "history") return "show_historical_range";
  if (kind === "focus") return "focus_asset";
  if (kind === "back") return "return_to_line";
  if (kind === "draft") return "prepare_draft_link";
  return "list_attention";
}

function withStage(text: string, stageMounted: boolean, effect: VoiceEffect): string {
  if (stageMounted || effect.kind !== "focus") return text;
  return `${text} The floor camera is not mounted while Advanced is open. The selection is still updated.`;
}

function noneSource(detail: string): VoiceSourceLink {
  return { label: "No further record", href: null, detail };
}

function optionOf(asset: VoiceAsset): VoiceAlternative {
  const name = asset.name.trim() || asset.code.trim() || asset.id;
  const code = asset.code.trim();
  const label = code && code !== name ? `${code} · ${name}` : name;
  return { id: asset.id, label };
}

function assetLabel(asset: VoiceAsset): string {
  return asset.code.trim() || asset.name.trim() || asset.id;
}

function loadedNames(world: VoiceWorld): string {
  return world.assets.map((asset) => optionOf(asset).label).join(", ");
}

function wordsOf(value: string): string[] {
  return normalizeUtterance(value).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 0);
}

function isActiveIncident(status: string): boolean {
  return (ACTIVE_INCIDENT_STATUSES as readonly string[]).includes(status);
}

function pickSignal(asset: VoiceAsset, preferred: string | null): VoiceSignal | null {
  if (asset.signals.length === 0) return null;
  if (preferred) {
    const found = asset.signals.find((signal) => signal.name === preferred || `${asset.id}\u001f${signal.name}` === preferred);
    if (found) return found;
  }
  return asset.signals[0] ?? null;
}

function matchRefusal(raw: string, normalized: string): { kind: "refuse"; message: string } | null {
  const rules: { test: boolean; message: string }[] = [
    {
      test: /^\s*\//.test(raw.trim()) || /\bhttps?:\/\//i.test(raw) || /\bjavascript:/i.test(raw),
      message: "A raw route or link is not run from this dock. Nothing was opened and nothing was written.",
    },
    {
      test: /\b(sudo|chmod|curl|wget|bash|powershell)\b/.test(normalized) || /\brm\s+-/.test(normalized),
      message: "A shell command is not available here. Nothing was written.",
    },
    {
      test: /\backnowledg/.test(normalized),
      message: "Acknowledging a ticket is not available from this dock. Use the incident record’s own action. Nothing was written.",
    },
    {
      test: /\b(close|resolve)\b/.test(normalized) && /\b(ticket|incident)\b/.test(normalized),
      message: "Closing a ticket is not available from this dock. Nothing was written.",
    },
    {
      test: /\bhandover\b/.test(normalized) || /\bpublish\b/.test(normalized),
      message: "Publishing a handover is not available from this dock. Nothing was written.",
    },
    {
      test: /\bsimulator\b/.test(normalized),
      message: "Starting or stopping a simulator is not available from this dock. Nothing was written.",
    },
    {
      test: /\bgateway\b/.test(normalized) || (/\b(connect|disconnect)\b/.test(normalized) && /\b(source|plc)\b/.test(normalized)),
      message: "Connecting a gateway or a source is not available from this dock. Nothing was written.",
    },
    {
      test: /\bapprove\b/.test(normalized) || /\bpause\b/.test(normalized) || /\bactivate\b/.test(normalized) || /\b(delete|remove)\b/.test(normalized),
      message: "Approval, pause, activation, and delete are not available from this dock. Nothing was written.",
    },
    {
      test: (/\b(save|create)\b/.test(normalized) && /\b(workflow|rule|account|ticket)\b/.test(normalized)),
      message: "Saving a workflow, rule, account, or ticket is not available from this dock. Nothing was written.",
    },
    {
      test: /\b(tool call|run tool|function call)\b/.test(normalized) || (/\bwrite\b/.test(normalized) && /\bplc\b/.test(normalized)),
      message: "An arbitrary tool call is not available from this dock. Nothing was written.",
    },
  ];
  const hit = rules.find((rule) => rule.test);
  return hit ? { kind: "refuse", message: hit.message } : null;
}

function takeQuery(text: string, exact: readonly string[], prefixes: readonly string[]): string | null | undefined {
  if (exact.some((phrase) => text === phrase)) return null;
  const prefix = [...prefixes].sort((a, b) => b.length - a.length).find((phrase) => text.startsWith(`${phrase} `));
  if (!prefix) return undefined;
  return cleanQuery(text.slice(prefix.length).trim());
}

function takePrefix(text: string, prefixes: readonly string[]): string | null | undefined {
  const prefix = [...prefixes].sort((a, b) => b.length - a.length).find((phrase) => text === phrase || text.startsWith(`${phrase} `));
  if (!prefix) return undefined;
  if (text === prefix) return null;
  return cleanQuery(text.slice(prefix.length).trim());
}

function cleanQuery(value: string): string | null {
  const text = value.replace(/^(the|a|an)\s+/u, "").trim();
  if (!text || PRONOUNS.has(text)) return null;
  return text;
}
