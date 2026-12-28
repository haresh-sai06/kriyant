import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { FactoryEvidenceMachine } from "./focus.ts";
import {
  beginPlayback,
  beginRecording,
  beginTranscription,
  cancelCapture,
  changeScope,
  completeTranscription,
  createVoiceSession,
  denyMicrophone,
  failTranscription,
  finishPlayback,
  noteExternalSelection,
  notePlaybackProvider,
  parseCommand,
  speechPlan,
  submitQuestion,
  transcribeFactoryClip,
  voiceWorldFromFactory,
  type VoiceAsset,
  type VoiceScope,
  type VoiceSession,
  type VoiceSignal,
  type VoiceWorld,
} from "./voice.ts";

const here = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(here, "../../..");
const NOW = Date.parse("2026-06-15T12:00:00.000Z");
const STAMP = "2026-06-15T12:00:00.000Z";

const scopeA: VoiceScope = { orgId: "org-a", userId: "user-1", membershipId: "operator" };
const scopeB: VoiceScope = { orgId: "org-b", userId: "user-1", membershipId: "operator" };

function signal(extra: Partial<VoiceSignal> = {}): VoiceSignal {
  return {
    name: "vibration",
    value: 6.5,
    unit: "mm/s",
    observedAt: STAMP,
    approvedLimit: { value: 7.5, unit: "mm/s" },
    history: [],
    freshWithinMs: 60_000,
    ...extra,
  };
}

function asset(extra: Partial<VoiceAsset> & Pick<VoiceAsset, "id" | "code" | "name">): VoiceAsset {
  return {
    line: "Line A",
    signals: [signal()],
    incidents: [],
    ...extra,
  };
}

function world(extra: Partial<VoiceWorld> = {}): VoiceWorld {
  return {
    orgId: "org-a",
    fetchMode: "LIVE",
    incidentFeed: "ready",
    graphSource: "LIVE",
    assets: [
      asset({ id: "m12", code: "M-12", name: "Machine 12" }),
      asset({
        id: "cnv",
        code: "CNV-1",
        name: "Conveyor",
        signals: [signal({ value: 1, approvedLimit: null, observedAt: null, freshWithinMs: null })],
      }),
    ],
    edges: [{ id: "feed-1", source: "m12", target: "cnv", relation: "feeds" }],
    ...extra,
  };
}

function ask(session: VoiceSession, text: string, current = world(), mounted = true, preferred: Record<string, string> = {}) {
  return submitQuestion(session, text, current, NOW + 1000, "en-IN", mounted, preferred);
}

test("English, Tamil, and code-switched attention phrases resolve, and other text does not", () => {
  assert.equal(parseCommand("Which machine needs me?").kind, "attention");
  assert.equal(parseCommand("எந்த இயந்திரம் எனக்கு தேவை").kind, "attention");
  assert.equal(parseCommand("எந்த machine needs me").kind, "attention");
  assert.equal(parseCommand("Which machine எனக்கு தேவை").kind, "attention");
  assert.equal(parseCommand("Which machine needs me da").kind, "attention");
  assert.equal(parseCommand("Show me why").kind, "show-signal");
  assert.equal(parseCommand("What changed?").kind, "change");
  assert.equal(parseCommand("Which machines depend on it?").kind, "dependencies");
  assert.equal(parseCommand("Go back").kind, "back");
  assert.equal(parseCommand("Draft a rule").kind, "draft");
  assert.equal(parseCommand("How is the plant feeling today?").kind, "unsupported");
});

