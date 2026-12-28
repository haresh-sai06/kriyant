/**
 * Phase 07 internal usability rehearsal.
 * Pure: no fetch, no microphone, no speech synthesis, no workspace write.
 * A blank note row is not a participant result. This module does not invent one.
 */

import { AMBER_MEANING, demoNote, priorityLead, type AttentionAsset } from "./floor.ts";
import { PILOT_MODEL_ID, familyRecipe, runningAppearance, tierSummary, resolveVisual } from "./hero.ts";
import { resolvePreviewNavigation, type KeyValueStore } from "./preview.ts";
import {
  beginPlayback,
  changeScope,
  createVoiceSession,
  noteExternalSelection,
  notePlaybackProvider,
  submitQuestion,
  type VoiceAsset,
  type VoiceScope,
  type VoiceSignal,
  type VoiceWorld,
} from "./voice.ts";

export const REHEARSAL_KIND = "internal" as const;

export const PARTICIPANT_PRESENT = false;

export const OPENING = "You just took over this line. What needs your attention?";

export const WAIT_SECONDS = 5;

export const DO_NOT_MENTION = "Do not mention the press.";

export const TASKS = [
  "What needs your attention?",
  "How would you check that?",
  "Has a limit been crossed?",
  "How would you ask a follow-up?",
  "How do you get back?",
] as const;

export const NOTE_COLUMNS = [
  "task",
  "actual first action",
  "elapsed seconds",
  "assistance",
  "mistaken belief",
  "quote",
  "proposed fix",
] as const;

export const CRITERIA = {
  identifyWithinSeconds: 10,
  evidenceActions: 2,
  singleParticipantIsNotGeneral: true,
} as const;

export const RECOMMENDATION = {
  choice: "simplify" as const,
  statement:
    "Simplify the first glance. Keep the floor as the preview picture, and do not make an answer card the default.",
};

const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const STAMP = "2026-06-15T12:00:00.000Z";
const EARLIER = "2026-06-15T11:00:00.000Z";

const SCOPE: VoiceScope = { orgId: "org-rehearsal", userId: "rehearsal-user", membershipId: "operator" };

export interface NoteRow {
  task: string;
  "actual first action": string;
  "elapsed seconds": string;
  assistance: string;
  "mistaken belief": string;
  quote: string;
  "proposed fix": string;
}

export interface ColdStep {
  id: string;
  action: string;
  verified: "internal" | "not-run";
  note: string;
}

export interface ControlRecord {
  id: string;
  label: string;
  writes: false;
  operatesEquipment: false;
}

export interface RehearsalReport {
  kind: typeof REHEARSAL_KIND;
  participantPresent: false;
  simulationLabel: "Simulation";
  sharedWorkspaceMutated: false;
  opening: string;
  waitSeconds: number;
  doNotMention: string;
  amberMeaning: string;
  coldEntry: readonly ColdStep[];
  controls: readonly ControlRecord[];
  ambiguousControls: readonly string[];
  scene: {
    attentionId: string;
    attentionName: string;
    largerHealthyId: string;
    priorityIgnoresSpan: boolean;
    evidenceActions: number;
    limitText: string;
    riseIsNotBreach: boolean;
    breachText: string;
    breachIsNamed: boolean;
    dependencyText: string;
    dependencyNamesOtherMachine: boolean;
    backClears: boolean;
    hazardCaption: string;
    mutedCaptionKept: boolean;
    disconnectedNamesAttention: boolean;
    disconnectedDoesNotSayRunning: boolean;
    writes: readonly string[];
  };
  criteria: {
    identifyWithinSeconds: number;
    identifySecondsObserved: null;
    evidenceActions: number;
    evidenceActionsOnPath: number;
    singleParticipantIsNotGeneral: true;
  };
  recommendation: typeof RECOMMENDATION;
  notRun: readonly string[];
}

export function blankNotes(): NoteRow[] {
  return TASKS.map((task) => ({
    task,
    "actual first action": "",
    "elapsed seconds": "",
    assistance: "",
    "mistaken belief": "",
    quote: "",
    "proposed fix": "",
  }));
}

