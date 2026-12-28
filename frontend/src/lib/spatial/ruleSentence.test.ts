import assert from "node:assert/strict";
import test from "node:test";

import {
  applySentenceToEnterpriseWorkflow,
  applySentenceToOpsGraph,
  buildRuleTimeline,
  compareRuleRevisions,
  formatLocalDecimal,
  parseLocalDecimal,
  parseOpsGraphToSentence,
  renderPlainSentence,
  requestAbandonDraft,
  reviewVoiceRuleDraft,
  shouldMountRuleSentence,
  switchRuleView,
  type EnterpriseSimpleWorkflow,
  type OpsRuleContext,
  type RuleViewSession,
  type SimpleOpsGraph,
} from "./ruleSentence.ts";

const CONTEXT: OpsRuleContext = {
  assetLabel: "PRESS-01 · Hydraulic Press",
  signalLabel: "vibration",
  boundUnit: "mm/s",
  source: "ops-pipeline",
  approvalStatus: "draft",
  revision: 3,
  readOnly: false,
};

function supportedGraph(): SimpleOpsGraph {
  return {
    nodes: [
      { id: "n1", kind: "signal_source", signalId: "sig-vib-01", customTag: "keep-me" },
      { id: "n2", kind: "quality_gate", qualityPolicy: "good_only", metaOwner: "line-a" },
      {
        id: "n3",
        kind: "sustained_above",
        operator: ">",
        limitValue: 7.5,
        unit: "mm/s",
        durationS: 300,
        gapS: 10,
        operatingMode: "production",
        auditNote: "untouched",
      },
      { id: "n4", kind: "incident", severity: "warning" },
      { id: "n5", kind: "mock_erp", template: "maint-draft" },
    ],
    edges: [
      { from: "n1", to: "n2" },
      { from: "n2", to: "n3" },
      { from: "n3", to: "n4" },
      { from: "n4", to: "n5" },
    ],
  };
}

test("preview switch is default off and mounts only on rule routes", () => {
  assert.equal(shouldMountRuleSentence("/ops/pipelines/pipe-1", "classic"), false);
  assert.equal(shouldMountRuleSentence("/agent-studio", "classic"), false);
  assert.equal(shouldMountRuleSentence("/ops/pipelines/pipe-1", "preview"), true);
  assert.equal(shouldMountRuleSentence("/agent-studio", "preview"), true);
  assert.equal(shouldMountRuleSentence("/agent", "preview"), true);
  assert.equal(shouldMountRuleSentence("/ops/pipelines", "preview"), false);
});

test("lossless round-trip preserves signal ID, operator, exact seconds, policy, mode, action order, and untouched metadata", () => {
  const original = supportedGraph();
  const parsed = parseOpsGraphToSentence(original, CONTEXT);
  assert.equal(parsed.supported, true);
  if (!parsed.supported) return;

  assert.equal(parsed.signalId, "sig-vib-01");
  assert.equal(parsed.operator, ">");
  assert.equal(parsed.thresholdValue, 7.5);
  assert.equal(parsed.durationSeconds, 300);
  assert.equal(parsed.qualityPolicy, "good_only");
  assert.equal(parsed.continuityGapSeconds, 10);
  assert.equal(parsed.operatingMode, "production");
  assert.deepEqual(parsed.actions, ["incident", "mock_erp"]);
  assert.equal(parsed.revision, 3);

  const sentence = renderPlainSentence(parsed, "en-IN");
  assert.ok(sentence.includes("If vibration stays strictly above 7.5 mm/s for 5 minutes"));

  const applied = applySentenceToOpsGraph(original, parsed, {}, CONTEXT);
  assert.equal(applied.ok, true);
  assert.deepEqual(applied.graph, original);

  // Edit threshold and duration, verify untouched metadata stays intact
  const edited = applySentenceToOpsGraph(
    original,
    parsed,
    { thresholdValue: 8.25, durationSeconds: 360, unit: "mm/s" },
    CONTEXT,
  );
  assert.equal(edited.ok, true);
  assert.equal(edited.graph?.nodes[0].customTag, "keep-me");
  assert.equal(edited.graph?.nodes[2].auditNote, "untouched");
  assert.equal(edited.graph?.nodes[2].limitValue, 8.25);
  assert.equal(edited.graph?.nodes[2].durationS, 360);

  const reparsed = parseOpsGraphToSentence(edited.graph!, CONTEXT);
  assert.equal(reparsed.supported, true);
  if (!reparsed.supported) return;
  const diffs = compareRuleRevisions(parsed, reparsed);
  assert.equal(diffs.length, 2);
});

