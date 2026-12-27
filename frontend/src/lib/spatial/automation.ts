/**
 * Phase 12 — Preserve both advanced automation systems and approval gates.
 *
 * Keeps Enterprise Live Monitors (`monitor-*`), Enterprise Workflows (`wf-*`),
 * and Operations Pipelines (`/v1/ops/pipelines`) strictly separated with
 * source-accurate state diagrams, two-person review gates, revision conflict
 * handling, idempotent single-mutation guards, and honest runtime evidence.
 */

import type { PreviewPreference } from "./preview";

export type AutomationSource =
  | "enterprise-live-monitor"
  | "enterprise-workflow"
  | "ops-pipeline";

export type AutomationKind =
  | "recommendation"
  | "draft"
  | "deployed-monitor";

export type MonitoringState =
  | "draft"
  | "needs_clarification"
  | "blocked"
  | "replayed"
  | "pending_approval"
  | "approved"
  | "active"
  | "paused"
  | "rejected"
  | "rolled_back";

export type ExecutionEvidenceStatus =
  | "execution-confirmed"
  | "configuration-accepted"
  | "not-in-live-loop"
  | "unobserved";

export interface ReplayScenarioSummary {
  name: "brief_spike" | "sustained_breach" | "sensor_gap" | string;
  triggered: boolean;
  resetReason?: string | null;
}

export interface ReplayEvidence {
  revision: number;
  planDigest?: string | null;
  passed: boolean;
  recordedSamples: number;
  ignoredReadings: number;
  resetReasons: string[];
  scenarios: ReplayScenarioSummary[];
  replayedAt: string | null;
}

export interface RuntimeEvidence {
  activeVersion: number | null;
  lastEvaluationAt: string | null;
  sourceTime: string | null;
  pendingTimerSeconds: number | null;
  connectedWorker: string | null;
  incidentId: string | null;
  ticketId: string | null;
  inLiveMonitorLoop: boolean;
  status: ExecutionEvidenceStatus;
  explanation: string;
}

export interface AutomationRecord {
  id: string;
  name: string;
  machine: string;
  machineId: string | null;
  owner: string;
  authorId: string;
  source: AutomationSource;
  scopeId: string;
  scopeLabel: string;
  revision: number;
  draftDigest: string;
  kind: AutomationKind;
  monitoringState: MonitoringState;
  lastReplay: ReplayEvidence | null;
  failedPrerequisite: string | null;
  nextAction: string;
  approvedBy: string | null;
  activeVersion: number | null;
  runtime: RuntimeEvidence;
  serverReviewError: string | null;
  hasGraphEditor: boolean;
  editorHref: string;
}

export interface StateDiagramStep {
  state: MonitoringState;
  label: string;
  reached: boolean;
  current: boolean;
  note?: string;
}

export interface ActorContext {
  userId: string;
  role: string;
  permissions: string[];
  sessionValid: boolean;
  scopeId: string;
}

export interface GateCheckResult {
  allowed: boolean;
  code:
    | "ok"
    | "self-approval-denied"
    | "permission-denied"
    | "permission-expired"
    | "scope-mismatch"
    | "stale-replay"
    | "revision-conflict"
    | "invalid-state"
    | "unsupported-operation"
    | "cross-engine-blocked";
  reason: string;
}

export type AutomationMutationAction =
  | "approve"
  | "activate"
  | "pause"
  | "rollback";

export interface MutationAttempt {
  key: string;
  recordId: string;
  source: AutomationSource;
  action: AutomationMutationAction;
  expectedRevision: number;
  status: "in-flight" | "succeeded" | "failed" | "ambiguous-needs-refresh";
  attempts: number;
  lastError: string | null;
}

export interface CrossSourceImportProposal {
  sourceSystem: AutomationSource;
  targetSystem: AutomationSource;
  sourceRecordId: string;
  sourceRevision: number;
  verifiedAssetMappingId: string | null;
  nativeApprovalRequired: true;
  proposalOnly: true;
  automated: false;
  readyForProposal: boolean;
  missingRequirements: string[];
}