test("speech plans follow the registry, including a fallback language, and keep the caption", () => {
  const english = speechPlan("en-IN", "Caption stays.");
  const tamil = speechPlan("ta-IN", "Caption stays.");
  const assamese = speechPlan("as-IN", "Caption stays.");
  const odiaRibbon = speechPlan("or-IN", "Caption stays.");
  assert.equal(english.spokenCode, "en-IN");
  assert.equal(english.nativeVoice, true);
  assert.equal(tamil.spokenCode, "ta-IN");
  assert.equal(tamil.nativeVoice, true);
  assert.equal(assamese.nativeVoice, false);
  assert.equal(assamese.spokenCode, "bn-IN");
  assert.match(assamese.note, /bn-IN/);
  assert.match(odiaRibbon.note, /od-IN/);
  assert.equal(assamese.caption, "Caption stays.");
  assert.equal(tamil.caption, "Caption stays.");
  for (const plan of [english, tamil, assamese, odiaRibbon]) {
    assert.equal(plan.caption.length > 0, true);
    assert.doesNotMatch(plan.note, /sarvam_bulbul_live|sarvam_saaras_live/);
  }
});

test("a current fixture says the value is below the limit, and a rise needs history", () => {
  let session = noteExternalSelection(createVoiceSession(scopeA), "m12");
  const shown = ask(session, "Show me why");
  assert.equal(shown.turn.answer?.intent, "show_signal");
  assert.match(shown.turn.answer?.text ?? "", /M-12 is at 6\.5 mm\/s, below its 7\.5 mm\/s limit/);
  assert.match(shown.turn.answer?.text ?? "", /2026-06-15T12:00:00\.000Z/);
  assert.doesNotMatch(shown.turn.answer?.text ?? "", /\brise\b/);
  assert.equal(shown.turn.answer?.caption, shown.turn.answer?.text);
  assert.equal(shown.turn.answer?.effect.kind, "focus");
  if (shown.turn.answer?.effect.kind === "focus") assert.equal(shown.turn.answer.effect.assetId, "m12");
  assert.equal(shown.turn.answer?.source.href, "/machine-twin");
  assert.equal(shown.turn.answer?.writes.length, 0);
  assert.equal(shown.memory.selectedId, "m12");

  const unchanged = ask(shown, "What changed?");
  assert.match(unchanged.turn.answer?.text ?? "", /not substantiated/);
  assert.doesNotMatch(unchanged.turn.answer?.text ?? "", /\brise\b/);

  const rising = world({
    assets: [
      asset({
        id: "m12",
        code: "M-12",
        name: "Machine 12",
        signals: [signal({
          history: [
            { at: "2026-06-15T11:00:00.000Z", value: 4 },
            { at: STAMP, value: 6.5 },
          ],
        })],
      }),
    ],
  });
  const changed = ask(noteExternalSelection(createVoiceSession(scopeA), "m12"), "What changed?", rising);
  assert.match(changed.turn.answer?.text ?? "", /rise from 4 mm\/s at 2026-06-15T11:00:00\.000Z to 6\.5 mm\/s/);
  assert.match(changed.turn.answer?.text ?? "", /does not name a part/);
  const ranged = ask(noteExternalSelection(createVoiceSession(scopeA), "m12"), "Show the history", rising);
  assert.match(ranged.turn.answer?.text ?? "", /ranges from 4 mm\/s/);
  const noRange = ask(session, "Historical range");
  assert.match(noRange.turn.answer?.text ?? "", /not a range/);
  assert.doesNotMatch(noRange.turn.answer?.text ?? "", /\brise\b/);
});

test("factory records do not gain a sample time or an approved limit", () => {
  const machine: FactoryEvidenceMachine = {
    id: "m12",
    code: "M-12",
    name: "Hydraulic press",
    line: "Line A",
    lastSeen: "Synced",
    healthScore: 1,
    signals: [{ name: "vibration", value: 6.5, unit: "mm/s" }],
  };
  const adapted = voiceWorldFromFactory({
    orgId: "org-a",
    fetchMode: "LIVE",
    machines: [machine],
    incidents: [],
    edges: [],
    graphSource: "LIVE",
  });
  const copied = adapted.assets[0]?.signals[0];
  assert.equal(copied?.observedAt, null);
  assert.equal(copied?.approvedLimit, null);
  assert.deepEqual(copied?.history, []);
  const session = ask(noteExternalSelection(createVoiceSession(scopeA), "m12"), "Show me why", adapted);
  const text = session.turn.answer?.text ?? "";
  assert.match(text, /No sample time is on this record/);
  assert.match(text, /No approved limit is on this record/);
  assert.doesNotMatch(text, /below its 7\.5|is at 6\.5|Synced|bearing/);
});

