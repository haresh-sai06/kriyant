import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBriefingClaims,
  buildHandoverComparison,
  buildShiftTimeline,
  canInvokeBriefingNarration,
  createInitialReplayState,
  exitReplayToLive,
  handleNarrationFailure,
  pauseReplayOnHiddenTab,
  replayMutationsExecuted,
  resetReplayOnScopeSwitch,
  seekReplay,
  shouldMountShiftReplay,
  stepReplay,
  type BriefingActor,
  type RawShiftEvent,
  type ShiftBoundary,
} from "./shiftReplay.ts";

const overnightBoundary: ShiftBoundary = {
  siteTimezone: "Asia/Kolkata",
  shiftDate: "2026-12-27",
  shiftStartIso: "2026-12-27T22:00:00+05:30",
  shiftEndIso: "2026-12-28T06:00:00+05:30",
  overnight: true,
};

const sampleEvents: RawShiftEvent[] = [
  {
    id: "ev-b",
    source: "ops",
    occurredAt: "2026-12-28T01:15:00+05:30",
    ingestedAt: "2026-12-28T01:19:00+05:30", // delayed > 120s
    sequence: 2,
    title: "Vibration alert acknowledged",
    sentence: "Shift lead acknowledged Press 12 excursion.",
    assetId: "press-12",
    assetName: "Hydraulic Press 12",
    lineOrArea: "Line A",
    ownerLabel: "Ravi",
  },
  {
    id: "ev-a",
    source: "ops",
    occurredAt: "2026-12-28T01:15:00+05:30", // equal timestamp!
    sequence: 1,
    title: "Vibration started rising",
    sentence: "Press 12 vibration exceeded 7.5 mm/s.",
    assetId: "press-12",
    assetName: "Hydraulic Press 12",
    lineOrArea: "Line A",
    ownerLabel: null,
    hasTelemetrySamples: false, // absent chart
  },
  {
    id: "ev-start",
    source: "ops",
    occurredAt: "2026-12-27T22:30:00+05:30",
    sequence: 0,
    title: "Overnight shift start",
    sentence: "Line A running under night shift.",
    assetId: "line-a",
    assetName: "Line A",
    lineOrArea: "Line A",
    ownerLabel: "Shift Lead A",
  },
];

test("overnight shift, equal timestamps, delayed observation, missing window, and absent charts", () => {
  const timeline = buildShiftTimeline({
    source: "ops",
    scopeId: "site-in-south",
    boundary: overnightBoundary,
    events: sampleEvents,
  });

  assert.equal(timeline.mode, "chapters");
  assert.equal(timeline.playbackAvailable, true);
  assert.deepEqual(
    timeline.chapters.map((c) => c.eventId),
    ["ev-start", "ev-a", "ev-b"],
  );
  // Overnight offset: 22:30 -> +30m, 01:15 next day -> +195m
  assert.equal(timeline.chapters[0].offsetMinutesFromShiftStart, 30);
  assert.equal(timeline.chapters[1].offsetMinutesFromShiftStart, 195);
  assert.equal(timeline.chapters[1].missingWindowBefore, true); // 165m gap
  assert.equal(timeline.chapters[1].visualKind, "text-only"); // absent chart -> no fake waveform/chart
  assert.equal(timeline.chapters[2].delayed, true); // 240s delay
  assert.equal(timeline.chapters[0].reconstructionLabel, "Reconstructed from records");
});

test("frozen-snapshot-only mode renders text recap with no fake playback", () => {
  const snapOnly = buildShiftTimeline({
    source: "ops",
    scopeId: "site-in-south",
    boundary: overnightBoundary,
    events: [],
    snapshotOnly: true,
    snapshotRecap: "Snapshot frozen with 1 open incident.",
  });
  assert.equal(snapOnly.mode, "frozen-snapshot-only");
  assert.equal(snapOnly.playbackAvailable, false);
  assert.equal(snapOnly.snapshotRecap, "Snapshot frozen with 1 open incident.");
});