export interface SimulatorEventTrace {
  eventId: string;
  source: AutomationSource;
  deploymentId: string;
  matched: boolean;
  reason: string;
}

const AUTOMATION_PATHS = new Set(["/ops/pipelines", "/agent-studio", "/agent"]);

export function shouldMountAutomation(
  pathname: string,
  preference: PreviewPreference,
): boolean {
  if (preference !== "preview") return false;
  const clean = pathname.replace(/\/+$/, "") || "/";
  return AUTOMATION_PATHS.has(clean);
}

/**
 * Preview toggle itself must never execute side-effecting writes or start monitors.
 */
export function automationPreviewWrites(): readonly string[] {
  return [];
}

/**
 * Classify whether a workflow actually runs inside backend/app/enterprise/live.py's
 * active monitor loop (`Workflow.status == "active"` AND `Workflow.id.startswith("monitor-")`).
 */
export function classifyExecutionEvidence(input: {
  id: string;
  source: AutomationSource;
  monitoringState: MonitoringState;
  activeVersion: number | null;
  lastEvaluationAt?: string | null;
  sourceTime?: string | null;
  pendingTimerSeconds?: number | null;
  connectedWorker?: string | null;
  incidentId?: string | null;
  ticketId?: string | null;
}): RuntimeEvidence {
  const base = {
    activeVersion: input.activeVersion,
    lastEvaluationAt: input.lastEvaluationAt ?? null,
    sourceTime: input.sourceTime ?? null,
    pendingTimerSeconds: input.pendingTimerSeconds ?? null,
    connectedWorker: input.connectedWorker ?? null,
    incidentId: input.incidentId ?? null,
    ticketId: input.ticketId ?? null,
  };

  if (input.source === "enterprise-workflow") {
    const isMonitorId = input.id.startsWith("monitor-");
    if (!isMonitorId && input.monitoringState === "active") {
      return {
        ...base,
        inLiveMonitorLoop: false,
        status: "not-in-live-loop",
        explanation:
          "Configuration accepted in Enterprise Workflows, but live.py only evaluates active monitor-* rules. Execution is not confirmed in the live monitor loop.",
      };
    }
    return {
      ...base,
      inLiveMonitorLoop: false,
      status: input.monitoringState === "active" ? "configuration-accepted" : "unobserved",
      explanation:
        input.monitoringState === "active"
          ? "Configuration accepted; no live worker evaluation trace is exposed."
          : "Not active; no runtime execution.",
    };
  }

  if (input.source === "enterprise-live-monitor") {
    const inLoop = input.id.startsWith("monitor-") && input.monitoringState === "active";
    if (inLoop && (input.lastEvaluationAt || input.sourceTime || input.incidentId)) {
      return {
        ...base,
        inLiveMonitorLoop: true,
        status: "execution-confirmed",
        explanation: "Active monitor-* rule with observed live evaluation evidence.",
      };
    }
    if (inLoop) {
      return {
        ...base,
        inLiveMonitorLoop: true,
        status: "configuration-accepted",
        explanation:
          "Active monitor-* rule accepted in live loop, awaiting confirmed evaluation sample.",
      };
    }
    return {
      ...base,
      inLiveMonitorLoop: false,
      status: "unobserved",
      explanation: "Monitor is not active in the live loop.",
    };
  }

  // ops-pipeline
  if (input.monitoringState === "active") {
    if (input.connectedWorker && input.lastEvaluationAt) {
      return {
        ...base,
        inLiveMonitorLoop: true,
        status: "execution-confirmed",
        explanation: "Operations worker evaluation confirmed on active revision.",
      };
    }
    return {
      ...base,
      inLiveMonitorLoop: false,
      status: "configuration-accepted",
      explanation:
        "Operations revision activated; worker evaluation trace not yet observed.",
    };
  }

  return {
    ...base,
    inLiveMonitorLoop: false,
    status: "unobserved",
    explanation: "Operations proposal is not active.",
  };
}