test("ambiguous press asks for a choice, and a later name focuses one machine", () => {
  const presses = world({
    assets: [
      asset({ id: "prs-1", code: "PRS-1", name: "Hydraulic press" }),
      asset({ id: "prs-2", code: "PRS-2", name: "Press 2" }),
      asset({ id: "fdr", code: "FDR-1", name: "Feeder" }),
    ],
  });
  const first = ask(createVoiceSession(scopeA), "Show press", presses);
  assert.equal(first.turn.answer?.intent, "clarify");
  assert.equal(first.turn.answer?.effect.kind, "none");
  assert.equal(first.memory.selectedId, null);
  assert.equal(first.turn.answer?.alternatives.length, 2);
  const chosen = ask(first, "PRS-1", presses);
  assert.equal(chosen.turn.answer?.effect.kind, "focus");
  if (chosen.turn.answer?.effect.kind === "focus") assert.equal(chosen.turn.answer.effect.assetId, "prs-1");
  assert.equal(chosen.memory.selectedId, "prs-1");
  const missing = ask(createVoiceSession(scopeA), "Show reel", presses);
  assert.match(missing.turn.answer?.text ?? "", /No accessible machine matches/);
  assert.match(missing.turn.answer?.text ?? "", /Feeder/);
  assert.equal(missing.turn.answer?.effect.kind, "none");
});

test("attention uses open incidents only, and several machines stay unfocused until a choice", () => {
  const quiet = ask(createVoiceSession(scopeA), "Which machine needs me?");
  assert.match(quiet.turn.answer?.text ?? "", /No open incident/);
  assert.equal(quiet.turn.answer?.effect.kind, "none");
  assert.doesNotMatch(quiet.turn.answer?.text ?? "", /needs you because|fault|bearing/);

  const one = world({
    assets: [
      asset({ id: "m12", code: "M-12", name: "Machine 12", incidents: [{ id: "inc-1", status: "open", text: "Ticket text" }] }),
      asset({ id: "cnv", code: "CNV-1", name: "Conveyor", incidents: [{ id: "inc-2", status: "resolved", text: "Closed" }] }),
    ],
  });
  const only = ask(createVoiceSession(scopeA), "Which machine needs me?", one);
  assert.equal(only.turn.answer?.intent, "list_attention");
  assert.equal(only.turn.answer?.effect.kind, "focus");
  if (only.turn.answer?.effect.kind === "focus") assert.equal(only.turn.answer.effect.assetId, "m12");
  assert.match(only.turn.answer?.text ?? "", /open incident/);
  assert.doesNotMatch(only.turn.answer?.text ?? "", /bearing/);

  const many = world({
    assets: [
      asset({ id: "b", code: "B-1", name: "Second press", incidents: [{ id: "i2", status: "acknowledged", text: null }] }),
      asset({ id: "a", code: "A-1", name: "First press", incidents: [{ id: "i1", status: "open", text: null }] }),
    ],
  });
  const listed = ask(createVoiceSession(scopeA), "List attention", many);
  assert.equal(listed.turn.answer?.intent, "clarify");
  assert.equal(listed.turn.answer?.effect.kind, "none");
  assert.deepEqual(listed.turn.answer?.alternatives.map((item) => item.id), ["a", "b"]);
  const loading = ask(createVoiceSession(scopeA), "Which machine needs me?", world({ incidentFeed: "loading" }));
  assert.match(loading.turn.answer?.text ?? "", /still loading/);
  assert.doesNotMatch(loading.turn.answer?.text ?? "", /M-12/);
});

