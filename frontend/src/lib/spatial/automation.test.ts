import test from "node:test";
import assert from "node:assert/strict";
import {
  AutomationMutationTracker,
  automationPreviewWrites,
  buildCrossSourceImportProposal,
  buildStateDiagram,
  classifyExecutionEvidence,
  evaluateActionGate,
  isReplayFreshForDraft,
  markDraftEdited,
  shouldMountAutomation,
  traceSimulatorEvent,
  type ActorContext,
  type AutomationRecord,
} from "./automation.ts";

function makeRecord(overrides: Partial<AutomationRecord> = {}): AutomationRecord {
  const source = overrides.source ?? "enterprise-live-monitor";
  const id = overrides.id ?? (source === "enterprise-live-monitor" ? "monitor-press12-vib" : source === "enterprise-workflow" ? "wf-press12-vib" : "pipe-press12-vib");
  const monitoringState = overrides.monitoringState ?? "pending_approval";
  const activeVersion = overrides.activeVersion ?? (monitoringState === "active" ? 2 : null);
  return {
    id,
    name: "Press 12 high vibration guard",
    machine: "Hydraulic Press 12",
    machineId: "press-12",
    owner: "Asha (Line Lead)",
    authorId: "user-author",
    source,
    scopeId: "org-alpha",
    scopeLabel: "Alpha Plant",
    revision: 2,
    draftDigest: "digest-v2",
    kind: monitoringState === "active" ? "deployed-monitor" : "draft",
    monitoringState,
    lastReplay: {
      revision: 2,
      planDigest: "digest-v2",
      passed: true,
      recordedSamples: 120,
      ignoredReadings: 3,
      resetReasons: ["4m brief spike reset", "12s sensor gap reset"],
      scenarios: [
        { name: "brief_spike", triggered: false, resetReason: "Below 300s duration" },
        { name: "sustained_breach", triggered: true },
        { name: "sensor_gap", triggered: false, resetReason: "Gap exceeded 10s" },
      ],
      replayedAt: "2026-12-28T04:00:00Z",
    },
    failedPrerequisite: null,
    nextAction: "Independent review",
    approvedBy: null,
    activeVersion,
    runtime: classifyExecutionEvidence({
      id,
      source,
      monitoringState,
      activeVersion,
      lastEvaluationAt: monitoringState === "active" ? "2026-12-28T04:10:00Z" : null,
      connectedWorker: source === "ops-pipeline" && monitoringState === "active" ? "ops-worker-1" : null,
    }),
    serverReviewError: null,
    hasGraphEditor: true,
    editorHref: source === "ops-pipeline" ? `/ops/pipelines/${id}` : "/agent-studio",
    ...overrides,
  };
}

const reviewerActor: ActorContext = {
  userId: "user-reviewer",
  role: "supervisor",
  permissions: ["workflows:approve", "ops:review"],
  sessionValid: true,
  scopeId: "org-alpha",
};