export function isReplayFreshForDraft(
  record: Pick<AutomationRecord, "revision" | "draftDigest" | "lastReplay">,
): boolean {
  if (!record.lastReplay) return false;
  if (!record.lastReplay.passed) return false;
  if (record.lastReplay.revision !== record.revision) return false;
  if (
    record.lastReplay.planDigest &&
    record.lastReplay.planDigest !== record.draftDigest
  ) {
    return false;
  }
  return true;
}

/**
 * Editing a draft immediately invalidates local ready-to-approve state
 * and increments the local draft digest so stale replays cannot pass review.
 */
export function markDraftEdited(
  record: AutomationRecord,
  newDraftDigest: string,
): AutomationRecord {
  const nextState: MonitoringState =
    record.monitoringState === "pending_approval" ||
    record.monitoringState === "replayed" ||
    record.monitoringState === "approved"
      ? "draft"
      : record.monitoringState;

  return {
    ...record,
    draftDigest: newDraftDigest,
    monitoringState: nextState,
    approvedBy: null,
    failedPrerequisite: "Draft changed after last replay. Re-run replay before review.",
    nextAction: "Run replay on updated draft",
  };
}

export function buildStateDiagram(
  source: AutomationSource,
  current: MonitoringState,
): StateDiagramStep[] {
  const sequences: Record<AutomationSource, { state: MonitoringState; label: string; note?: string }[]> = {
    "enterprise-live-monitor": [
      { state: "draft", label: "Draft" },
      { state: "pending_approval", label: "Replayed · Awaiting Review" },
      { state: "approved", label: "Approved" },
      { state: "active", label: "Active (live.py loop)" },
      { state: "paused", label: "Paused" },
    ],
    "enterprise-workflow": [
      { state: "draft", label: "Draft" },
      { state: "pending_approval", label: "Simulated · Awaiting Review" },
      { state: "approved", label: "Approved" },
      {
        state: "active",
        label: "Active (Config Only)",
        note: "Not evaluated by live.py monitor-* loop",
      },
      { state: "rolled_back", label: "Rolled Back" },
    ],
    "ops-pipeline": [
      { state: "draft", label: "Draft Proposal" },
      { state: "replayed", label: "Historical Replay" },
      { state: "pending_approval", label: "Two-Person Review" },
      { state: "approved", label: "Approved" },
      { state: "active", label: "Activated" },
      { state: "paused", label: "Paused / Rolled Back" },
    ],
  };

  const steps = sequences[source];
  const currentIdx = steps.findIndex((s) => s.state === current);
  return steps.map((step, idx) => ({
    ...step,
    current: step.state === current,
    reached: currentIdx >= 0 ? idx <= currentIdx : idx === 0,
  }));
}