test("dependencies come from loaded links, pronouns clear on scope change, and go back clears selection", () => {
  let session = noteExternalSelection(createVoiceSession(scopeA), "m12");
  const linked = ask(session, "Which machines depend on it?");
  assert.match(linked.turn.answer?.text ?? "", /CNV-1 \(feeds\) depends on M-12/);
  assert.match(linked.turn.answer?.text ?? "", /not a scored impact/);
  assert.doesNotMatch(linked.turn.answer?.text ?? "", /severity:|estimated hours|\bhigh\b/);
  const offline = ask(session, "Which machines depend on it?", world({ graphSource: "OFFLINE" }));
  assert.match(offline.turn.answer?.text ?? "", /graph is unavailable/);
  assert.doesNotMatch(offline.turn.answer?.text ?? "", /CNV-1/);

  const unnamed = ask(createVoiceSession(scopeA), "Show me why");
  assert.match(unnamed.turn.answer?.text ?? "", /Nothing is selected/);
  assert.equal(unnamed.turn.answer?.effect.kind, "none");

  const back = ask(linked, "Go back");
  assert.equal(back.turn.answer?.intent, "return_to_line");
  assert.equal(back.turn.answer?.effect.kind, "clear-selection");
  assert.equal(back.memory.selectedId, null);

  const begun = beginRecording(noteExternalSelection(createVoiceSession(scopeA), "m12"));
  assert.equal(begun.ok, true);
  if (!begun.ok) return;
  const transcribing = beginTranscription(begun.session, begun.turnId);
  const moved = changeScope(noteExternalSelection(transcribing, "m12"), scopeB);
  assert.equal(moved.memory.selectedId, null);
  assert.equal(moved.turn.phase, "idle");
  const late = completeTranscription(moved, begun.turnId, "Show me why");
  assert.equal(late.turn.answer, null);
  const sameId = world({ orgId: "org-b" });
  const dropped = ask(late, "Show me why", sameId);
  assert.match(dropped.turn.answer?.text ?? "", /Nothing is selected/);
  assert.notEqual(dropped.turn.answer?.effect.kind, "focus");
});

test("unauthorized operations refuse and write nothing", () => {
  const phrases = [
    "Acknowledge the ticket",
    "Start the simulator",
    "Publish the handover",
    "Approve the rule",
    "Connect the gateway",
    "/api/rules/draft",
    "sudo reboot",
    "Create a rule",
  ];
  let session = noteExternalSelection(createVoiceSession(scopeA), "m12");
  for (const phrase of phrases) {
    session = ask(session, phrase);
    assert.equal(session.turn.answer?.intent, "refuse", phrase);
    assert.equal(session.turn.answer?.effect.kind, "none", phrase);
    assert.deepEqual(session.turn.answer?.writes, []);
    assert.equal(session.turn.answer?.source.href, null, phrase);
    assert.equal(session.memory.selectedId, "m12", phrase);
    assert.match(session.turn.answer?.text ?? "", /nothing was written/i, phrase);
  }
  const draft = ask(createVoiceSession(scopeA), "Prepare a draft");
  assert.equal(draft.turn.answer?.intent, "prepare_draft_link");
  assert.equal(draft.turn.answer?.effect.kind, "none");
  assert.equal(draft.turn.answer?.source.href, "/overview#quick-voice-input");
  assert.match(draft.turn.answer?.text ?? "", /not saved/);
  assert.deepEqual(draft.turn.answer?.writes, []);
});

test("microphone denial, cancel, and a slow transcript cannot replace a newer turn", () => {
  const started = beginRecording(createVoiceSession(scopeA));
  assert.equal(started.ok, true);
  if (!started.ok) return;
  const denied = denyMicrophone(started.session, started.turnId);
  assert.equal(denied.turn.error?.kind, "microphone");
  assert.match(denied.turn.error?.message ?? "", /denied/);
  assert.equal(denied.turn.phase, "idle");
  assert.equal(completeTranscription(denied, started.turnId, "Which machine needs me?").turn.answer, null);

  const again = beginRecording(createVoiceSession(scopeA));
  assert.equal(again.ok, true);
  if (!again.ok) return;
  const busy = beginRecording(again.session);
  assert.equal(busy.ok, false);
  const transcribing = beginTranscription(again.session, again.turnId);
  assert.equal(transcribing.turn.phase, "transcribing");
  const cancelled = cancelCapture(transcribing, again.turnId);
  assert.equal(cancelled.turn.phase, "idle");
  const dropped = completeTranscription(cancelled, again.turnId, "Which machine needs me?");
  assert.equal(dropped.turn.draft, "");
  assert.equal(dropped.turn.answer, null);

  const slow = beginRecording(createVoiceSession(scopeA));
  assert.equal(slow.ok, true);
  if (!slow.ok) return;
  const waiting = beginTranscription(slow.session, slow.turnId);
  const filled = completeTranscription(waiting, slow.turnId, "Which machine needs me?");
  assert.equal(filled.turn.phase, "ready");
  assert.equal(filled.turn.draft, "Which machine needs me?");
  assert.equal(filled.turn.answer, null);
  const replaced = ask(waiting, "Go back");
  const late = completeTranscription(replaced, slow.turnId, "Which machine needs me?");
  assert.equal(late.turn.answer?.intent, "return_to_line");
  assert.equal(late.turn.draft, "Go back");
});

