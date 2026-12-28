/**
 * Phase 13 — Unify incident presentation while preserving records.
 *
 * Keeps Enterprise (/v1/enterprise/incidents) and Operations (/v1/incidents)
 * records strictly separate (never merging IDs by title, asset, or time),
 * enforces role/technician-only closure checks, protects ERP drafts from
 * timeout misattribution, and clears audio/dialogs/links on scope switches.
 */

import type { PreviewPreference } from "./preview";

export type IncidentSource = "enterprise" | "ops" | "studio-process";

export type IncidentLifecycleState =
  | "open"
  | "acknowledged"
  | "accepted"
  | "resolved"
  | "closed";

export type IncidentSeverity = "critical" | "high" | "medium" | "low";

export type ErpTicketState =
  | "none"
  | "sap-draft"
  | "queued"
  | "sent"
  | "synced"
  | "uncertain-timeout"
  | "failed";

export interface CapabilityEntry {
  source: IncidentSource;
  acknowledgement: boolean;
  ownership: boolean;
  diagnosis: boolean;
  notes: boolean;
  closure: boolean;
  technicianOnlyClosure: boolean;
  erp: "sap-draft-only" | "mock-erp-outbox" | "none";
  alertPlayback: boolean;
}

export const INCIDENT_CAPABILITY_MATRIX: Record<IncidentSource, CapabilityEntry> = {
  enterprise: {
    source: "enterprise",
    acknowledgement: true,
    ownership: true,
    diagnosis: true,
    notes: true,
    closure: true,
    technicianOnlyClosure: false,
    erp: "sap-draft-only",
    alertPlayback: true,
  },
  ops: {
    source: "ops",
    acknowledgement: true,
    ownership: true,
    diagnosis: true,
    notes: true,
    closure: true,
    technicianOnlyClosure: true,
    erp: "mock-erp-outbox",
    alertPlayback: true,
  },
  "studio-process": {
    source: "studio-process",
    acknowledgement: true,
    ownership: false,
    diagnosis: true,
    notes: true,
    closure: true,
    technicianOnlyClosure: false,
    erp: "none",
    alertPlayback: true,
  },
};

export interface IncidentFact {
  kind: "observed";
  label: string;
  value: string;
  recordedAt: string;
}

export interface IncidentAdvisory {
  kind: "advisory-prediction" | "suggested-explanation";
  text: string;
  sourceLabel: string;
}

export interface UnifiedIncidentRecord {
  /** Exact source-native ID; never merged across sources. */
  id: string;
  source: IncidentSource;
  scopeId: string;
  revision: number;
  title: string;
  whatHappened: string;
  assetId: string;
  assetName: string;
  assetOnline: boolean;
  lineOrArea: string;
  evidenceTime: string;
  updatedAt: string;
  freshness: "fresh" | "stale" | "offline-evidence";
  severity: IncidentSeverity;
  lifecycleState: IncidentLifecycleState;
  ownerId: string | null;
  ownerLabel: string | null;
  technicianOnlyClose: boolean;
  observedFacts: IncidentFact[];
  advisories: IncidentAdvisory[];
  supportingLessonIds: string[];
  findings: string | null;
  erpTicketState: ErpTicketState;
  erpTicketRef: string | null;
  traceHref: string | null;
  deepLinkHref: string;
  isDemoFixture: boolean;
}

export interface IncidentActor {
  userId: string;
  role: "operator" | "technician" | "supervisor" | "engineer" | "plant_admin";
  scopeId: string;
  authorized: boolean;
}

export type IncidentActionType =
  | "acknowledge"
  | "assign"
  | "accept"
  | "resolve"
  | "close"
  | "send-erp";

export interface IncidentActionDecision {
  allowed: boolean;
  code:
    | "ok"
    | "unauthorized"
    | "scope-mismatch"
    | "technician-only-closure-denied"
    | "sap-draft-cannot-auto-send"
    | "read-only-snapshot"
    | "stale-revision"
    | "duplicate-in-flight";
  reason: string;
}

export interface IncidentQueueFilters {
  statuses?: IncidentLifecycleState[];
  unassignedOnly?: boolean;
  awaitingAckOnly?: boolean;
  urgentOnly?: boolean;
  machineQuery?: string;
  ownerId?: string;
}