test("rejects unit mismatch, missing limits, missing operators, and read-only operator edits", () => {
  const original = supportedGraph();
  const parsed = parseOpsGraphToSentence(original, CONTEXT);
  assert.equal(parsed.supported, true);
  if (!parsed.supported) return;

  const badUnit = applySentenceToOpsGraph(original, parsed, { unit: "°C" }, CONTEXT);
  assert.equal(badUnit.ok, false);
  assert.match(badUnit.error ?? "", /Unit mismatch/i);

  const readOnlyRes = applySentenceToOpsGraph(
    original,
    parsed,
    { thresholdValue: 8.0 },
    { ...CONTEXT, readOnly: true },
  );
  assert.equal(readOnlyRes.ok, false);
  assert.match(readOnlyRes.error ?? "", /Read-only/i);

  // Never silently assume operator or invent missing limit
  const noOpGraph = supportedGraph();
  delete noOpGraph.nodes[2].operator;
  const parsedNoOp = parseOpsGraphToSentence(noOpGraph, CONTEXT);
  assert.equal(parsedNoOp.supported, false);

  const noLimitGraph = supportedGraph();
  delete noLimitGraph.nodes[2].limitValue;
  const parsedNoLimit = parseOpsGraphToSentence(noLimitGraph, CONTEXT);
  assert.equal(parsedNoLimit.supported, false);
});

test("complex graphs (unrecognized node, multiple branches, advisory deferred nodes) are never flattened", () => {
  const withAdvisory = supportedGraph();
  withAdvisory.nodes.push({ id: "n6", kind: "linear_trend", windowS: 120 });
  const res1 = parseOpsGraphToSentence(withAdvisory, CONTEXT);
  assert.equal(res1.supported, false);

  const multiBranch = supportedGraph();
  multiBranch.nodes.push({ id: "n7", kind: "sustained_above", operator: ">", limitValue: 90, durationS: 60 });
  const res2 = parseOpsGraphToSentence(multiBranch, CONTEXT);
  assert.equal(res2.supported, false);
});

test("localized decimals and translated long Tamil/Tanglish text preserve wire format", () => {
  assert.equal(parseLocalDecimal("7,5"), 7.5);
  assert.equal(parseLocalDecimal("7.5"), 7.5);
  assert.equal(parseLocalDecimal("not-a-num"), null);
  assert.equal(formatLocalDecimal(7.5, "de-DE"), "7,5");
  assert.equal(formatLocalDecimal(7.5, "en-IN"), "7.5");

  const longTamil = "PRESS-01 vibration 7.5 mm/s மேலே 5 நிமிடம் தொடர்ந்து இருந்தால் உடனடியாக incident திறந்து shift lead-க்கு தகவல் அனுப்பவும் — production mode மட்டும்";
  const review = reviewVoiceRuleDraft({
    transcript: longTamil,
    language: "ta-IN",
    reviewed: true,
    providerUsed: "sarvam",
    availableSignals: [{ id: "sig-vib-01", label: "vibration", unit: "mm/s" }],
  });
  assert.equal(review.preservedTranscript, longTamil);
  assert.equal(review.canApplyDraft, true);
  assert.equal(review.resolvedSignalId, "sig-vib-01");
  assert.match(review.providerLabel, /sarvam/i);
});

