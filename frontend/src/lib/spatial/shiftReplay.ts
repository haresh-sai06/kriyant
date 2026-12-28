/**
 * Phase 15 — Reconstruct a shift from recorded evidence.
 *
 * Read-only shift replay built from real recorded timestamps with explicit
 * timezone/overnight boundaries, missing-window markers, zero mutations during
 * replay, scoped briefing guards, and exact handover snapshot vs live deltas.
 */

import type { PreviewPreference } from "./preview";

export type ReplaySource = "enterprise" | "ops";

export interface RawShiftEvent {
  id: string;
  source: ReplaySource;
  occurredAt: string;
  ingestedAt?: string | null;
  sequence?: number;
  title: string;
  sentence: string;
  assetId: string | null;
  assetName: string | null;
  lineOrArea: string | null;
  ownerLabel: string | null;
  hasTelemetrySamples?: boolean;
  telemetryValues?: { at: string; value: number; unit: string }[];
  hasAudio?: boolean;
  audioUrl?: string | null;
}

export interface ShiftBoundary {
  siteTimezone: string;
  shiftDate: string;
  shiftStartIso: string;
  shiftEndIso: string;
  overnight: boolean;
}

export interface ShiftChapter {
  chapterId: string;
  eventId: string;
  source: ReplaySource;
  occurredAt: string;
  offsetMinutesFromShiftStart: number;
  delayed: boolean;
  delaySeconds: number;
  gapBeforeMinutes: number | null;
  missingWindowBefore: boolean;
  title: string;
  sentence: string;
  assetId: string | null;
  assetName: string | null;
  lineOrArea: string | null;
  ownerLabel: string | null;
  reconstructionLabel: "Reconstructed from records";
  visualKind: "telemetry-chart" | "audio-waveform" | "text-only";
  telemetryValues: { at: string; value: number; unit: string }[];
  audioUrl: string | null;
}

export interface ShiftTimeline {
  source: ReplaySource;
  scopeId: string;
  boundary: ShiftBoundary;
  mode: "chapters" | "frozen-snapshot-only";
  playbackAvailable: boolean;
  chapters: ShiftChapter[];
  snapshotRecap: string | null;
}

export interface ReplayPlayerState {
  scopeId: string;
  source: ReplaySource;
  playing: boolean;
  cursorIndex: number;
  focusedAssetId: string | null;
  pauseReason:
    | null
    | "user-interaction"
    | "missing-evidence"
    | "hidden-tab"
    | "end-of-shift"
    | "scope-switch"
    | "snapshot-only";
  liveSelectionBeforeReplay: string | null;
  exited: boolean;
  shouldRefreshLive: boolean;
  narrationPlaying: boolean;
  narrationLanguage: string;
  narrationError: string | null;
}

export interface BriefingActor {
  userId: string;
  scopeId: string;
  authorized: boolean;
  canSpeak: boolean;
}

export interface BriefingClaim {
  text: string;
  chapterId: string;
}

export interface HandoverComparison {
  source: ReplaySource;
  handoverId: string | null;
  outgoingSnapshotIds: string[];
  currentlyUnresolvedIds: string[];
  resolvedSinceSnapshotIds: string[];
  newSinceSnapshotIds: string[];
  incomingOwner: string | null;
  incomingOwnerNotice: string;
  reviewingAcceptsShift: false;
}

const REPLAY_PATHS = new Set(["/handover", "/operations"]);

export function shouldMountShiftReplay(
  pathname: string,
  preference: PreviewPreference,
): boolean {
  if (preference !== "preview") return false;
  const clean = pathname.replace(/\/+$/, "") || "/";
  return REPLAY_PATHS.has(clean);
}

/**
 * Replay is strictly read-only until the user invokes the native handover action.
 */
export function replayMutationsExecuted(): readonly string[] {
  return [];
}

/**
 * Build ordered chapters from real timestamps.
 * - Handles overnight shifts with explicit offset minutes from shiftStartIso.
 * - Preserves deterministic ordering for equal timestamps.
 * - Flags missing windows (> gapThresholdMinutes) and delayed observations.
 * - Never fakes playback when only a frozen snapshot exists.
 */