test("seeking focuses asset, pauses on missing evidence/hidden tab, org switch halts mid-play, repeated exit is idempotent, zero mutations", () => {
  const timeline = buildShiftTimeline({
    source: "ops",
    scopeId: "site-in-south",
    boundary: overnightBoundary,
    events: sampleEvents,
  });
  let state = createInitialReplayState(timeline, "press-09");
  state = { ...state, playing: true };

  // Step onto chapter with missingWindowBefore -> pauses and focuses press-12
  state = stepReplay(state, timeline, 1);
  assert.equal(state.focusedAssetId, "press-12");
  assert.equal(state.playing, false);
  assert.equal(state.pauseReason, "missing-evidence");

  // Hidden tab pauses narration and playback
  state = pauseReplayOnHiddenTab({ ...state, playing: true, narrationPlaying: true });
  assert.equal(state.playing, false);
  assert.equal(state.narrationPlaying, false);
  assert.equal(state.pauseReason, "hidden-tab");

  // Repeated exit restores live selection & triggers refresh cleanly
  const exit1 = exitReplayToLive(state);
  const exit2 = exitReplayToLive(exit1);
  assert.equal(exit2.focusedAssetId, "press-09");
  assert.equal(exit2.shouldRefreshLive, true);
  assert.equal(exit2.exited, true);

  // Org/scope switch mid-play drops state and stops audio
  const switched = resetReplayOnScopeSwitch("site-other", "ops");
  assert.equal(switched.playing, false);
  assert.equal(switched.narrationPlaying, false);
  assert.equal(switched.focusedAssetId, null);
  assert.equal(switched.pauseReason, "scope-switch");

  assert.deepEqual(replayMutationsExecuted(), []);
});

test("briefing blocks Ops snapshot on Studio endpoint, blocks unauthorized speaker, preserves text on failure", () => {
  const timeline = buildShiftTimeline({
    source: "ops",
    scopeId: "site-in-south",
    boundary: overnightBoundary,
    events: sampleEvents,
  });
  const authorizedActor: BriefingActor = {
    userId: "sup-1",
    scopeId: "site-in-south",
    authorized: true,
    canSpeak: true,
  };

  // Ops snapshot must never go to Studio-only endpoint
  const wrongEndpoint = canInvokeBriefingNarration({
    timeline,
    endpointKind: "studio-briefing",
    actor: authorizedActor,
  });
  assert.equal(wrongEndpoint.allowed, false);

  // Unauthorized speaker denied
  const unauthSpeaker = canInvokeBriefingNarration({
    timeline,
    endpointKind: "ops-briefing",
    actor: { ...authorizedActor, canSpeak: false },
  });
  assert.equal(unauthSpeaker.allowed, false);

  // Authorized Ops briefing allowed and every claim links to a chapter
  const ok = canInvokeBriefingNarration({
    timeline,
    endpointKind: "ops-briefing",
    actor: authorizedActor,
  });
  assert.equal(ok.allowed, true);
  const claims = buildBriefingClaims(timeline);
  assert.equal(claims.length, timeline.chapters.length);
  assert.ok(claims.every((c) => timeline.chapters.some((ch) => ch.chapterId === c.chapterId)));

  // Narration failure keeps chapters and sets error
  const failedState = handleNarrationFailure(
    createInitialReplayState(timeline, null),
    "TTS unavailable",
  );
  assert.equal(failedState.narrationPlaying, false);
  assert.equal(failedState.narrationError, "TTS unavailable");
});

test("handover delta tracks ticket resolved after freeze, explicit no-owner notice, and reviewing never accepts shift", () => {
  const comp = buildHandoverComparison({
    source: "ops",
    handoverId: "ho-101",
    outgoingSnapshotIds: ["inc-1", "inc-2"],
    currentlyUnresolvedIds: ["inc-2", "inc-3"],
    incomingOwner: null,
  });
  assert.deepEqual(comp.resolvedSinceSnapshotIds, ["inc-1"]);
  assert.deepEqual(comp.newSinceSnapshotIds, ["inc-3"]);
  assert.equal(comp.incomingOwner, null);
  assert.match(comp.incomingOwnerNotice, /No incoming lead/i);
  assert.equal(comp.reviewingAcceptsShift, false);

  assert.equal(shouldMountShiftReplay("/handover", "classic"), false);
  assert.equal(shouldMountShiftReplay("/handover", "preview"), true);
  assert.equal(seekReplay(createInitialReplayState(buildShiftTimeline({
    source: "ops",
    scopeId: "s",
    boundary: overnightBoundary,
    events: sampleEvents,
  }), null), buildShiftTimeline({
    source: "ops",
    scopeId: "s",
    boundary: overnightBoundary,
    events: sampleEvents,
  }), 2).cursorIndex, 2);
});