export function ambiguousControlLabels(labels: readonly string[]): string[] {
  return labels.filter((label) => /^(stop|start|run|connect|acknowledge|approve|publish)$/i.test(label.trim()));
}

export const SPATIAL_CONTROLS: readonly ControlRecord[] = [
  { id: "floor", label: "Floor", writes: false, operatesEquipment: false },
  { id: "list", label: "List", writes: false, operatesEquipment: false },
  { id: "dependencies", label: "Dependencies", writes: false, operatesEquipment: false },
  { id: "advanced", label: "Advanced", writes: false, operatesEquipment: false },
  { id: "classic", label: "Classic view", writes: false, operatesEquipment: false },
  { id: "inspect", label: "Inspect selection", writes: false, operatesEquipment: false },
  { id: "fit", label: "Fit", writes: false, operatesEquipment: false },
  { id: "detail", label: "Reduced detail", writes: false, operatesEquipment: false },
  { id: "line", label: "Show the line", writes: false, operatesEquipment: false },
  { id: "retry", label: "Retry factory fetch", writes: false, operatesEquipment: false },
  { id: "connect", label: "Connect a source", writes: false, operatesEquipment: false },
  { id: "workspace", label: "Create a workspace", writes: false, operatesEquipment: false },
  { id: "microphone", label: "Microphone", writes: false, operatesEquipment: false },
  { id: "cancel-recording", label: "Cancel recording", writes: false, operatesEquipment: false },
  { id: "stop-recording", label: "Stop recording", writes: false, operatesEquipment: false },
  { id: "ask", label: "Ask", writes: false, operatesEquipment: false },
  { id: "stop-audio", label: "Stop audio", writes: false, operatesEquipment: false },
  { id: "play", label: "Play answer", writes: false, operatesEquipment: false },
  { id: "show-priority", label: "Show", writes: false, operatesEquipment: false },
  { id: "alternative", label: "Alternative", writes: false, operatesEquipment: false },
];

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    listKeys: () => [...data.keys()],
  };
}

function signal(extra: Partial<VoiceSignal> = {}): VoiceSignal {
  return {
    name: "vibration",
    value: 6.5,
    unit: "mm/s",
    observedAt: STAMP,
    approvedLimit: { value: 7.5, unit: "mm/s" },
    history: [
      { at: EARLIER, value: 4 },
      { at: STAMP, value: 6.5 },
    ],
    freshWithinMs: 60_000,
    ...extra,
  };
}

function asset(extra: Partial<VoiceAsset> & Pick<VoiceAsset, "id" | "code" | "name">): VoiceAsset {
  return {
    line: "Line A",
    signals: [signal()],
    incidents: [],
    warning: false,
    ...extra,
  };
}

function biasWorld(
  fetchMode: VoiceWorld["fetchMode"] = "LIVE",
  feederValue = 6.5,
  history: VoiceSignal["history"] = [
    { at: EARLIER, value: 4 },
    { at: STAMP, value: feederValue },
  ],
): VoiceWorld {
  return {
    orgId: SCOPE.orgId,
    fetchMode,
    incidentFeed: "ready",
    graphSource: fetchMode === "OFFLINE" ? "OFFLINE" : "LIVE",
    assets: [
      asset({ id: "prs-1", code: "PRS-1", name: "Hydraulic press", warning: false }),
      asset({
        id: "fdr-1",
        code: "FDR-1",
        name: "Feeder",
        warning: true,
        signals: [signal({ value: feederValue, history })],
      }),
    ],
    edges: [{ id: "feed-1", source: "fdr-1", target: "prs-1", relation: "feeds" }],
  };
}

function biasAssets(): AttentionAsset[] {
  return [
    { id: "prs-1", name: "Hydraulic press", code: "PRS-1", warning: false, openIncident: false, span: 24 },
    { id: "fdr-1", name: "Feeder", code: "FDR-1", warning: true, openIncident: false, span: 3 },
  ];
}