export interface IncidentViewSession {
  scopeId: string;
  records: UnifiedIncidentRecord[];
  readOnlySnapshot: boolean;
  snapshotCapturedAt: string | null;
  writesDisabled: boolean;
  activeDeepLink: string | null;
  audioPlaying: boolean;
  openDialog: string | null;
}

const INCIDENT_PATHS = new Set([
  "/incidents",
  "/operations",
  "/process",
  "/process-twin",
]);

export function shouldMountIncidentPreview(
  pathname: string,
  preference: PreviewPreference,
): boolean {
  if (preference !== "preview") return false;
  const clean = pathname.replace(/\/+$/, "") || "/";
  return INCIDENT_PATHS.has(clean) || clean.startsWith("/incidents/");
}

export function formatIncidentFirstLine(record: UnifiedIncidentRecord): string {
  const owner = record.ownerLabel ?? "Unassigned";
  const assetState = record.assetOnline ? "" : " (asset offline)";
  return `${record.whatHappened} at ${record.assetName}${assetState} (${record.lineOrArea}) · ${record.evidenceTime} · Owner: ${owner}`;
}

function severityRank(s: IncidentSeverity): number {
  switch (s) {
    case "critical":
      return 0;
    case "high":
      return 1;
    case "medium":
      return 2;
    case "low":
      return 3;
  }
}

function queueBucket(r: UnifiedIncidentRecord): number {
  const unresolved = r.lifecycleState !== "resolved" && r.lifecycleState !== "closed";
  if (unresolved && (r.severity === "critical" || r.severity === "high")) return 0; // urgent unresolved first
  if (r.lifecycleState === "open") return 1; // awaiting acknowledgement
  if (unresolved && !r.ownerId) return 2; // unassigned
  return 3; // recently updated
}

/**
 * Queue ordering: urgent unresolved first, then awaiting acknowledgement,
 * then unassigned, then recently updated.
 * Never merges records across sources even if title, asset, and timestamp match.
 */