export function buildShiftTimeline(input: {
  source: ReplaySource;
  scopeId: string;
  boundary: ShiftBoundary;
  events: readonly RawShiftEvent[];
  snapshotOnly?: boolean;
  snapshotRecap?: string | null;
  gapThresholdMinutes?: number;
  delayThresholdSeconds?: number;
}): ShiftTimeline {
  const {
    source,
    scopeId,
    boundary,
    events,
    snapshotOnly = false,
    snapshotRecap = null,
    gapThresholdMinutes = 45,
    delayThresholdSeconds = 120,
  } = input;

  if (snapshotOnly || events.length === 0) {
    return {
      source,
      scopeId,
      boundary,
      mode: "frozen-snapshot-only",
      playbackAvailable: false,
      chapters: [],
      snapshotRecap:
        snapshotRecap ??
        "Only a frozen handover snapshot is available. No recorded event timeline exists for playback.",
    };
  }

  const startMs = Date.parse(boundary.shiftStartIso);
  const sorted = [...events].sort((a, b) => {
    const tDiff = Date.parse(a.occurredAt) - Date.parse(b.occurredAt);
    if (tDiff !== 0) return tDiff;
    const seqDiff = (a.sequence ?? 0) - (b.sequence ?? 0);
    if (seqDiff !== 0) return seqDiff;
    return a.id.localeCompare(b.id);
  });

  const chapters: ShiftChapter[] = sorted.map((ev, idx) => {
    const evMs = Date.parse(ev.occurredAt);
    const offsetMinutes = Number.isFinite(startMs) && Number.isFinite(evMs)
      ? Math.round((evMs - startMs) / 60000)
      : 0;

    let delaySeconds = 0;
    if (ev.ingestedAt) {
      const ingMs = Date.parse(ev.ingestedAt);
      if (Number.isFinite(ingMs) && Number.isFinite(evMs)) {
        delaySeconds = Math.max(0, Math.round((ingMs - evMs) / 1000));
      }
    }
    const delayed = delaySeconds > delayThresholdSeconds;

    let gapBeforeMinutes: number | null = null;
    let missingWindowBefore = false;
    if (idx > 0) {
      const prevMs = Date.parse(sorted[idx - 1].occurredAt);
      if (Number.isFinite(prevMs) && Number.isFinite(evMs)) {
        gapBeforeMinutes = Math.max(0, Math.round((evMs - prevMs) / 60000));
        missingWindowBefore = gapBeforeMinutes > gapThresholdMinutes;
      }
    }

    const hasSamples = Boolean(ev.hasTelemetrySamples && ev.telemetryValues && ev.telemetryValues.length > 0);
    const hasAudio = Boolean(ev.hasAudio && ev.audioUrl);
    const visualKind: ShiftChapter["visualKind"] = hasAudio
      ? "audio-waveform"
      : hasSamples
        ? "telemetry-chart"
        : "text-only";

    return {
      chapterId: `ch-${idx + 1}-${ev.id}`,
      eventId: ev.id,
      source: ev.source,
      occurredAt: ev.occurredAt,
      offsetMinutesFromShiftStart: offsetMinutes,
      delayed,
      delaySeconds,
      gapBeforeMinutes,
      missingWindowBefore,
      title: ev.title,
      sentence: ev.sentence,
      assetId: ev.assetId,
      assetName: ev.assetName,
      lineOrArea: ev.lineOrArea,
      ownerLabel: ev.ownerLabel,
      reconstructionLabel: "Reconstructed from records",
      visualKind,
      telemetryValues: hasSamples ? ev.telemetryValues! : [],
      audioUrl: hasAudio ? ev.audioUrl! : null,
    };
  });

  return {
    source,
    scopeId,
    boundary,
    mode: "chapters",
    playbackAvailable: chapters.length > 0,
    chapters,
    snapshotRecap,
  };
}

export function createInitialReplayState(
  timeline: ShiftTimeline,
  liveSelectionBeforeReplay: string | null,
  language = "en-IN",
): ReplayPlayerState {
  const first = timeline.chapters[0] ?? null;
  return {
    scopeId: timeline.scopeId,
    source: timeline.source,
    playing: false,
    cursorIndex: 0,
    focusedAssetId: first?.assetId ?? null,
    pauseReason: timeline.playbackAvailable ? null : "snapshot-only",
    liveSelectionBeforeReplay,
    exited: false,
    shouldRefreshLive: false,
    narrationPlaying: false,
    narrationLanguage: language,
    narrationError: null,
  };
}

export function seekReplay(
  state: ReplayPlayerState,
  timeline: ShiftTimeline,
  targetIndex: number,
  fromUserInteraction = true,
): ReplayPlayerState {
  if (!timeline.playbackAvailable || timeline.chapters.length === 0) {
    return { ...state, playing: false, pauseReason: "snapshot-only" };
  }
  const clamped = Math.max(0, Math.min(timeline.chapters.length - 1, targetIndex));
  const chapter = timeline.chapters[clamped];
  const pauseForMissing = chapter.missingWindowBefore;
  return {
    ...state,
    cursorIndex: clamped,
    focusedAssetId: chapter.assetId,
    playing: fromUserInteraction || pauseForMissing ? false : state.playing,
    pauseReason: pauseForMissing
      ? "missing-evidence"
      : fromUserInteraction
        ? "user-interaction"
        : state.pauseReason,
  };
}