export function coldEntrySteps(): ColdStep[] {
  const store = memoryStore();
  const entered = resolvePreviewNavigation("?spatial=1", store);
  const classic = resolvePreviewNavigation("", memoryStore());
  return [
    {
      id: "login",
      action: "Sign in with the existing account form.",
      verified: "not-run",
      note: "SessionGate already owns login. This rehearsal did not create an account or sign in.",
    },
    {
      id: "preview",
      action: "Open /factory?spatial=1 on the existing factory page.",
      verified: entered.preference === "preview" && classic.preference === "classic" ? "internal" : "not-run",
      note: "The query is the documented switch. A fresh store stays classic. No fictional setup button was added.",
    },
    {
      id: "simulation",
      action: "Show an explicit Simulation label on an approved fixture, and do not use a shared workspace.",
      verified: demoNote(true) === "Simulation" && demoNote(false) === null ? "internal" : "not-run",
      note: "The live factory page passes demo false because the twin payload has no simulation flag. That page must not be labeled Simulation.",
    },
    {
      id: "line",
      action: "Land on the selected line with nothing selected.",
      verified: "internal",
      note: "Empty selection remains the line. The rehearsal fixture does not preselect the large model.",
    },
    {
      id: "warning",
      action: "Find the warning without being told which machine.",
      verified: "internal",
      note: "The narrow-screen lead and the typed attention question name the supplied warning. A person was not timed.",
    },
    {
      id: "evidence",
      action: "Open evidence.",
      verified: "internal",
      note: "Select the machine, then Inspect selection. That is two actions. The rehearsal did not click them.",
    },
    {
      id: "follow-up",
      action: "Ask a typed follow-up. Speech-to-text stays unavailable.",
      verified: "internal",
      note: "Has a limit been crossed? is a closed command. A microphone was not opened.",
    },
    {
      id: "dependencies",
      action: "Open Dependencies, or ask which machines depend on it.",
      verified: "internal",
      note: "The question uses production links already in the fixture. It does not call blast radius.",
    },
    {
      id: "back",
      action: "Return to the line without extra instructions.",
      verified: "internal",
      note: "Go back clears the selection. Show the line is the pointer control.",
    },
  ];
}