test("voice draft requires explicit review, highlights unresolved signals, and refuses rule creation for questions", () => {
  const unreviewed = reviewVoiceRuleDraft({
    transcript: "If vibration stays above 7.5 mm/s for 5 minutes, open an incident.",
    language: "en-IN",
    reviewed: false,
    providerUsed: "sarvam",
    availableSignals: [{ id: "sig-vib-01", label: "vibration", unit: "mm/s" }],
  });
  assert.equal(unreviewed.canApplyDraft, false);

  const unresolved = reviewVoiceRuleDraft({
    transcript: "If bearing wobble stays high for 5 minutes, open an incident",
    language: "en-IN",
    reviewed: true,
    providerUsed: null,
    availableSignals: [{ id: "sig-vib-01", label: "vibration", unit: "mm/s" }],
  });
  assert.equal(unresolved.canApplyDraft, false);
  assert.ok(unresolved.unresolvedReferences.includes("signal"));
  assert.ok(unresolved.clarifyingQuestions.length > 0);

  const question = reviewVoiceRuleDraft({
    transcript: "Why is Press 01 vibration high right now?",
    language: "en-IN",
    reviewed: true,
    providerUsed: "sarvam",
    availableSignals: [{ id: "sig-vib-01", label: "vibration", unit: "mm/s" }],
  });
  assert.equal(question.isQuestionOnly, true);
  assert.equal(question.canApplyDraft, false);
});

test("timeline distinguishes pre-replay Illustration (4-min spike, 5-min sustained, dropped sample) from Recorded replay", () => {
  const ill = buildRuleTimeline({ durationSeconds: 300, continuityGapSeconds: 10, replay: null });
  assert.equal(ill.kind, "illustration");
  assert.equal(ill.badge, "Illustration");
  assert.equal(ill.events.length, 3);
  assert.equal(ill.events[0].triggered, false);
  assert.equal(ill.events[1].triggered, true);
  assert.equal(ill.events[2].triggered, false);
  assert.match(ill.events[2].resetReason ?? "", /10s/);

  const rep = buildRuleTimeline({
    durationSeconds: 300,
    continuityGapSeconds: 10,
    replay: {
      windowLabel: "2026-12-27T06:00Z to 2026-12-27T14:00Z",
      events: [
        {
          id: "rep-1",
          label: "Recorded excursion",
          durationSeconds: 320,
          triggered: true,
          resetReason: null,
          category: "recorded-window",
        },
      ],
    },
  });
  assert.equal(rep.kind, "recorded-replay");
  assert.equal(rep.badge, "Recorded replay");
});

test("view switch preserves dirty state without submitting, activating, or regenerating Enterprise/Ops drafts", () => {
  const start: RuleViewSession = {
    viewMode: "sentence",
    dirty: true,
    abandonWarning: false,
    submitted: false,
    activated: false,
  };
  const switched = switchRuleView(start, "advanced");
  assert.equal(switched.viewMode, "advanced");
  assert.equal(switched.dirty, true);
  assert.equal(switched.submitted, false);
  assert.equal(switched.activated, false);

  const warned = requestAbandonDraft(switched);
  assert.equal(warned.abandonWarning, true);

  const entWf: EnterpriseSimpleWorkflow = {
    id: "wf-1",
    name: "Press Vibration Guard",
    description: "Guard",
    instruction: "If vibration > 7.5 mm/s for 300s",
    language: "en-IN",
    assetId: "PRESS-01",
    signal: "vibration_mm_s",
    durationSeconds: 300,
    thresholdRef: "7.5 mm/s",
    status: "draft",
    version: "1.0.0",
    requiresApproval: true,
    requiresEngineerLimitApproval: true,
    nodes: [{ id: "a", type: "sensor", extra: 42 }],
    edges: [{ id: "e1", source: "a", target: "b" }],
  };
  const entRes = applySentenceToEnterpriseWorkflow(entWf, { durationSeconds: 360 });
  assert.equal(entRes.ok, true);
  assert.equal(entRes.workflow?.durationSeconds, 360);
  assert.equal(entRes.workflow?.requiresApproval, true);
  assert.equal(entRes.workflow?.nodes[0].extra, 42);
});
