/**
 * Phase 14 — Turn recorded experience into contextual knowledge.
 *
 * Scoped "What happened last time?" lookup, strict consent & revocation guards,
 * intentional technician-reviewed lesson drafting, and cycle-safe dependency
 * impact paths that never overwrite observed machine severity.
 */

import type { PreviewPreference } from "./preview";

export type ExperienceReviewState =
  | "approved"
  | "pending_review"
  | "rejected"
  | "retired"
  | "revoked";

export type ConsentState = "granted" | "pending" | "denied" | "revoked" | "unrecorded";

export interface ExperienceItem {
  id: string;
  tenantId: string;
  sourceRecordId: string;
  title: string;
  type: "sop" | "manual" | "lesson";
  /** Exact verified asset IDs — never matched fuzzily by display name. */
  assetIds: readonly string[];
  assetDisplayName: string;
  component: string | null;
  symptom: string;
  recordedAt: string;
  reviewState: ExperienceReviewState;
  consentState: ConsentState;
  originalLanguage: string;
  originalText: string;
  translation?: {
    targetLanguage: string;
    text: string | null;
    failed: boolean;
    error?: string;
  } | null;
  hasUploadedRecording: boolean;
  audioUrl: string | null;
  originalHref: string;
}

export interface KnowledgeActor {
  userId: string;
  tenantId: string;
  authorized: boolean;
  canSearchExperience: boolean;
  canPlayAudio: boolean;
  canAddLesson: boolean;
}

export interface ContextualLessonMatch {
  record: ExperienceItem;
  audioAllowed: boolean;
  displayText: string;
  translationStatus: "original-only" | "translated" | "translation-failed-fallback";
  cautionNote: string;
}

export interface ContextualSearchResult {
  offered: boolean;
  reason?: string;
  matches: ContextualLessonMatch[];
  hiddenCount: number;
}

export interface KnowledgeReadingCache {
  tenantId: string;
  cachedTexts: Record<string, string>;
  cachedAudioUrls: Record<string, string>;
  selectedRecordId: string | null;
}

export interface LessonDraftInput {
  verifiedMachineId: string | null;
  verifiedIncidentId: string | null;
  observedCondition: string;
  actionTaken: string;
  outcome: string;
  evidenceNote: string;
  fromVoiceTranscript: boolean;
  technicianReviewed: boolean;
  hasAudioRecording: boolean;
  consentRecorded: boolean;
}

export interface DependencyNode {
  id: string;
  name: string;
  floorId: string;
  observedSeverity: "normal" | "attention" | "fault" | "offline";
}

export interface DependencyEdge {
  fromId: string;
  toId: string;
  relationship: string;
  /** Only present when supplied by the backend; never invented. */
  confidence?: number | null;
}

export interface DependencyImpactEntry {
  assetId: string;
  name: string;
  floorId: string;
  direction: "downstream" | "upstream";
  relationship: string;
  path: string[];
  confidence: number | null;
  /** Never overwrites observedSeverity. */
  observedSeverity: DependencyNode["observedSeverity"];
  exposureMarker: "suspected-downstream-exposure" | "upstream-dependency";
}

export interface DependencyImpactResult {
  rootAssetId: string;
  impacts: DependencyImpactEntry[];
  cycleDetected: boolean;
  orphanAssetIds: string[];
}

const KNOWLEDGE_PATHS = new Set(["/experience-twin", "/experience"]);

export function shouldMountKnowledgePreview(
  pathname: string,
  preference: PreviewPreference,
): boolean {
  if (preference !== "preview") return false;
  const clean = pathname.replace(/\/+$/, "") || "/";
  return KNOWLEDGE_PATHS.has(clean);
}

export function canOfferLastTimeSearch(actor: KnowledgeActor): boolean {
  return actor.authorized && actor.canSearchExperience;
}

/**
 * Consent is NEVER inferred from an uploaded recording.
 */
export function canPlayLessonAudio(
  record: ExperienceItem,
  actor: KnowledgeActor,
): boolean {
  if (!actor.authorized || !actor.canPlayAudio) return false;
  if (record.tenantId !== actor.tenantId) return false;
  if (record.reviewState === "retired" || record.reviewState === "revoked" || record.reviewState === "rejected") {
    return false;
  }
  if (record.consentState !== "granted") return false;
  return Boolean(record.audioUrl);
}

/**
 * Search contextual lessons for a verified machine ID.
 * - Never matches unrelated assets by name similarity.
 * - Never leaks another tenant's experience.
 * - Hides retired, rejected, and revoked records.
 * - Falls back cleanly to original text on translation failure.
 */
export function queryContextualLessons(input: {
  records: readonly ExperienceItem[];
  machineId: string;
  symptomQuery?: string;
  actor: KnowledgeActor;
}): ContextualSearchResult {
  const { records, machineId, symptomQuery, actor } = input;
  if (!canOfferLastTimeSearch(actor)) {
    return {
      offered: false,
      reason: "Authorized experience search is not available for this user.",
      matches: [],
      hiddenCount: 0,
    };
  }

  let hiddenCount = 0;
  const matches: ContextualLessonMatch[] = [];
  const q = symptomQuery?.trim().toLowerCase() ?? "";

  for (const record of records) {
    // Tenant boundary — never reuse unrelated tenant's experience
    if (record.tenantId !== actor.tenantId) {
      hiddenCount += 1;
      continue;
    }
    // Exact verified asset ID match only
    if (!record.assetIds.includes(machineId)) {
      continue;
    }
    // Hide retired, rejected, or revoked lessons
    if (
      record.reviewState === "retired" ||
      record.reviewState === "rejected" ||
      record.reviewState === "revoked"
    ) {
      hiddenCount += 1;
      continue;
    }
    // Hide denied/revoked consent content
    if (record.consentState === "denied" || record.consentState === "revoked") {
      hiddenCount += 1;
      continue;
    }
    if (q && !record.symptom.toLowerCase().includes(q) && !record.title.toLowerCase().includes(q)) {
      continue;
    }

    let displayText = record.originalText;
    let translationStatus: ContextualLessonMatch["translationStatus"] = "original-only";
    if (record.translation) {
      if (record.translation.failed || !record.translation.text) {
        translationStatus = "translation-failed-fallback";
        displayText = record.originalText;
      } else {
        translationStatus = "translated";
        displayText = record.translation.text;
      }
    }

    matches.push({
      record,
      audioAllowed: canPlayLessonAudio(record, actor),
      displayText,
      translationStatus,
      cautionNote:
        "Historical reference only: a similar symptom does not confirm the same root cause.",
    });
  }

  matches.sort((a, b) => b.record.recordedAt.localeCompare(a.record.recordedAt));
  return {
    offered: true,
    matches,
    hiddenCount,
  };
}