test("two different reviewers pass approval gate; self-approval is denied", () => {
  const record = makeRecord();

  const ok = evaluateActionGate({
    record,
    targetSource: "enterprise-live-monitor",
    action: "approve",
    actor: reviewerActor,
    expectedRevision: 2,
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.code, "ok");

  const selfAttempt = evaluateActionGate({
    record,
    targetSource: "enterprise-live-monitor",
    action: "approve",
    actor: { ...reviewerActor, userId: "user-author" },
    expectedRevision: 2,
  });
  assert.equal(selfAttempt.allowed, false);
  assert.equal(selfAttempt.code, "self-approval-denied");
});

test("separate approval and activation gates are enforced", () => {
  const pending = makeRecord({ monitoringState: "pending_approval", approvedBy: null });
  const prematureActivate = evaluateActionGate({
    record: pending,
    targetSource: "enterprise-live-monitor",
    action: "activate",
    actor: reviewerActor,
    expectedRevision: 2,
  });
  assert.equal(prematureActivate.allowed, false);
  assert.equal(prematureActivate.code, "invalid-state");

  const approved = makeRecord({ monitoringState: "approved", approvedBy: "user-reviewer" });
  const readyActivate = evaluateActionGate({
    record: approved,
    targetSource: "enterprise-live-monitor",
    action: "activate",
    actor: reviewerActor,
    expectedRevision: 2,
  });
  assert.equal(readyActivate.allowed, true);
});

test("editing a draft invalidates local ready-to-approve state and blocks stale replay", () => {
  const record = makeRecord({ monitoringState: "pending_approval" });
  assert.equal(isReplayFreshForDraft(record), true);

  const edited = markDraftEdited(record, "digest-v2-edited");
  assert.equal(edited.monitoringState, "draft");
  assert.equal(edited.approvedBy, null);
  assert.equal(isReplayFreshForDraft(edited), false);

  const gate = evaluateActionGate({
    record: { ...edited, monitoringState: "pending_approval" },
    targetSource: "enterprise-live-monitor",
    action: "approve",
    actor: reviewerActor,
    expectedRevision: 2,
  });
  assert.equal(gate.allowed, false);
  assert.equal(gate.code, "stale-replay");
});

test("simultaneous edits trigger revision conflict and expired permission is blocked", () => {
  const record = makeRecord({ revision: 3 });

  const conflict = evaluateActionGate({
    record,
    targetSource: "enterprise-live-monitor",
    action: "approve",
    actor: reviewerActor,
    expectedRevision: 2,
  });
  assert.equal(conflict.allowed, false);
  assert.equal(conflict.code, "revision-conflict");

  const expired = evaluateActionGate({
    record,
    targetSource: "enterprise-live-monitor",
    action: "approve",
    actor: { ...reviewerActor, sessionValid: false },
    expectedRevision: 3,
  });
  assert.equal(expired.allowed, false);
  assert.equal(expired.code, "permission-expired");
});

test("rollback and pause preserve native engine semantics and never cross engines", () => {
  const monitor = makeRecord({ source: "enterprise-live-monitor", monitoringState: "active" });
  const monitorRollback = evaluateActionGate({
    record: monitor,
    targetSource: "enterprise-live-monitor",
    action: "rollback",
    actor: reviewerActor,
    expectedRevision: 2,
  });
  assert.equal(monitorRollback.allowed, false);
  assert.equal(monitorRollback.code, "unsupported-operation");

  const crossEngine = evaluateActionGate({
    record: monitor,
    targetSource: "ops-pipeline",
    action: "pause",
    actor: reviewerActor,
    expectedRevision: 2,
  });
  assert.equal(crossEngine.allowed, false);
  assert.equal(crossEngine.code, "cross-engine-blocked");
});

test("network interruption supports safe retry and ambiguous response forces refresh", () => {
  const tracker = new AutomationMutationTracker();
  const first = tracker.begin("ops-pipeline", "pipe-1", "approve", 4);
  assert.equal(first.allowed, true);

  // Duplicate click while in flight is blocked
  const dup = tracker.begin("ops-pipeline", "pipe-1", "approve", 4);
  assert.equal(dup.allowed, false);

  // Clean network failure allows safe retry with same idempotency key
  tracker.markFailed(first.attempt.key, "ECONNRESET");
  const retry = tracker.begin("ops-pipeline", "pipe-1", "approve", 4);
  assert.equal(retry.allowed, true);
  assert.equal(retry.attempt.attempts, 2);

  // Ambiguous timeout requires refreshing native record before retrying
  tracker.markAmbiguous(retry.attempt.key, "HTTP 504 timeout");
  const blocked = tracker.begin("ops-pipeline", "pipe-1", "approve", 4);
  assert.equal(blocked.allowed, false);

  tracker.clearAfterRefresh(retry.attempt.key);
  const afterRefresh = tracker.begin("ops-pipeline", "pipe-1", "approve", 4);
  assert.equal(afterRefresh.allowed, true);
});

test("simulator event traces to active monitor-* deployment and excludes wf-* from live.py loop", () => {
  const liveMonitor = makeRecord({
    id: "monitor-press12-vib",
    source: "enterprise-live-monitor",
    monitoringState: "active",
    activeVersion: 2,
  });
  const studioWorkflow = makeRecord({
    id: "wf-press12-vib",
    source: "enterprise-workflow",
    monitoringState: "active",
    activeVersion: 1,
  });
  const opsPipeline = makeRecord({
    id: "pipe-press12-vib",
    source: "ops-pipeline",
    monitoringState: "active",
    activeVersion: 3,
  });

  assert.equal(liveMonitor.runtime.status, "execution-confirmed");
  assert.equal(studioWorkflow.runtime.status, "not-in-live-loop");
  assert.equal(opsPipeline.runtime.status, "execution-confirmed");

  const entMonitorTrace = traceSimulatorEvent(
    { eventId: "sim-1", source: "enterprise-live-monitor", machineId: "press-12" },
    [liveMonitor, studioWorkflow, opsPipeline],
  );
  assert.equal(entMonitorTrace.length, 1);
  assert.equal(entMonitorTrace[0].matched, true);
  assert.equal(entMonitorTrace[0].deploymentId, "monitor-press12-vib");

  const wfTrace = traceSimulatorEvent(
    { eventId: "sim-2", source: "enterprise-workflow", machineId: "press-12" },
    [liveMonitor, studioWorkflow, opsPipeline],
  );
  assert.equal(wfTrace.length, 1);
  assert.equal(wfTrace[0].matched, false);
});

test("cross-source import is strictly proposal-only and preview toggle performs zero writes", () => {
  const record = makeRecord({ source: "ops-pipeline", revision: 5 });
  const unmapped = buildCrossSourceImportProposal({
    record,
    targetSystem: "enterprise-live-monitor",
    verifiedAssetMappingId: null,
  });
  assert.equal(unmapped.proposalOnly, true);
  assert.equal(unmapped.automated, false);
  assert.equal(unmapped.readyForProposal, false);

  const mapped = buildCrossSourceImportProposal({
    record,
    targetSystem: "enterprise-live-monitor",
    verifiedAssetMappingId: "map-press12-v1",
  });
  assert.equal(mapped.readyForProposal, true);
  assert.equal(mapped.nativeApprovalRequired, true);

  assert.equal(shouldMountAutomation("/ops/pipelines", "classic"), false);
  assert.equal(shouldMountAutomation("/ops/pipelines", "preview"), true);
  assert.equal(shouldMountAutomation("/agent-studio", "preview"), true);
  assert.deepEqual(automationPreviewWrites(), []);
  assert.ok(buildStateDiagram("enterprise-workflow", "active").some((s) => s.current));
});