export function internalRehearsal(): RehearsalReport {
  const lead = priorityLead({ feed: "ready", assets: biasAssets() });
  const swapped = priorityLead({
    feed: "ready",
    assets: biasAssets().map((asset) => ({ ...asset, span: asset.id === "prs-1" ? 1 : 40 })),
  });
  const world = biasWorld();
  const session = createVoiceSession(SCOPE);
  const attention = submitQuestion(session, "What needs your attention?", world, NOW, "en-IN", true, {});
  const selected = noteExternalSelection(attention, "fdr-1");
  const limit = submitQuestion(selected, "Has a limit been crossed?", world, NOW, "en-IN", true, {});
  const breach = submitQuestion(
    noteExternalSelection(createVoiceSession(SCOPE), "fdr-1"),
    "Has a limit been crossed?",
    biasWorld("LIVE", 8.1, [
      { at: EARLIER, value: 6.5 },
      { at: STAMP, value: 8.1 },
    ]),
    NOW,
    "en-IN",
    true,
    {},
  );
  const depends = submitQuestion(selected, "Which machines depend on it?", world, NOW, "en-IN", true, {});
  const back = submitQuestion(depends, "Go back", world, NOW, "en-IN", true, {});
  const playback = beginPlayback(limit);
  const muted = playback.ok
    ? notePlaybackProvider(playback.session, playback.token, "unavailable", "Speech playback is unavailable in this browser. The caption remains.")
    : limit;
  const disconnected = submitQuestion(
    createVoiceSession(SCOPE),
    "What needs your attention?",
    biasWorld("OFFLINE"),
    NOW,
    "en-IN",
    true,
    {},
  );
  const scoped = changeScope(attention, { ...SCOPE, orgId: "org-other" });
  const press = familyRecipe(PILOT_MODEL_ID, "full");
  const feederVisual = resolveVisual({ id: "fdr-1", declaredClass: "feeder", classSource: "declared", placed: true }, "full");
  const pressVisual = resolveVisual({ id: "prs-1", declaredClass: "hydraulic press", classSource: "declared", placed: true }, "full");
  const caption = tierSummary([feederVisual, pressVisual]);
  const running = runningAppearance({ placed: true, signal: "present", declared: true });
  const disconnectedEffect = disconnected.turn.answer?.effect;
  const limitText = limit.turn.answer?.text ?? "";
  const breachText = breach.turn.answer?.text ?? "";
  const dependencyText = depends.turn.answer?.text ?? "";
  const disconnectedText = disconnected.turn.answer?.text ?? "";
  const writes = [
    attention.turn.answer?.writes ?? [],
    limit.turn.answer?.writes ?? [],
    breach.turn.answer?.writes ?? [],
    depends.turn.answer?.writes ?? [],
    back.turn.answer?.writes ?? [],
    disconnected.turn.answer?.writes ?? [],
  ].flat();

  return {
    kind: REHEARSAL_KIND,
    participantPresent: false,
    simulationLabel: "Simulation",
    sharedWorkspaceMutated: false,
    opening: OPENING,
    waitSeconds: WAIT_SECONDS,
    doNotMention: DO_NOT_MENTION,
    amberMeaning: AMBER_MEANING,
    coldEntry: coldEntrySteps(),
    controls: SPATIAL_CONTROLS,
    ambiguousControls: ambiguousControlLabels(SPATIAL_CONTROLS.map((item) => item.label)),
    scene: {
      attentionId: lead.primary?.id ?? "",
      attentionName: lead.primary?.name ?? "",
      largerHealthyId: "prs-1",
      priorityIgnoresSpan: lead.primary?.id === "fdr-1" && swapped.primary?.id === "fdr-1",
      evidenceActions: CRITERIA.evidenceActions,
      limitText,
      riseIsNotBreach: /has not been crossed/.test(limitText) && /recorded points rise/.test(limitText),
      breachText,
      breachIsNamed: /has been crossed/.test(breachText) && !/has not been crossed/.test(breachText),
      dependencyText,
      dependencyNamesOtherMachine: /PRS-1/.test(dependencyText) && /feeds/.test(dependencyText) && /FDR-1/.test(dependencyText) && depends.turn.answer?.writes.length === 0,
      backClears: back.turn.answer?.effect.kind === "clear-selection" && back.memory.selectedId === null,
      hazardCaption: caption,
      mutedCaptionKept: muted.turn.answer?.caption === limit.turn.answer?.caption && muted.turn.playing === false,
      disconnectedNamesAttention: disconnectedEffect?.kind === "focus" && disconnectedEffect.assetId === "fdr-1" && /FDR-1/.test(disconnectedText),
      disconnectedDoesNotSayRunning: !/running motor|is running/.test(disconnectedText) && running.running === false,
      writes,
    },
    criteria: {
      identifyWithinSeconds: CRITERIA.identifyWithinSeconds,
      identifySecondsObserved: null,
      evidenceActions: CRITERIA.evidenceActions,
      evidenceActionsOnPath: 2,
      singleParticipantIsNotGeneral: true,
    },
    recommendation: RECOMMENDATION,
    notRun: [
      "No participant was present. Elapsed seconds, quotes, and mistaken beliefs were not recorded.",
      "The signed-in /factory page was not opened. Ribbon height was not measured.",
      "A microphone was not opened. Speech-to-text remains unavailable.",
      "Headless screenshots of the signed-in app were not produced by this report.",
      "The live factory page has no simulation flag, no declared press, and no approved limit.",
      press ? "The reviewed press recipe still draws hazard paint. The stage caption says that paint is not a warning." : "The reviewed press recipe was missing.",
      "A scope change drops the previous answer. The rehearsal org is org-rehearsal; org-other starts empty.",
      scoped.memory.selectedId === null ? "Scope loss cleared the selection memory." : "Scope loss did not clear memory.",
    ],
  };
}