export function sortIncidentQueue(
  items: readonly UnifiedIncidentRecord[],
): UnifiedIncidentRecord[] {
  // Deduplicate strictly by (source, id) — never by title, asset, or time proximity.
  const seen = new Set<string>();
  const unique: UnifiedIncidentRecord[] = [];
  for (const item of items) {
    const key = `${item.source}::${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique.sort((a, b) => {
    const bucketDiff = queueBucket(a) - queueBucket(b);
    if (bucketDiff !== 0) return bucketDiff;
    const sevDiff = severityRank(a.severity) - severityRank(b.severity);
    if (sevDiff !== 0) return sevDiff;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

/**
 * Filters incidents; an incident matching multiple criteria appears at most once.
 */
export function filterIncidentQueue(
  items: readonly UnifiedIncidentRecord[],
  filters: IncidentQueueFilters,
): UnifiedIncidentRecord[] {
  const sorted = sortIncidentQueue(items);
  return sorted.filter((item) => {
    if (filters.statuses && filters.statuses.length > 0) {
      if (!filters.statuses.includes(item.lifecycleState)) return false;
    }
    if (filters.unassignedOnly && item.ownerId !== null) return false;
    if (filters.awaitingAckOnly && item.lifecycleState !== "open") return false;
    if (
      filters.urgentOnly &&
      !(
        (item.severity === "critical" || item.severity === "high") &&
        item.lifecycleState !== "resolved" &&
        item.lifecycleState !== "closed"
      )
    ) {
      return false;
    }
    if (filters.ownerId && item.ownerId !== filters.ownerId) return false;
    if (filters.machineQuery && filters.machineQuery.trim().length > 0) {
      const q = filters.machineQuery.trim().toLowerCase();
      if (
        !item.assetName.toLowerCase().includes(q) &&
        !item.assetId.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Enforce role checks, technician-only closure, SAP draft preservation,
 * and read-only snapshot protection.
 */
export function canPerformIncidentAction(input: {
  record: UnifiedIncidentRecord;
  action: IncidentActionType;
  actor: IncidentActor;
  expectedRevision: number;
  readOnlySnapshot?: boolean;
}): IncidentActionDecision {
  const { record, action, actor, expectedRevision, readOnlySnapshot } = input;

  if (!actor.authorized) {
    return {
      allowed: false,
      code: "unauthorized",
      reason: "User is not authorized for this incident source.",
    };
  }
  if (actor.scopeId !== record.scopeId) {
    return {
      allowed: false,
      code: "scope-mismatch",
      reason: "Active scope does not match the incident record.",
    };
  }
  if (readOnlySnapshot) {
    return {
      allowed: false,
      code: "read-only-snapshot",
      reason: "Source refresh failed; writes are disabled on this read-only snapshot.",
    };
  }
  if (expectedRevision !== record.revision) {
    return {
      allowed: false,
      code: "stale-revision",
      reason: `Stale incident revision: expected ${expectedRevision}, current is ${record.revision}.`,
    };
  }
  if (
    action === "close" &&
    record.technicianOnlyClose &&
    actor.role === "operator"
  ) {
    return {
      allowed: false,
      code: "technician-only-closure-denied",
      reason: "Operators cannot close a technician-only incident record.",
    };
  }
  if (action === "send-erp" && record.erpTicketState === "sap-draft") {
    return {
      allowed: false,
      code: "sap-draft-cannot-auto-send",
      reason: "SAP drafts are never automatically converted into dispatched ERP tickets.",
    };
  }
  return { allowed: true, code: "ok", reason: "Action permitted." };
}

/**
 * Ensures one action produces exactly one request and never infers ERP success
 * from an HTTP timeout.
 */
export class IncidentActionGuard {
  private inflight = new Set<string>();
  private completed = new Set<string>();

  keyFor(
    source: IncidentSource,
    incidentId: string,
    action: IncidentActionType,
    revision: number,
  ): string {
    return `${source}:${incidentId}:${action}:r${revision}`;
  }

  acquire(
    source: IncidentSource,
    incidentId: string,
    action: IncidentActionType,
    revision: number,
  ): { ok: boolean; key: string; reason?: string } {
    const key = this.keyFor(source, incidentId, action, revision);
    if (this.inflight.has(key)) {
      return { ok: false, key, reason: "Duplicate submission while request is in flight." };
    }
    if (this.completed.has(key)) {
      return { ok: false, key, reason: "Action already submitted for this revision." };
    }
    this.inflight.add(key);
    return { ok: true, key };
  }

  finish(key: string, outcome: "succeeded" | "failed" | "timeout"): ErpTicketState | null {
    this.inflight.delete(key);
    if (outcome === "succeeded") {
      this.completed.add(key);
      return null;
    }
    if (outcome === "timeout") {
      // Never infer ERP ticket success from an HTTP timeout.
      return "uncertain-timeout";
    }
    return null;
  }
}

/**
 * On source failure: retain a clearly timestamped read-only snapshot if still authorized,
 * disable uncertain writes, and NEVER substitute demo fixtures for live data.
 */
export function handleSourceFailure(
  session: IncidentViewSession,
  stillAuthorized: boolean,
  failedAt: string,
): IncidentViewSession {
  if (!stillAuthorized) {
    return {
      ...session,
      records: [],
      readOnlySnapshot: false,
      snapshotCapturedAt: null,
      writesDisabled: true,
      activeDeepLink: null,
      audioPlaying: false,
      openDialog: null,
    };
  }
  const liveOnly = session.records.filter((r) => !r.isDemoFixture);
  return {
    ...session,
    records: liveOnly,
    readOnlySnapshot: true,
    snapshotCapturedAt: failedAt,
    writesDisabled: true,
  };
}

/**
 * Immediately revoke deep links, clear audio, close dialogs, and drop records
 * when switching account or scope.
 */
export function resetSessionOnScopeSwitch(
  nextScopeId: string,
): IncidentViewSession {
  return {
    scopeId: nextScopeId,
    records: [],
    readOnlySnapshot: false,
    snapshotCapturedAt: null,
    writesDisabled: false,
    activeDeepLink: null,
    audioPlaying: false,
    openDialog: null,
  };
}