test("a new question interrupts playback, and an old end does not stop the new clip", () => {
  const shown = ask(noteExternalSelection(createVoiceSession(scopeA), "m12"), "Show me why");
  const started = beginPlayback(shown);
  assert.equal(started.ok, true);
  if (!started.ok) return;
  const playing = notePlaybackProvider(started.session, started.token, "browser", null);
  assert.equal(playing.turn.playing, true);
  assert.equal(playing.turn.playbackProvider, "browser");
  const next = ask(playing, "Go back");
  assert.equal(next.turn.playing, false);
  assert.notEqual(next.turn.playbackToken, started.token);
  assert.equal(finishPlayback(next, started.token), next);
  const second = beginPlayback(next);
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(finishPlayback(second.session, started.token).turn.playing, true);
  const silent = notePlaybackProvider(second.session, second.token, "unavailable", null);
  assert.equal(silent.turn.error?.kind, "playback");
  assert.equal(silent.turn.playing, false);
  assert.match(silent.turn.error?.message ?? "", /caption remains/i);
  assert.equal(silent.turn.answer?.caption, next.turn.answer?.caption);
  assert.equal(silent.turn.answer?.caption.length ? silent.turn.answer.caption.length > 0 : false, true);
});

test("the clip helper never accepts bytes and reports the Studio size limit without uploading", () => {
  assert.equal(transcribeFactoryClip({ byteLength: 0 }).provider, "unavailable");
  assert.match(transcribeFactoryClip({ byteLength: 0 }).message, /empty/);
  assert.match(transcribeFactoryClip({ byteLength: 10 * 1024 * 1024 + 1 }).message, /not uploaded/);
  const discarded = transcribeFactoryClip({ byteLength: 128 });
  assert.equal(discarded.ok, false);
  assert.match(discarded.message, /not uploaded/);
  assert.equal(discarded.provider, "unavailable");
});

test("a hidden floor says so, and a preferred signal is the one in the answer", () => {
  const hidden = ask(noteExternalSelection(createVoiceSession(scopeA), "m12"), "Show me why", world(), false);
  assert.match(hidden.turn.answer?.text ?? "", /Advanced is open/);
  const detailed = world({
    assets: [
      asset({
        id: "m12",
        code: "M-12",
        name: "Machine 12",
        signals: [
          signal({ name: "vibration", value: 6.5 }),
          signal({ name: "temperature", value: 40, unit: "C", approvedLimit: { value: 80, unit: "C" } }),
        ],
      }),
    ],
  });
  const preferred = ask(
    noteExternalSelection(createVoiceSession(scopeA), "m12"),
    "Show the signal",
    detailed,
    true,
    { m12: "m12\u001ftemperature" },
  );
  assert.match(preferred.turn.answer?.text ?? "", /40 C/);
  assert.doesNotMatch(preferred.turn.answer?.text ?? "", /6\.5/);
  assert.doesNotMatch(preferred.turn.answer?.text ?? "", /first listed signal/);
});