export function evaluateActionGate(input: {
  record: AutomationRecord;
  targetSource: AutomationSource;
  action: AutomationMutationAction;
  actor: ActorContext;
  expectedRevision: number;
}): GateCheckResult {
  const { record, targetSource, action, actor, expectedRevision } = input;

  if (record.source !== targetSource) {
    return {
      allowed: false,
      code: "cross-engine-blocked",
      reason: `Action targets ${targetSource} but record belongs to ${record.source}. Cross-engine mutations are forbidden.`,
    };
  }

  if (!actor.sessionValid) {
    return {
      allowed: false,
      code: "permission-expired",
      reason: "Session or permission expired. Re-authenticate before mutating.",
    };
  }

  if (actor.scopeId !== record.scopeId) {
    return {
      allowed: false,
      code: "scope-mismatch",
      reason: "Active organization or site scope does not match this record.",
    };
  }

  if (expectedRevision !== record.revision) {
    return {
      allowed: false,
      code: "revision-conflict",
      reason: `Simultaneous edit detected: expected revision ${expectedRevision}, server is at revision ${record.revision}. Refresh before retrying.`,
    };
  }

  const canApprove =
    record.source === "ops-pipeline"
      ? actor.permissions.includes("ops:review") ||
        actor.role === "engineer" ||
        actor.role === "supervisor" ||
        actor.role === "plant_admin"
      : actor.permissions.includes("workflows:approve");

  if (!canApprove) {
    return {
      allowed: false,
      code: "permission-denied",
      reason: "Your role does not have approval/activation permission for this source.",
    };
  }

  if (action === "approve") {
    if (actor.userId === record.authorId) {
      return {
        allowed: false,
        code: "self-approval-denied",
        reason: "Two-person review required: the reviewer must be different from the author.",
      };
    }
    if (!isReplayFreshForDraft(record)) {
      return {
        allowed: false,
        code: "stale-replay",
        reason: "Replay is missing, failed, or stale for the current draft revision.",
      };
    }
    if (
      record.monitoringState !== "pending_approval" &&
      record.monitoringState !== "replayed"
    ) {
      return {
        allowed: false,
        code: "invalid-state",
        reason: `Record in state "${record.monitoringState}" is not awaiting approval.`,
      };
    }
    return { allowed: true, code: "ok", reason: "Independent reviewer gate satisfied." };
  }

  if (action === "activate") {
    if (record.monitoringState !== "approved" || !record.approvedBy) {
      return {
        allowed: false,
        code: "invalid-state",
        reason: "Separate approval is required before activation.",
      };
    }
    if (!isReplayFreshForDraft(record)) {
      return {
        allowed: false,
        code: "stale-replay",
        reason: "Replay does not match the approved draft revision.",
      };
    }
    return { allowed: true, code: "ok", reason: "Approved revision ready for activation." };
  }

  if (action === "pause") {
    if (record.monitoringState !== "active") {
      return {
        allowed: false,
        code: "invalid-state",
        reason: "Only an active monitor or pipeline can be paused.",
      };
    }
    if (record.source === "enterprise-workflow") {
      return {
        allowed: false,
        code: "unsupported-operation",
        reason: "Enterprise workflows use version rollback; live pause applies only to monitor-* rules.",
      };
    }
    return { allowed: true, code: "ok", reason: "Pause permitted on native engine." };
  }

  if (action === "rollback") {
    if (record.source === "enterprise-live-monitor") {
      return {
        allowed: false,
        code: "unsupported-operation",
        reason: "Live monitors use immutable replayed versions and cannot roll back in place.",
      };
    }
    return { allowed: true, code: "ok", reason: "Rollback permitted on native engine." };
  }

  return { allowed: false, code: "invalid-state", reason: "Unsupported action." };
}

/**
 * Tracks single-flight idempotency and ambiguous-response recovery for
 * automation mutations. Guarantees one intentional action issues one request
 * and prevents duplicate writes after network interruption.
 */
export class AutomationMutationTracker {
  private attempts = new Map<string, MutationAttempt>();

  makeKey(
    source: AutomationSource,
    recordId: string,
    action: AutomationMutationAction,
    expectedRevision: number,
  ): string {
    return `${source}:${recordId}:${action}:r${expectedRevision}`;
  }