/**
 * Purge cached text and audio immediately on scope change or role revocation while reading.
 */
export function purgeKnowledgeCacheOnScopeOrRevocation(
  nextTenantId: string,
): KnowledgeReadingCache {
  return {
    tenantId: nextTenantId,
    cachedTexts: {},
    cachedAudioUrls: {},
    selectedRecordId: null,
  };
}

/**
 * Prepare a new lesson draft prefilled ONLY with verified machine and incident IDs.
 */
export function prepareLessonDraft(input: {
  verifiedMachineId: string | null;
  verifiedIncidentId: string | null;
  transcript?: string;
  hasAudioRecording?: boolean;
}): LessonDraftInput {
  return {
    verifiedMachineId: input.verifiedMachineId,
    verifiedIncidentId: input.verifiedIncidentId,
    observedCondition: input.transcript?.trim() ?? "",
    actionTaken: "",
    outcome: "",
    evidenceNote: "",
    fromVoiceTranscript: Boolean(input.transcript),
    technicianReviewed: false,
    hasAudioRecording: Boolean(input.hasAudioRecording),
    consentRecorded: false,
  };
}

/**
 * Guard intentional lesson saving: never publish immediately after voice transcription
 * and never infer consent from an uploaded recording.
 */
export function canSubmitLessonDraft(
  draft: LessonDraftInput,
  actor: KnowledgeActor,
): { allowed: boolean; reason: string } {
  if (!actor.authorized || !actor.canAddLesson) {
    return { allowed: false, reason: "User lacks permission to add a lesson." };
  }
  if (!draft.observedCondition.trim() || !draft.actionTaken.trim()) {
    return { allowed: false, reason: "Observed condition and action taken are required." };
  }
  if (draft.fromVoiceTranscript && !draft.technicianReviewed) {
    return {
      allowed: false,
      reason: "Voice transcripts must be reviewed and corrected by a technician before saving.",
    };
  }
  if (draft.hasAudioRecording && !draft.consentRecorded) {
    return {
      allowed: false,
      reason: "Explicit consent is required for audio recordings; uploading does not imply consent.",
    };
  }
  return { allowed: true, reason: "Ready for native save/review path." };
}

/**
 * Compute dependency impact paths with cycle detection and orphan detection.
 * Preserves observedSeverity without overwriting it and emits confidence only where supplied.
 */
export function computeDependencyImpact(input: {
  rootAssetId: string;
  nodes: readonly DependencyNode[];
  edges: readonly DependencyEdge[];
}): DependencyImpactResult {
  const { rootAssetId, nodes, edges } = input;
  const nodeMap = new Map<string, DependencyNode>();
  for (const n of nodes) nodeMap.set(n.id, n);

  const connectedIds = new Set<string>();
  const outgoing = new Map<string, DependencyEdge[]>();
  const incoming = new Map<string, DependencyEdge[]>();
  for (const e of edges) {
    connectedIds.add(e.fromId);
    connectedIds.add(e.toId);
    const outList = outgoing.get(e.fromId) ?? [];
    outList.push(e);
    outgoing.set(e.fromId, outList);
    const inList = incoming.get(e.toId) ?? [];
    inList.push(e);
    incoming.set(e.toId, inList);
  }

  const orphanAssetIds = nodes
    .filter((n) => !connectedIds.has(n.id))
    .map((n) => n.id);

  let cycleDetected = false;
  const impacts: DependencyImpactEntry[] = [];
  const seenDownstream = new Set<string>();

  // BFS downstream with path-based cycle detection
  const queue: { id: string; path: string[]; edge: DependencyEdge | null }[] = [
    { id: rootAssetId, path: [rootAssetId], edge: null },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const outEdges = outgoing.get(current.id) ?? [];
    for (const edge of outEdges) {
      if (current.path.includes(edge.toId)) {
        cycleDetected = true;
        continue;
      }
      if (seenDownstream.has(edge.toId)) continue;
      seenDownstream.add(edge.toId);
      const target = nodeMap.get(edge.toId);
      if (!target) continue;
      const nextPath = [...current.path, edge.toId];
      impacts.push({
        assetId: target.id,
        name: target.name,
        floorId: target.floorId,
        direction: "downstream",
        relationship: edge.relationship,
        path: nextPath,
        confidence: typeof edge.confidence === "number" ? edge.confidence : null,
        observedSeverity: target.observedSeverity,
        exposureMarker: "suspected-downstream-exposure",
      });
      queue.push({ id: edge.toId, path: nextPath, edge });
    }
  }

  return {
    rootAssetId,
    impacts,
    cycleDetected,
    orphanAssetIds,
  };
}