test("an empty plant and an unavailable incident list do not invent a machine", () => {
  const empty = ask(createVoiceSession(scopeA), "Show me why", world({ assets: [], edges: [] }));
  assert.match(empty.turn.answer?.text ?? "", /No connected assets/);
  assert.match(empty.turn.answer?.text ?? "", /did not connect/);
  assert.equal(empty.turn.answer?.source.href, "/?view=connect");
  assert.equal(empty.turn.answer?.effect.kind, "none");
  assert.deepEqual(empty.turn.answer?.writes, []);

  const blocked = ask(createVoiceSession(scopeA), "Which machine needs me?", world({ incidentFeed: "unavailable" }));
  assert.match(blocked.turn.answer?.text ?? "", /unavailable/);
  assert.equal(blocked.turn.answer?.channel, "evidence");
  assert.equal(blocked.turn.answer?.effect.kind, "none");
  assert.doesNotMatch(blocked.turn.answer?.text ?? "", /M-12/);
});

test("the dock is preview-only and does not call speech or workflow endpoints", () => {
  const voice = readFileSync(join(here, "voice.ts"), "utf8");
  const dock = readFileSync(join(here, "../../components/spatial/VoiceDock.tsx"), "utf8");
  const frame = readFileSync(join(here, "../../components/spatial/FactoryPreview.tsx"), "utf8");
  const page = readFileSync(join(frontendRoot, "src/app/factory/page.tsx"), "utf8");
  const slot = readFileSync(join(here, "../../components/spatial/SpatialPreviewSlot.tsx"), "utf8");
  assert.doesNotMatch(voice, /fetch\(|getUserMedia|speechSynthesis|enterpriseApi|twinApi|localStorage|setInterval|setTimeout/);
  assert.match(voice, /upload: false/);
  assert.match(voice, /POST \/api\/voice\/transcribe-audio/);
  assert.doesNotMatch(dock, /fetch\(|voice\/command|enterpriseApi|twinApi|localStorage|sessionStorage|indexedDB/);
  assert.equal(dock.match(/getUserMedia\(\{ audio: true \}\)/g)?.length, 1);
  assert.match(dock, /mediaDevices\?\.getUserMedia/);
  const effects = [...dock.matchAll(/useEffect\(\(\) => \{[\s\S]*?\n  \}, \[[^\]]*\]\);/g)].map((match) => match[0]);
  assert.ok(effects.length >= 3);
  for (const effect of effects) assert.equal(effect.includes("getUserMedia"), false);
  const applyStart = dock.indexOf("function applyEffect(");
  const askStart = dock.indexOf("function ask(");
  const playStart = dock.indexOf("function playAnswer(");
  assert.ok(applyStart >= 0 && askStart > applyStart && playStart > askStart);
  const applyBody = dock.slice(applyStart, askStart);
  const askBody = dock.slice(askStart, playStart);
  assert.match(applyBody, /onFocus\(/);
  assert.match(askBody, /applyEffect\(next\.turn\.answer\)/);
  assert.doesNotMatch(askBody, /speechSynthesis\.speak|synth\.speak/);
  assert.match(dock, /synth\.speak\(utterance\)/);
  assert.match(frame, /VoiceDock/);
  assert.doesNotMatch(frame, /getUserMedia|fetch\(|twinApi/);
  assert.equal(frame.match(/addEventListener\("keydown"/g)?.length ?? 0, 1);
  assert.doesNotMatch(page, /VoiceDock|getUserMedia/);
  const enabledAt = slot.indexOf("if (!enabled)");
  const importAt = slot.indexOf("import(\"./" + "FactoryPreview\")");
  assert.ok(enabledAt >= 0 && importAt > enabledAt);
});

test("an empty question does not interrupt, and a stale organisation is dropped", () => {
  const session = ask(noteExternalSelection(createVoiceSession(scopeA), "m12"), "Show me why");
  assert.equal(submitQuestion(session, "  ", world(), NOW, "en-IN", true, {}), session);
  const stale = submitQuestion(session, "Go back", world({ orgId: "org-b" }), NOW, "ta-IN", true, {});
  assert.equal(stale.memory.selectedId, null);
  assert.equal(stale.turn.answer, null);
  assert.equal(stale.turn.error?.kind, "evidence");
  assert.match(stale.turn.error?.message ?? "", /organisation changed/);
});

test("the takeover question names a supplied warning and ignores a healthy larger id", () => {
  const bias = world({
    assets: [
      asset({ id: "prs-1", code: "PRS-1", name: "Hydraulic press", warning: false }),
      asset({
        id: "fdr-1",
        code: "FDR-1",
        name: "Feeder",
        warning: true,
        signals: [signal({ value: 6.5, history: [
          { at: "2026-06-15T11:00:00.000Z", value: 4 },
          { at: STAMP, value: 6.5 },
        ] })],
      }),
    ],
  });
  const asked = ask(createVoiceSession(scopeA), "What needs your attention?", bias);
  assert.equal(asked.turn.answer?.intent, "list_attention");
  assert.equal(asked.turn.answer?.effect.kind, "focus");
  if (asked.turn.answer?.effect.kind === "focus") assert.equal(asked.turn.answer.effect.assetId, "fdr-1");
  assert.match(asked.turn.answer?.text ?? "", /supplied warning/);
  assert.match(asked.turn.answer?.text ?? "", /not chosen because of its size/);
  assert.doesNotMatch(asked.turn.answer?.text ?? "", /Hydraulic press needs|bearing/);
  assert.deepEqual(asked.turn.answer?.writes, []);
});

test("a rising value below the limit is not called a crossing", () => {
  const rising = world({
    assets: [
      asset({
        id: "fdr-1",
        code: "FDR-1",
        name: "Feeder",
        signals: [signal({
          value: 6.5,
          history: [
            { at: "2026-06-15T11:00:00.000Z", value: 4 },
            { at: STAMP, value: 6.5 },
          ],
        })],
      }),
    ],
  });
  const below = ask(noteExternalSelection(createVoiceSession(scopeA), "fdr-1"), "Has a limit been crossed?", rising);
  assert.equal(below.turn.answer?.intent, "check_limit");
  assert.match(below.turn.answer?.text ?? "", /has not been crossed/);
  assert.match(below.turn.answer?.text ?? "", /recorded points rise/);
  assert.match(below.turn.answer?.text ?? "", /6\.5 mm\/s/);
  assert.match(below.turn.answer?.text ?? "", /7\.5 mm\/s/);
  assert.doesNotMatch(below.turn.answer?.text ?? "", /bearing|failing part is/);
  assert.deepEqual(below.turn.answer?.writes, []);

  const breached = world({
    assets: [
      asset({
        id: "fdr-1",
        code: "FDR-1",
        name: "Feeder",
        signals: [signal({ value: 8.1, history: [
          { at: "2026-06-15T11:00:00.000Z", value: 6.5 },
          { at: STAMP, value: 8.1 },
        ] })],
      }),
    ],
  });
  const over = ask(noteExternalSelection(createVoiceSession(scopeA), "fdr-1"), "Has the limit been crossed?", breached);
  assert.match(over.turn.answer?.text ?? "", /has been crossed/);
  assert.match(over.turn.answer?.text ?? "", /above its 7\.5/);
  assert.doesNotMatch(over.turn.answer?.text ?? "", /has not been crossed/);

  const factory = voiceWorldFromFactory({
    orgId: "org-a",
    fetchMode: "LIVE",
    machines: [{
      id: "m12",
      code: "M-12",
      name: "Hydraulic press",
      line: "Line A",
      lastSeen: "Synced",
      healthScore: null,
      signals: [{ name: "vibration", value: 6.5, unit: "mm/s" }],
    }],
    incidents: [],
    edges: [],
    graphSource: "LIVE",
  });
  const unknown = ask(noteExternalSelection(createVoiceSession(scopeA), "m12"), "Is the limit crossed?", factory);
  assert.match(unknown.turn.answer?.text ?? "", /not established/);
  assert.match(unknown.turn.answer?.text ?? "", /No approved limit/);
  assert.doesNotMatch(unknown.turn.answer?.text ?? "", /has been crossed|below its 7\.5/);
  assert.equal(factory.assets[0]?.warning, false);
});
