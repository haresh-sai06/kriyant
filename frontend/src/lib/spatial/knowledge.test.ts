import test from "node:test";
import assert from "node:assert/strict";
import {
  canPlayLessonAudio,
  canSubmitLessonDraft,
  computeDependencyImpact,
  prepareLessonDraft,
  purgeKnowledgeCacheOnScopeOrRevocation,
  queryContextualLessons,
  shouldMountKnowledgePreview,
  type DependencyEdge,
  type DependencyNode,
  type ExperienceItem,
  type KnowledgeActor,
} from "./knowledge.ts";

const actor: KnowledgeActor = {
  userId: "tech-1",
  tenantId: "org-alpha",
  authorized: true,
  canSearchExperience: true,
  canPlayAudio: true,
  canAddLesson: true,
};

function makeExp(overrides: Partial<ExperienceItem> = {}): ExperienceItem {
  return {
    id: "exp-1",
    tenantId: "org-alpha",
    sourceRecordId: "src-exp-1",
    title: "Press 12 bearing lubrication checklist",
    type: "lesson",
    assetIds: ["press-12"],
    assetDisplayName: "Hydraulic Press 12",
    component: "Main bearing",
    symptom: "High vibration",
    recordedAt: "2026-12-20T10:00:00Z",
    reviewState: "approved",
    consentState: "granted",
    originalLanguage: "ta-IN",
    originalText: "Observed vibration spike after oil seal wear.",
    translation: {
      targetLanguage: "en-IN",
      text: "Observed vibration spike after oil seal wear.",
      failed: false,
    },
    hasUploadedRecording: true,
    audioUrl: "https://example.invalid/audio-1.wav",
    originalHref: "/experience-twin#exp-1",
    ...overrides,
  };
}

test("no match and unrelated asset with similar name return zero false hits", () => {
  const similarAsset = makeExp({
    id: "exp-120",
    assetIds: ["press-120"],
    assetDisplayName: "Hydraulic Press 120",
  });
  const res = queryContextualLessons({
    records: [similarAsset],
    machineId: "press-12",
    actor,
  });
  assert.equal(res.offered, true);
  assert.equal(res.matches.length, 0);
});

test("retired lesson, denied consent, and unrelated tenant are hidden; consent never inferred from upload", () => {
  const retired = makeExp({ id: "exp-ret", reviewState: "retired" });
  const denied = makeExp({ id: "exp-den", consentState: "denied" });
  const otherTenant = makeExp({ id: "exp-other", tenantId: "org-beta" });
  const unrecordedConsent = makeExp({
    id: "exp-unrec",
    consentState: "unrecorded",
    hasUploadedRecording: true,
    audioUrl: "https://example.invalid/audio-unrec.wav",
  });

  const res = queryContextualLessons({
    records: [retired, denied, otherTenant, unrecordedConsent],
    machineId: "press-12",
    actor,
  });
  assert.equal(res.matches.length, 1);
  assert.equal(res.matches[0].record.id, "exp-unrec");
  assert.equal(res.matches[0].audioAllowed, false);
  assert.equal(canPlayLessonAudio(unrecordedConsent, actor), false);
});

test("translation failure falls back to original verified text and preserves source ID", () => {
  const failedTrans = makeExp({
    id: "exp-tr",
    sourceRecordId: "src-tr-99",
    originalText: "Original Tamil/English verified text",
    translation: {
      targetLanguage: "hi-IN",
      text: null,
      failed: true,
      error: "Provider timeout",
    },
  });
  const res = queryContextualLessons({
    records: [failedTrans],
    machineId: "press-12",
    actor,
  });
  assert.equal(res.matches.length, 1);
  assert.equal(res.matches[0].translationStatus, "translation-failed-fallback");
  assert.equal(res.matches[0].displayText, "Original Tamil/English verified text");
  assert.equal(res.matches[0].record.sourceRecordId, "src-tr-99");
  assert.match(res.matches[0].cautionNote, /does not confirm the same root cause/i);
});

test("voice recording cannot publish immediately after transcription and role revocation purges cache", () => {
  const draft = prepareLessonDraft({
    verifiedMachineId: "press-12",
    verifiedIncidentId: "inc-42",
    transcript: "Bearing ran hot after coolant drop",
    hasAudioRecording: true,
  });
  draft.actionTaken = "Flushed coolant line";

  // Unreviewed transcript blocked
  assert.equal(canSubmitLessonDraft(draft, actor).allowed, false);

  // Reviewed but without recorded consent still blocked
  draft.technicianReviewed = true;
  assert.equal(canSubmitLessonDraft(draft, actor).allowed, false);

  // Both reviewed and explicit consent -> allowed
  draft.consentRecorded = true;
  assert.equal(canSubmitLessonDraft(draft, actor).allowed, true);

  // Role revocation while reading purges cached text & audio
  const purged = purgeKnowledgeCacheOnScopeOrRevocation("org-beta");
  assert.deepEqual(purged.cachedTexts, {});
  assert.deepEqual(purged.cachedAudioUrls, {});
  assert.equal(purged.selectedRecordId, null);
});

test("dependency impact handles graph cycles, orphan equipment, missing confidence, and preserves observed severity", () => {
  const nodes: DependencyNode[] = [
    { id: "press-12", name: "Press 12", floorId: "floor-1", observedSeverity: "fault" },
    { id: "conv-3", name: "Conveyor 3", floorId: "floor-1", observedSeverity: "normal" },
    { id: "pack-1", name: "Packer 1", floorId: "floor-1", observedSeverity: "normal" },
    { id: "orphan-9", name: "Standby Pump 9", floorId: "floor-1", observedSeverity: "normal" },
  ];
  const edges: DependencyEdge[] = [
    { fromId: "press-12", toId: "conv-3", relationship: "feeds", confidence: 0.92 },
    { fromId: "conv-3", toId: "pack-1", relationship: "feeds" }, // confidence omitted
    { fromId: "pack-1", toId: "press-12", relationship: "returns_scrap" }, // cycle!
  ];

  const impact = computeDependencyImpact({ rootAssetId: "press-12", nodes, edges });
  assert.equal(impact.cycleDetected, true);
  assert.deepEqual(impact.orphanAssetIds, ["orphan-9"]);
  assert.equal(impact.impacts.length, 2);
  assert.equal(impact.impacts[0].assetId, "conv-3");
  assert.equal(impact.impacts[0].confidence, 0.92);
  assert.equal(impact.impacts[0].observedSeverity, "normal"); // never overwritten!
  assert.equal(impact.impacts[0].exposureMarker, "suspected-downstream-exposure");
  assert.equal(impact.impacts[1].assetId, "pack-1");
  assert.equal(impact.impacts[1].confidence, null); // never fabricated!

  assert.equal(shouldMountKnowledgePreview("/experience-twin", "classic"), false);
  assert.equal(shouldMountKnowledgePreview("/experience-twin", "preview"), true);
});