  begin(
    source: AutomationSource,
    recordId: string,
    action: AutomationMutationAction,
    expectedRevision: number,
  ): { allowed: boolean; attempt: MutationAttempt; reason?: string } {
    const key = this.makeKey(source, recordId, action, expectedRevision);
    const existing = this.attempts.get(key);
    if (existing) {
      if (existing.status === "in-flight") {
        return {
          allowed: false,
          attempt: existing,
          reason: "Request already in flight for this exact revision.",
        };
      }
      if (existing.status === "succeeded") {
        return {
          allowed: false,
          attempt: existing,
          reason: "Action already succeeded for this revision.",
        };
      }
      if (existing.status === "ambiguous-needs-refresh") {
        return {
          allowed: false,
          attempt: existing,
          reason: "Previous response was ambiguous. Refresh the native record before retrying.",
        };
      }
      // status === "failed" -> safe retry with same idempotency key
      const retried: MutationAttempt = {
        ...existing,
        status: "in-flight",
        attempts: existing.attempts + 1,
        lastError: null,
      };
      this.attempts.set(key, retried);
      return { allowed: true, attempt: retried };
    }

    const fresh: MutationAttempt = {
      key,
      recordId,
      source,
      action,
      expectedRevision,
      status: "in-flight",
      attempts: 1,
      lastError: null,
    };
    this.attempts.set(key, fresh);
    return { allowed: true, attempt: fresh };
  }

  markSucceeded(key: string): void {
    const existing = this.attempts.get(key);
    if (existing) {
      this.attempts.set(key, { ...existing, status: "succeeded", lastError: null });
    }
  }

  markFailed(key: string, error: string): void {
    const existing = this.attempts.get(key);
    if (existing) {
      this.attempts.set(key, { ...existing, status: "failed", lastError: error });
    }
  }

  markAmbiguous(key: string, error: string): void {
    const existing = this.attempts.get(key);
    if (existing) {
      this.attempts.set(key, {
        ...existing,
        status: "ambiguous-needs-refresh",
        lastError: error,
      });
    }
  }

  clearAfterRefresh(key: string): void {
    this.attempts.delete(key);
  }

  get(key: string): MutationAttempt | undefined {
    return this.attempts.get(key);
  }
}

/**
 * Trace a simulator event to at most one deployment in its own source system.
 * Confirms Enterprise wf-* workflows never trigger in live.py's monitor-* loop.
 */
export function traceSimulatorEvent(
  event: {
    eventId: string;
    source: AutomationSource;
    machineId: string;
  },
  records: AutomationRecord[],
): SimulatorEventTrace[] {
  return records
    .filter((r) => r.source === event.source && r.machineId === event.machineId)
    .map((r) => {
      if (r.monitoringState !== "active") {
        return {
          eventId: event.eventId,
          source: r.source,
          deploymentId: r.id,
          matched: false,
          reason: `Deployment ${r.id} is ${r.monitoringState}, not active.`,
        };
      }
      if (!r.runtime.inLiveMonitorLoop) {
        return {
          eventId: event.eventId,
          source: r.source,
          deploymentId: r.id,
          matched: false,
          reason: r.runtime.explanation,
        };
      }
      return {
        eventId: event.eventId,
        source: r.source,
        deploymentId: r.id,
        matched: true,
        reason: `Matched active ${r.source} deployment ${r.id} (rev ${r.activeVersion ?? r.revision}).`,
      };
    });
}

/**
 * Proposal-only cross-source import descriptor.
 * Never executes or automates an import; documents required mapping + native approval.
 */
export function buildCrossSourceImportProposal(input: {
  record: AutomationRecord;
  targetSystem: AutomationSource;
  verifiedAssetMappingId: string | null;
}): CrossSourceImportProposal {
  const missing: string[] = [];
  if (input.record.source === input.targetSystem) {
    missing.push("Source and target systems are identical.");
  }
  if (!input.verifiedAssetMappingId) {
    missing.push("Verified cross-source asset and signal mapping is required.");
  }
  if (!input.record.revision || input.record.revision < 1) {
    missing.push("Original source revision must be recorded.");
  }
  return {
    sourceSystem: input.record.source,
    targetSystem: input.targetSystem,
    sourceRecordId: input.record.id,
    sourceRevision: input.record.revision,
    verifiedAssetMappingId: input.verifiedAssetMappingId,
    nativeApprovalRequired: true,
    proposalOnly: true,
    automated: false,
    readyForProposal: missing.length === 0,
    missingRequirements: missing,
  };
}