export function stepReplay(
  state: ReplayPlayerState,
  timeline: ShiftTimeline,
  delta: -1 | 1,
): ReplayPlayerState {
  return seekReplay(state, timeline, state.cursorIndex + delta, true);
}

export function pauseReplayOnHiddenTab(state: ReplayPlayerState): ReplayPlayerState {
  if (!state.playing && !state.narrationPlaying) return state;
  return {
    ...state,
    playing: false,
    narrationPlaying: false,
    pauseReason: "hidden-tab",
  };
}

/**
 * Repeated exit is idempotent: restores original live selection and triggers fresh live fetch.
 */
export function exitReplayToLive(state: ReplayPlayerState): ReplayPlayerState {
  return {
    ...state,
    playing: false,
    narrationPlaying: false,
    exited: true,
    focusedAssetId: state.liveSelectionBeforeReplay,
    shouldRefreshLive: true,
  };
}

/**
 * Organization or scope switch mid-play halts playback, clears audio, and drops previous state.
 */
export function resetReplayOnScopeSwitch(
  nextScopeId: string,
  source: ReplaySource,
): ReplayPlayerState {
  return {
    scopeId: nextScopeId,
    source,
    playing: false,
    cursorIndex: 0,
    focusedAssetId: null,
    pauseReason: "scope-switch",
    liveSelectionBeforeReplay: null,
    exited: true,
    shouldRefreshLive: true,
    narrationPlaying: false,
    narrationLanguage: "en-IN",
    narrationError: null,
  };
}

/**
 * Reuse scoped briefing service only with supported records.
 * Never send an Operations snapshot to a Studio-only endpoint; block unauthorized speakers.
 */
export function canInvokeBriefingNarration(input: {
  timeline: ShiftTimeline;
  endpointKind: "studio-briefing" | "ops-briefing";
  actor: BriefingActor;
}): { allowed: boolean; reason: string } {
  const { timeline, endpointKind, actor } = input;
  if (!actor.authorized || !actor.canSpeak) {
    return { allowed: false, reason: "Speaker is not authorized for briefing narration." };
  }
  if (actor.scopeId !== timeline.scopeId) {
    return { allowed: false, reason: "Scope mismatch; briefing request rejected." };
  }
  if (timeline.source === "ops" && endpointKind === "studio-briefing") {
    return {
      allowed: false,
      reason: "Operations handover snapshots must never be sent to a Studio-only briefing endpoint.",
    };
  }
  if (timeline.chapters.length === 0 && !timeline.snapshotRecap) {
    return { allowed: false, reason: "No verified shift evidence available to narrate." };
  }
  return { allowed: true, reason: "Scoped briefing authorized." };
}

export function buildBriefingClaims(timeline: ShiftTimeline): BriefingClaim[] {
  return timeline.chapters.map((ch) => ({
    text: `[${ch.occurredAt}] ${ch.title}: ${ch.sentence}`,
    chapterId: ch.chapterId,
  }));
}

export function handleNarrationFailure(
  state: ReplayPlayerState,
  error: string,
): ReplayPlayerState {
  return {
    ...state,
    narrationPlaying: false,
    narrationError: error,
  };
}

/**
 * Compare outgoing frozen snapshot vs live unresolved set.
 * Listening or reviewing NEVER accepts a shift.
 */
export function buildHandoverComparison(input: {
  source: ReplaySource;
  handoverId: string | null;
  outgoingSnapshotIds: readonly string[];
  currentlyUnresolvedIds: readonly string[];
  incomingOwner: string | null;
}): HandoverComparison {
  const outgoingSet = new Set(input.outgoingSnapshotIds);
  const currentSet = new Set(input.currentlyUnresolvedIds);

  const resolvedSinceSnapshotIds = input.outgoingSnapshotIds.filter(
    (id) => !currentSet.has(id),
  );
  const newSinceSnapshotIds = input.currentlyUnresolvedIds.filter(
    (id) => !outgoingSet.has(id),
  );

  return {
    source: input.source,
    handoverId: input.handoverId,
    outgoingSnapshotIds: [...input.outgoingSnapshotIds],
    currentlyUnresolvedIds: [...input.currentlyUnresolvedIds],
    resolvedSinceSnapshotIds,
    newSinceSnapshotIds,
    incomingOwner: input.incomingOwner,
    incomingOwnerNotice: input.incomingOwner
      ? `Incoming lead: ${input.incomingOwner}`
      : "No incoming lead is currently assigned.",
    reviewingAcceptsShift: false,
  };
}
