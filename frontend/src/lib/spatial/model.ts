/**
 * Pure adapters from existing source payloads into the shared display model.
 * No fetch, no timer, no cache, and no write. Callers keep the native clients.
 */
import type { WorkspacePayload } from "../api";
import type { OpsDossier, OpsPredictionDocument, OpsSnapshot } from "../ops/client";
import type { MachineAsset } from "../twinApi";
import type {
  AcceptResult,
  Advisory,
  AuthorizedScope,
  Available,
  CapabilitySet,
  ConnectionState,
  DeploymentCompatibility,
  DisplayBundle,
  EnterpriseLiveAdaptInput,
  EnterpriseScope,
  EnterpriseTwinAdaptInput,
  EnterpriseTwinNode,
  EquipmentFamily,
  EvidenceRef,
  FeedMode,
  ForecastEligibility,
  Freshness,
  HealthClaim,
  IncidentLink,
  Instant,
  MachineSummary,
  ModelAvailability,
  MonitoringState,
  NativeAction,
  NavigationRequest,
  NavigationResult,
  Observation,
  OperatingMode,
  OperationsAdaptInput,
  OperationsAssetWire,
  OperationsReadingWire,
  Placement,
  RefreshRecord,
  ResourceRef,
  SampleQuality,
  ScopedEnvelope,
  SeverityClaim,
  SourceAccess,
  SpatialSource,
  StoredMapping,
  StudioAdaptInput,
  TimeBasis,
  TimestampUnit,
  UnitCheck,
} from "./types";

export type { MachineAsset, WorkspacePayload };

/** integration.asset_key maps only this Studio machine id. See backend/app/integration.py. */
export const STUDIO_M12_MACHINE_ID = "M-12";
/** Seeded v1 asset id for that Studio machine. See backend/app/v1/store.py ASSET_M12_ID. */
export const OPS_M12_ASSET_ID = "cccccccc-cccc-4ccc-8ccc-cccccccc0001";

/** This module does not poll. Native owners are listed in REFRESH. */
export const SPATIAL_POLLING = "disabled" as const;

const SOURCE_NAME: Record<SpatialSource, string> = {
  "enterprise-live": "Enterprise live",
  "enterprise-twin": "Enterprise twin",
  "studio": "Studio",
  "operations": "Operations",
};

const FAMILIES = new Set<EquipmentFamily>([
  "press", "cnc", "robot", "conveyor", "reactor", "furnace", "turbine", "rack", "loom", "it-host",
]);

const NOT_OPERATING = new Set([
  "nominal", "online", "healthy", "warning", "critical", "watch", "unknown", "offline",
  "connected", "degraded", "normal", "open", "acknowledged",
]);

export const NATIVE_ACTIONS: readonly NativeAction[] = [
  { id: "enterprise-live-read", label: "Read live workspace", method: "GET", path: "/v1/enterprise/live/workspace", client: "enterprise-live" },
  { id: "enterprise-live-connect", label: "Connect a live source", method: "POST", path: "/v1/enterprise/live/connect", client: "enterprise-live" },
  { id: "enterprise-live-rule", label: "Submit a live rule", method: "POST", path: "/v1/enterprise/live/rules", client: "enterprise-live" },
  { id: "enterprise-live-pause", label: "Pause a live rule", method: "POST", path: "/v1/enterprise/live/pause/{rule_id}", client: "enterprise-live" },
  { id: "enterprise-live-member", label: "Add a workspace member", method: "POST", path: "/v1/enterprise/live/members", client: "enterprise-live" },
  { id: "enterprise-incident", label: "Update an enterprise incident", method: "PATCH", path: "/v1/enterprise/incidents/{id}", client: "enterprise-api" },
  { id: "enterprise-handover", label: "Save an enterprise handover", method: "POST", path: "/v1/enterprise/handovers", client: "enterprise-api" },
  { id: "enterprise-machines", label: "Read enterprise machines", method: "GET", path: "/v1/enterprise/twins/machines", client: "enterprise-api" },
  { id: "enterprise-graph", label: "Read the enterprise graph", method: "GET", path: "/v1/enterprise/graph", client: "enterprise-api" },
  { id: "enterprise-blast", label: "Read blast radius", method: "GET", path: "/v1/enterprise/graph/impact/{asset_id}", client: "enterprise-api" },
  { id: "studio-workspace", label: "Read the Studio workspace", method: "GET", path: "/api/workspace", client: "studio-api" },
  { id: "studio-approval", label: "Approve a Studio rule", method: "POST", path: "/api/rules/{id}/approval", client: "studio-api" },
  { id: "studio-handover", label: "Publish a Studio handover", method: "POST", path: "/api/handovers", client: "studio-api" },
  { id: "studio-incident", label: "Acknowledge a Studio incident", method: "POST", path: "/api/twins/{id}/process/incidents/{incident_id}/acknowledge", client: "studio-api" },
  { id: "ops-snapshot", label: "Read the operations snapshot", method: "GET", path: "/v1/ops/snapshot", client: "ops" },
  { id: "ops-ack", label: "Acknowledge a v1 incident", method: "POST", path: "/v1/incidents/{id}/ack", client: "v1" },
  { id: "ops-handover", label: "Publish a v1 handover", method: "POST", path: "/v1/handovers", client: "v1" },
];

export const REFRESH: readonly RefreshRecord[] = [
  {
    source: "enterprise-live",
    owner: "frontend/src/app/page.tsx poll and backend/app/enterprise/live.py run_live",
    clientInterval: "2500 ms after each workspace response",
    serverInterval: "about 2 s plus collection time",
    spatialPoller: "none",
  },
  {
    source: "enterprise-twin",
    owner: "frontend/src/lib/twinApi.ts fetchMachines, fetchKnowledgeGraph, fetchBlastRadius",
    clientInterval: "on mount and on kriyant-org-changed, not the 2.5 s live poll",
    serverInterval: "request scoped, no twin poller",
    spatialPoller: "none",
  },
  {
    source: "studio",
    owner: "frontend/src/components/KriyantWorkspace.tsx",
    clientInterval: "6000 ms while the Studio page is visible",
    serverInterval: "GET /api/workspace on each tick",
    spatialPoller: "none",
  },
  {
    source: "operations",
    owner: "frontend/src/lib/ops/plant.ts nextDelay and the operations pages",
    clientInterval: "snapshot backoff from 2 s to 30 s",
    serverInterval: "GET /v1/ops/snapshot per request",
    spatialPoller: "none",
  },
  {
    source: "enterprise-session",
    owner: "EnterpriseProvider",
    clientInterval: "session recheck about 60 s",
    serverInterval: "GET /v1/enterprise/session",
    spatialPoller: "none",
  },
];

const WORKSPACES: Record<SpatialSource, { href: string; label: string }> = {
  "enterprise-live": { href: "/", label: "Enterprise home" },
  "enterprise-twin": { href: "/factory", label: "Digital twins" },
  "studio": { href: "/machine", label: "Studio" },
  "operations": { href: "/ops", label: "Operations" },
};

export function readMeasuredValue(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseInstant(
  raw: string | number | null | undefined,
  basis: TimeBasis,
  hint?: TimestampUnit,
): Instant {
  if (raw === null || raw === undefined) return { epochMs: null, raw: null, unit: "absent", basis };
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return { epochMs: null, raw, unit: hint ?? "unix-seconds", basis };
    const unit = hint ?? (Math.abs(raw) >= 1e11 ? "unix-milliseconds" : "unix-seconds");
    const epochMs = unit === "unix-milliseconds" ? raw : raw * 1000;
    return { epochMs: Number.isFinite(epochMs) ? epochMs : null, raw, unit, basis };
  }
  const text = raw.trim();
  if (!text) return { epochMs: null, raw, unit: "absent", basis };
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) {
    return parseInstant(Number(text), basis, hint);
  }
  const epochMs = Date.parse(text);
  if (!Number.isFinite(epochMs)) return { epochMs: null, raw, unit: "iso-8601", basis };
  return { epochMs, raw, unit: "iso-8601", basis };
}

export function sameInstant(left: Instant, right: Instant): boolean {
  return left.epochMs !== null && right.epochMs !== null && left.epochMs === right.epochMs;
}

export function classifyFreshness(
  observed: Instant,
  nowMs: number,
  cadenceMs: number | null,
  freshWithinMs: number | null,
): Freshness {
  if (observed.epochMs === null) return "untimed";
  if (!Number.isFinite(nowMs)) return "undetermined";
  const age = nowMs - observed.epochMs;
  if (!Number.isFinite(age)) return "undetermined";
  if (age < -2_000) return "undetermined";
  if (freshWithinMs !== null && age > freshWithinMs) return "stale";
  if (cadenceMs !== null && age > cadenceMs) return "delayed";
  if (freshWithinMs === null && cadenceMs === null) return "undetermined";
  return "fresh";
}

export function operatingMode(raw: string | null | undefined): OperatingMode {
  if (raw == null || raw.trim() === "") return { kind: "unknown" };
  const value = raw.trim().toLowerCase();
  if (value === "running" || value === "stopped" || value === "idle") return { kind: "known", value };
  if (NOT_OPERATING.has(value)) return { kind: "unknown" };
  return { kind: "unsupported", raw: raw.trim() };
}

export function presentsAsHealthy(summary: MachineSummary): boolean {
  return summary.health.claim === "clear";
}

export function scopeCaption(scope: AuthorizedScope): string {
  if (scope.kind === "enterprise") return `org ${scope.organizationId}`;
  if (scope.kind === "operations") {
    const line = scope.lineId ? `line ${scope.lineId}` : scope.lineRestricted ? "line missing" : "site-wide";
    return `site ${scope.siteId} · ${line}`;
  }
  return `account ${scope.accountId}`;
}

export function disambiguatedLabel(
  label: string,
  lineLabel: string | null,
  source: SpatialSource,
  scope: AuthorizedScope,
  id: string,
  collide: boolean,
): string {
  const name = label.trim() || "untitled";
  const line = lineLabel?.trim() ? lineLabel.trim() : "line unknown";
  const base = `${name} · ${line} · ${SOURCE_NAME[source]} · ${scopeCaption(scope)}`;
  return collide ? `${base} · ${id}` : base;
}

export function identityKey(ref: ResourceRef): string {
  return `${ref.source}|${ref.kind}|${scopeIdentity(ref.scope)}|${ref.id}`;
}

export function sameResource(left: ResourceRef, right: ResourceRef): boolean {
  return identityKey(left) === identityKey(right);
}

function scopeIdentity(scope: AuthorizedScope): string {
  if (scope.kind === "enterprise") return `org:${scope.organizationId}`;
  if (scope.kind === "operations") {
    const line = scope.lineRestricted ? (scope.lineId ?? "restricted-unset") : (scope.lineId ?? "site-wide");
    return `site:${scope.siteId}|line:${line}|subject:${scope.subject}`;
  }
  return `account:${scope.accountId}`;
}

export function partitionByIdentity<T extends { ref: ResourceRef; label: string }>(items: T[]): {
  byIdentity: Map<string, T>;
  conflicts: string[];
  labelGroups: { label: string; keys: string[] }[];
} {
  const byIdentity = new Map<string, T>();
  const conflicts: string[] = [];
  const labels = new Map<string, string[]>();
  for (const item of items) {
    const key = identityKey(item.ref);
    if (byIdentity.has(key)) conflicts.push(key);
    else byIdentity.set(key, item);
    const group = labels.get(item.label) ?? [];
    group.push(key);
    labels.set(item.label, group);
  }
  const labelGroups = [...labels.entries()]
    .filter(([, keys]) => keys.length > 1)
    .map(([label, keys]) => ({ label, keys }));
  return { byIdentity, conflicts, labelGroups };
}

export function lookupMachine(items: readonly MachineSummary[], ref: ResourceRef): MachineSummary | null {
  return items.find((item) => sameResource(item.ref, ref)) ?? null;
}

export function machinesSharingLabel(items: readonly MachineSummary[], label: string): MachineSummary[] {
  return items.filter((item) => item.label === label);
}

type ScopeRelation = "same" | "org" | "membership" | "site" | "line" | "subject" | "account" | "kind";

export function compareScope(left: AuthorizedScope, right: AuthorizedScope): ScopeRelation {
  if (left.kind !== right.kind) return "kind";
  if (left.kind === "enterprise" && right.kind === "enterprise") {
    if (left.organizationId !== right.organizationId) return "org";
    if (left.membershipRevision !== right.membershipRevision) return "membership";
    return "same";
  }
  if (left.kind === "operations" && right.kind === "operations") {
    if (left.siteId !== right.siteId) return "site";
    if (left.lineRestricted !== right.lineRestricted || left.lineId !== right.lineId) return "line";
    if (left.subject !== right.subject) return "subject";
    return "same";
  }
  if (left.kind === "studio" && right.kind === "studio") {
    if (left.accountId !== right.accountId) return "account";
    return "same";
  }
  return "kind";
}

export function acceptScoped<T>(
  expected: { scope: AuthorizedScope; generation: string },
  envelope: ScopedEnvelope<T>,
): AcceptResult<T> {
  if (expected.scope.membership === "revoked" || envelope.scope.membership === "revoked") {
    return { ok: false, reason: "revoked", detail: "Membership is revoked. Previous data is dropped." };
  }
  if (expected.scope.membership !== "active" || envelope.scope.membership !== "active") {
    return { ok: false, reason: "forbidden", detail: "Membership is not confirmed." };
  }
  const relation = compareScope(expected.scope, envelope.scope);
  if (relation === "org" || relation === "site" || relation === "line" || relation === "subject" || relation === "account" || relation === "kind") {
    return { ok: false, reason: "scope-mismatch", detail: "Response scope does not match the authorized scope." };
  }
  if (relation === "membership" || envelope.generation !== expected.generation) {
    return { ok: false, reason: "stale", detail: "Response generation does not match the current scope." };
  }
  return { ok: true, body: envelope.body };
}

export function visibleAfterAccept<T>(
  expected: { scope: AuthorizedScope; generation: string },
  envelope: ScopedEnvelope<T[]>,
): T[] {
  const accepted = acceptScoped(expected, envelope);
  return accepted.ok ? accepted.body : [];
}

export function dropOnScopeLoss(reason: "revoked" | "signed-out" | "scope-changed", source: SpatialSource, scope: AuthorizedScope): DisplayBundle {
  const availability: Available<true> = reason === "revoked"
    ? { status: "revoked", detail: "Membership was revoked. Previous data was dropped." }
    : reason === "signed-out"
      ? { status: "forbidden", detail: "The session ended. Previous data was dropped." }
      : { status: "stale", detail: "The scope changed before this response was applied. Previous data was dropped." };
  return emptyBundle(source, scope, "", availability, deniedCapabilities(source, scope));
}

export function selectScene(
  machines: readonly MachineSummary[],
  machineRef: ResourceRef | null,
  signalId: string | null,
  reason: "user" | "deep-link",
): { selection: { machineRef: ResourceRef | null; signalRef: ResourceRef | null; reason: "user" | "deep-link" | "none" }; machines: readonly MachineSummary[] } {
  if (!machineRef) return { selection: { machineRef: null, signalRef: null, reason: "none" }, machines };
  const machine = lookupMachine(machines, machineRef);
  if (!machine) return { selection: { machineRef: null, signalRef: null, reason: "none" }, machines };
  const signal = signalId ? machine.observations.find((item) => item.ref.id === signalId)?.ref ?? null : null;
  return { selection: { machineRef: machine.ref, signalRef: signal, reason }, machines };
}

export function resolveNavigation(request: NavigationRequest): NavigationResult {
  if (request.origin.scope.membership === "revoked" || request.target?.scope.membership === "revoked") {
    return { kind: "unavailable", reason: "revoked", detail: "Membership is revoked. No resource id is transferred." };
  }
  if (request.origin.scope.membership !== "active" || (request.target && request.target.scope.membership !== "active")) {
    return { kind: "unavailable", reason: "forbidden", detail: "Membership is not confirmed." };
  }
  const label = linkLabel(request);
  if (request.target && request.origin.source === request.target.source) {
    const relation = compareScope(request.origin.scope, request.target.scope);
    if (relation !== "same" && relation !== "membership") {
      return {
        kind: "unavailable",
        reason: "scope-mismatch",
        detail: "This scope cannot open a resource from a different organization, site, line, or account.",
      };
    }
    if (!request.destinationAllowed) {
      return { kind: "unavailable", reason: "forbidden", detail: "The destination did not grant access." };
    }
    const href = verifiedHref(request.target, request.intent);
    if (!href) {
      return {
        kind: "workspace-only",
        href: sameSourceWorkspace(request.target.source, request.intent),
        label,
        carriesResourceId: false,
        reason: "This page does not read that resource id from the URL.",
      };
    }
    return { kind: "verified", href, label, ref: request.target, carriesResourceId: true };
  }
  if (request.target && request.origin.source !== request.target.source) {
    const mapped = matchedMapping(request.mapping, request.origin, request.target);
    if (mapped && !request.destinationAllowed) {
      return { kind: "unavailable", reason: "forbidden", detail: "The destination did not grant access." };
    }
    if (mapped) {
      const href = verifiedHref(request.target, request.intent);
      if (href) return { kind: "verified", href, label, ref: request.target, carriesResourceId: true };
      if (!request.workspaceAllowed) {
        return { kind: "unavailable", reason: "unsupported", detail: "The mapped destination has no page that reads this id." };
      }
      return {
        kind: "workspace-only",
        href: sameSourceWorkspace(request.target.source, request.intent),
        label,
        carriesResourceId: false,
        reason: "The mapping matches, and the destination page does not read the id from the URL.",
      };
    }
    if (request.mapping && isKnownPair(request.mapping) && !request.mapping.bridgeActive) {
      if (!request.workspaceAllowed) {
        return { kind: "unavailable", reason: "bridge-inactive", detail: "The Studio bridge is off, and the other workspace is not available to this caller." };
      }
      return {
        kind: "workspace-only",
        href: WORKSPACES[request.targetSource].href,
        label,
        carriesResourceId: false,
        reason: "The Studio to Operations bridge is off. The other workspace opens without an id.",
      };
    }
    if (!request.workspaceAllowed) {
      return { kind: "unavailable", reason: "unmapped", detail: "No stored mapping exists, and the other workspace is not available to this caller." };
    }
    return {
      kind: "workspace-only",
      href: WORKSPACES[request.targetSource].href,
      label,
      carriesResourceId: false,
      reason: "No stored cross-source mapping. The other workspace opens without an id.",
    };
  }
  if (!request.workspaceAllowed) {
    return { kind: "unavailable", reason: "forbidden", detail: "The destination workspace is not available to this caller." };
  }
  return {
    kind: "workspace-only",
    href: WORKSPACES[request.targetSource].href,
    label,
    carriesResourceId: false,
    reason: "Workspace link only. No resource id is attached.",
  };
}

export function adaptEnterpriseLive(input: EnterpriseLiveAdaptInput): DisplayBundle {
  const denied = deniedEnterprise("enterprise-live", input.access, input.scope, input.generation);
  if (denied) return denied;
  if (!input.scope.organizationId.trim()) {
    return emptyBundle("enterprise-live", input.scope, input.generation, { status: "missing", detail: "Enterprise scope has no organization." }, deniedCapabilities("enterprise-live", input.scope));
  }
  if (!input.workspace) {
    return emptyBundle("enterprise-live", input.scope, input.generation, { status: "missing", detail: "Live workspace payload is absent." }, capabilitiesForEnterprise("enterprise-live", input.scope, input.permissions, true));
  }
  const freshWithinMs = input.workspace.gap == null ? null : input.workspace.gap * 1000;
  const lineLabels = new Map(input.workspace.lines.map((line) => [line.id, line.label]));
  const incidentsByAsset = new Map<string, IncidentLink[]>();
  const incidents: IncidentLink[] = [];
  for (const row of input.workspace.incidents) {
    const machineRef = row.asset
      ? ref("enterprise-live", "machine", row.asset, input.scope, input.generation)
      : null;
    const link = incidentLink({
      source: "enterprise-live",
      id: row.id,
      scope: input.scope,
      generation: input.generation,
      machineRef,
      status: row.status,
      lineLabel: null,
      text: row.text,
    });
    incidents.push(link);
    if (row.asset) {
      const list = incidentsByAsset.get(row.asset) ?? [];
      list.push(link);
      incidentsByAsset.set(row.asset, list);
    }
  }
  const machines = input.workspace.assets.map((asset) => {
    const machineRef = ref("enterprise-live", "machine", asset.id, input.scope, input.generation);
    const lineLabel = asset.line ? lineLabels.get(asset.line) ?? null : null;
    const observations = asset.signals.map((signal) => {
      const observedAt = parseInstant(signal.ts ?? null, "source-observed", signal.ts == null ? undefined : "unix-seconds");
      const freshness = classifyFreshness(observedAt, input.nowMs, input.expectedCadenceMs, freshWithinMs);
      const rule = input.workspace?.rules.find((item) => item.asset === asset.id && item.spec?.signal === signal.name && item.status === "active");
      const unitCheck = unitCheckFor(signal.unit ?? null, rule?.spec?.unit ?? null);
      return observation({
        source: "enterprise-live",
        signalId: `${asset.id}\u001f${signal.name}`,
        machineRef,
        scope: input.scope,
        generation: input.generation,
        metricName: signal.name,
        value: readMeasuredValue(signal.value ?? null),
        unit: blankToNull(signal.unit),
        originalUnit: null,
        quality: "unspecified",
        observedAt,
        receivedAt: null,
        expectedCadenceMs: input.expectedCadenceMs,
        freshWithinMs,
        freshness,
        unitCheck,
      });
    });
    const openIncident = (incidentsByAsset.get(asset.id) ?? []).some((item) => item.visibleWhenFeedDown);
    const family: EquipmentFamily = asset.source === "host" || input.workspace?.sources.some((item) => item.id === asset.source && item.kind === "host")
      ? "it-host"
      : "unknown";
    return machineShell({
      ref: machineRef,
      label: asset.label,
      lineId: asset.line,
      lineLabel,
      equipmentFamily: family,
      operating: { kind: "unknown" },
      connection: liveConnection(observations, asset.signals.map((signal) => signal.available)),
      feedMode: feedMode(asset.mode),
      health: liveHealth(observations, openIncident),
      severity: openIncident
        ? { level: "unavailable", reason: "An open live incident is not a severity grade. The workspace payload has no separate severity." }
        : { level: "none" },
      forecast: { state: "ineligible", reason: "not-a-forecast-source" },
      model: asset.has_model
        ? { state: "present", illustrative: true, partsVerified: false }
        : { state: "missing" },
      placement: "none",
      observations,
      incidents: incidentsByAsset.get(asset.id) ?? [],
      advisories: [],
      deployment: { state: "unsupported", deployedRevision: null, expectedRevision: null, detail: "Enterprise live does not report a deployment revision." },
    });
  });
  const packed = pack(machines, incidents);
  return {
    source: "enterprise-live",
    availability: { status: "ready", value: true },
    scope: input.scope,
    generation: input.generation,
    serverTime: null,
    provenance: "v1.enterprise.live.workspace",
    machines: packed.machines,
    incidents: packed.incidents,
    advisories: [],
    evidence: [],
    monitoring: packed.machines.map(monitorFor),
    capabilities: capabilitiesForEnterprise("enterprise-live", input.scope, input.permissions, true),
  };
}

export function adaptEnterpriseTwinNodes(input: EnterpriseTwinAdaptInput): DisplayBundle {
  const denied = deniedEnterprise("enterprise-twin", input.access, input.scope, input.generation);
  if (denied) return denied;
  if (!input.scope.organizationId.trim()) {
    return emptyBundle("enterprise-twin", input.scope, input.generation, { status: "missing", detail: "Enterprise scope has no organization." }, deniedCapabilities("enterprise-twin", input.scope));
  }
  const machines = input.nodes.flatMap((node) => {
    if (node.org_id && node.org_id !== input.scope.organizationId) return [];
    if (node.node_type && node.node_type !== "asset") return [];
    return [twinMachine(node, input.scope, input.generation)];
  });
  const labeled = labelMachines(machines);
  const advisories = labeled.flatMap((item) => item.advisories);
  return {
    source: "enterprise-twin",
    availability: { status: "ready", value: true },
    scope: input.scope,
    generation: input.generation,
    serverTime: null,
    provenance: input.provenance,
    machines: labeled,
    incidents: [],
    advisories,
    evidence: [],
    monitoring: labeled.map(monitorFor),
    capabilities: capabilitiesForEnterprise("enterprise-twin", input.scope, input.permissions, true),
  };
}

/**
 * MachineAsset is the client view after normalizeMachine. That function fills
 * unknown archetypes with "press" and a null health score with status "healthy".
 * This adapter does not repeat those substitutions.
 */
export function adaptEnterpriseMachineAsset(
  asset: MachineAsset,
  scope: EnterpriseScope,
  generation: string,
  access: SourceAccess,
): MachineSummary | null {
  if (access.state !== "allowed" || scope.membership !== "active" || !scope.organizationId.trim()) return null;
  const machineRef = ref("enterprise-twin", "machine", asset.id, scope, generation);
  const summary = machineShell({
    ref: machineRef,
    label: asset.name || asset.code || asset.id,
    lineId: asset.line || null,
    lineLabel: asset.line || null,
    equipmentFamily: "unknown",
    operating: { kind: "unknown" },
    connection: "unknown",
    feedMode: "unknown",
    health: {
      claim: "none",
      reason: asset.healthScore == null ? "missing" : "unverified",
    },
    severity: { level: "unavailable", reason: "MachineAsset.status is not an authoritative severity." },
    forecast: asset.limitsPendingApproval
      ? { state: "ineligible", reason: "no-approved-limit" }
      : { state: "ineligible", reason: "limits-unverified" },
    model: asset.geometrySpec
      ? { state: "present", illustrative: true, partsVerified: false }
      : { state: "missing" },
    placement: "unsurveyed",
    observations: asset.signals.map((signal) => observation({
      source: "enterprise-twin",
      signalId: `${asset.id}\u001f${signal.name}`,
      machineRef,
      scope,
      generation,
      metricName: signal.name,
      value: readMeasuredValue(signal.value),
      unit: blankToNull(signal.unit),
      originalUnit: null,
      quality: "unspecified",
      observedAt: { epochMs: null, raw: null, unit: "absent", basis: "unknown" },
      receivedAt: null,
      expectedCadenceMs: null,
      freshWithinMs: null,
      freshness: "untimed",
      unitCheck: { actual: blankToNull(signal.unit), expected: null, result: "unchecked" },
    })),
    incidents: [],
    advisories: [],
    deployment: { state: "unknown", deployedRevision: null, expectedRevision: null, detail: "MachineAsset does not include a deployment revision." },
  });
  return labelMachines([summary])[0] ?? null;
}

export function adaptStudioWorkspace(input: StudioAdaptInput): DisplayBundle {
  if (input.access.state !== "allowed" || input.scope.membership !== "active") {
    return blocked("studio", input.scope, input.generation, input.access);
  }
  if (!input.scope.accountId.trim() || !input.workspace?.machine?.id) {
    return emptyBundle("studio", input.scope, input.generation, { status: "missing", detail: "Studio workspace has no machine in this account." }, studioCapabilities(input.scope, false));
  }
  const machine = input.workspace.machine;
  const machineRef = ref("studio", "machine", machine.id, input.scope, input.generation);
  const observations = input.workspace.readings.map((reading) => {
    const observedAt = parseInstant(reading.recorded_at, "source-observed");
    const freshness = reading.recorded_at ? classifyFreshness(observedAt, input.nowMs, input.expectedCadenceMs, input.freshWithinMs) : "untimed";
    return observation({
      source: "studio",
      signalId: String(reading.id),
      machineRef,
      scope: input.scope,
      generation: input.generation,
      metricName: reading.metric,
      value: readMeasuredValue(reading.value),
      unit: null,
      originalUnit: null,
      quality: "unspecified",
      observedAt,
      receivedAt: null,
      expectedCadenceMs: input.expectedCadenceMs,
      freshWithinMs: input.freshWithinMs,
      freshness,
      unitCheck: { actual: null, expected: null, result: "unchecked" },
    });
  });
  const incidents = input.workspace.incidents.map((row) => incidentLink({
    source: "studio",
    id: String(row.id),
    scope: input.scope,
    generation: input.generation,
    machineRef,
    status: row.status,
    lineLabel: machine.line,
    text: row.alert_message,
  }));
  const openIncident = incidents.some((item) => item.visibleWhenFeedDown);
  const simulated = input.workspace.readings.some((reading) => reading.source === "simulator");
  const summary = machineShell({
    ref: machineRef,
    label: machine.name || machine.id,
    lineId: null,
    lineLabel: machine.line || null,
    equipmentFamily: "unknown",
    operating: operatingMode(machine.status),
    connection: "unknown",
    feedMode: simulated ? "simulated" : "unknown",
    health: studioHealth(observations, openIncident),
    severity: { level: "unavailable", reason: "Studio machine status is not a severity grade." },
    forecast: { state: "ineligible", reason: "not-a-forecast-source" },
    model: { state: "unsupported", },
    placement: "none",
    observations,
    incidents,
    advisories: [],
    deployment: { state: "unsupported", deployedRevision: null, expectedRevision: null, detail: "Studio workspace does not include a deployment revision." },
  });
  const packed = pack([summary], incidents);
  const evidence: EvidenceRef[] = [];
  for (const row of input.workspace.incidents) {
    for (const citation of row.evidence_citations ?? []) {
      const reviewed = Boolean(citation.reviewed_by);
      evidence.push({
        ref: ref("studio", "evidence", citation.record_id, input.scope, input.generation),
        role: citation.record_type.includes("lesson") ? "lesson" : "citation",
        label: citation.title,
        availability: reviewed
          ? { status: "ready", value: true }
          : { status: "unsupported", detail: "The citation has no recorded reviewer." },
      });
    }
  }
  for (const ticket of input.workspace.tickets) {
    evidence.push({
      ref: ref("studio", "ticket", String(ticket.id), input.scope, input.generation),
      role: "citation",
      label: `Studio demo ticket ${ticket.ticket_key} (${ticket.status})`,
      availability: { status: "ready", value: true },
    });
  }
  return {
    source: "studio",
    availability: { status: "ready", value: true },
    scope: input.scope,
    generation: input.generation,
    serverTime: null,
    provenance: "api.workspace",
    machines: packed.machines,
    incidents: packed.incidents,
    advisories: [],
    evidence,
    monitoring: packed.machines.map(monitorFor),
    capabilities: studioCapabilities(input.scope, input.processRouterMounted),
  };
}

export function adaptOperations(input: OperationsAdaptInput): DisplayBundle {
  if (input.access.state !== "allowed" || input.scope.membership !== "active") {
    return blocked("operations", input.scope, input.generation, input.access);
  }
  if (!input.scope.siteId.trim() || !input.scope.subject.trim()) {
    return emptyBundle("operations", input.scope, input.generation, { status: "missing", detail: "Operations scope requires a site and a subject." }, deniedCapabilities("operations", input.scope));
  }
  if (input.scope.lineRestricted && !input.scope.lineId) {
    return emptyBundle("operations", input.scope, input.generation, { status: "forbidden", detail: "Line-restricted membership has no line." }, deniedCapabilities("operations", input.scope));
  }
  if (input.contextSiteId !== input.scope.siteId || input.contextSubject !== input.scope.subject) {
    return emptyBundle("operations", input.scope, input.generation, { status: "forbidden", detail: "Operations context does not match the authorized site or subject." }, deniedCapabilities("operations", input.scope));
  }
  if (input.contextLineRestricted !== input.scope.lineRestricted || input.contextLineId !== input.scope.lineId) {
    return emptyBundle("operations", input.scope, input.generation, { status: "forbidden", detail: "Operations context does not match the authorized line." }, deniedCapabilities("operations", input.scope));
  }
  if (!input.snapshot) {
    return emptyBundle("operations", input.scope, input.generation, { status: "missing", detail: "Operations snapshot is absent." }, opsCapabilities(input.scope, input.permissions));
  }
  const dossiers = new Map(input.dossiers.map((item) => [item.asset.assetId, item]));
  const incidents: IncidentLink[] = [];
  const incidentsByAsset = new Map<string, IncidentLink[]>();
  for (const row of input.snapshot.incidents) {
    const machineRef = row.assetId ? ref("operations", "machine", row.assetId, input.scope, input.generation) : null;
    const link = incidentLink({
      source: "operations",
      id: row.incidentId,
      scope: input.scope,
      generation: input.generation,
      machineRef,
      status: row.state,
      lineLabel: null,
      text: null,
    });
    incidents.push(link);
    if (row.assetId) {
      const list = incidentsByAsset.get(row.assetId) ?? [];
      list.push(link);
      incidentsByAsset.set(row.assetId, list);
    }
  }
  const machines: MachineSummary[] = [];
  for (const asset of input.snapshot.assets) {
    if (input.scope.lineRestricted && asset.lineId !== input.scope.lineId) continue;
    machines.push(operationsMachine(asset, input, dossiers.get(asset.assetId) ?? null, incidentsByAsset.get(asset.assetId) ?? []));
  }
  const visibleIncidents = incidents.filter((item) => {
    if (!item.machineRef) return true;
    return machines.some((machine) => sameResource(machine.ref, item.machineRef as ResourceRef));
  });
  const packed = pack(machines, visibleIncidents);
  return {
    source: "operations",
    availability: { status: "ready", value: true },
    scope: input.scope,
    generation: input.generation,
    serverTime: parseInstant(input.snapshot.serverTime, "server"),
    provenance: input.snapshot.provenance?.source ?? null,
    machines: packed.machines,
    incidents: packed.incidents,
    advisories: packed.machines.flatMap((item) => item.advisories),
    evidence: [],
    monitoring: packed.machines.map(monitorFor),
    capabilities: opsCapabilities(input.scope, input.permissions),
  };
}

export function readEnterpriseChartPoint(point: [number, number]): { at: Instant; value: number | null } {
  return {
    at: parseInstant(point[0], "source-observed", "unix-seconds"),
    value: readMeasuredValue(point[1]),
  };
}

type Assert<T extends true> = T;
type Assignable<A extends B, B> = true;
type _workspaceFits = Assert<Assignable<WorkspacePayload, {
  machine: { id: string; name: string; line: string; status: string };
  readings: { id: number; metric: string; value: number; recorded_at: string; source: string }[];
  incidents: { id: number; incident_key: string; status: string; metric: string; alert_message: string; created_at: string }[];
  tickets: { id: number; ticket_key: string; status: string; incident_id: number }[];
}>>;
/** The operations client snapshot must stay assignable to the narrower display wire. */
type _snapshotFits = Assert<Assignable<OpsSnapshot, import("./types").OperationsSnapshotWire>>;

function twinMachine(node: EnterpriseTwinNode, scope: EnterpriseScope, generation: string): MachineSummary {
  const machineRef = ref("enterprise-twin", "machine", node.id, scope, generation);
  const forecasts = node.forecasts ?? [];
  const advisories = forecasts.map((forecast, index) => advisoryFromForecast(forecast, index, machineRef, scope, generation));
  const hasScore = node.health_score != null && Number.isFinite(node.health_score);
  return machineShell({
    ref: machineRef,
    label: node.label?.trim() || node.id,
    lineId: node.line_id ?? null,
    lineLabel: null,
    equipmentFamily: familyFromArchetype(node.archetype),
    operating: { kind: "unknown" },
    connection: "unknown",
    feedMode: "unknown",
    health: { claim: "none", reason: hasScore || forecasts.length > 0 ? "unverified" : "missing" },
    severity: { level: "unavailable", reason: "Enterprise twin status and forecast severity are not used. Limits may come from the fallback table." },
    forecast: forecasts.length > 0
      ? { state: "ineligible", reason: "limits-unverified" }
      : { state: "unknown" },
    model: node.geometry_spec
      ? { state: "present", illustrative: true, partsVerified: false }
      : { state: "missing" },
    placement: "unsurveyed",
    observations: [],
    incidents: [],
    advisories,
    deployment: { state: "unsupported", deployedRevision: null, expectedRevision: null, detail: "Enterprise twin nodes do not include a deployment revision." },
  });
}

function advisoryFromForecast(
  forecast: NonNullable<EnterpriseTwinNode["forecasts"]>[number],
  index: number,
  machineRef: ResourceRef,
  scope: EnterpriseScope,
  generation: string,
): Advisory {
  const id = forecast.id || `${machineRef.id}\u001fforecast\u001f${forecast.signal_name || index}`;
  return {
    ref: ref("enterprise-twin", "advisory", id, scope, generation),
    machineRef,
    kind: "enterprise-forecast",
    text: null,
    asOf: parseInstant(forecast.computed_at ?? null, "server"),
    validity: "withheld",
    limits: "unverified",
    opensTicket: false,
    ticket: forecast.draft_sap_notification_id ? "draft-not-delivered" : "none",
    severity: { level: "unavailable", reason: "Forecast severity is withheld until an approved limit is identifiable." },
  };
}

function operationsMachine(
  asset: OperationsAssetWire,
  input: OperationsAdaptInput,
  dossier: OpsDossier | null,
  incidents: IncidentLink[],
): MachineSummary {
  const machineRef = ref("operations", "machine", asset.assetId, input.scope, input.generation);
  const observations = asset.signals.map((signal) => operationsObservation(signal, machineRef, input, dossier, asset.monitor?.stale === true));
  const transportDown = asset.monitor?.transportDown === true || asset.signals.some((signal) => signal.source?.transport === "offline");
  const openIncident = incidents.some((item) => item.visibleWhenFeedDown) || asset.monitor?.primary === "incident";
  const deployment = deploymentFor(dossier);
  const latest = dossier?.predictions.latest ?? [];
  const synthetic = dossier?.predictions.synthetic === true;
  const advisories = latest.map((prediction) => operationsAdvisory(
    prediction,
    machineRef,
    input,
    deployment,
    dossier,
    synthetic || prediction.demoReference,
  ));
  const currentAdvisory = advisories.some((item) => item.validity === "current");
  const unitMismatch = observations.some((item) => item.unitCheck.result === "mismatch");
  const badQuality = observations.some((item) => item.quality === "bad");
  const configured = asset.monitor ? asset.monitor.primary !== "observing" : Boolean(dossier && dossier.bindings.some((item) => item.status === "active"));
  const operating = knownOperating(asset.signals.map((signal) => signal.mode), asset.state);
  const connection: ConnectionState = input.access.state === "forbidden"
    ? "forbidden"
    : transportDown
      ? "offline"
      : asset.signals.some((signal) => signal.source?.transport === "reachable")
        ? "connected"
        : "unknown";
  const feedModeValue: FeedMode = asset.signals.some((signal) => signal.source?.simulator) ? "simulated" : connection === "unknown" ? "unknown" : "live";
  return machineShell({
    ref: machineRef,
    label: asset.code || asset.assetId,
    lineId: asset.lineId,
    lineLabel: input.lineLabels[asset.lineId] ?? null,
    equipmentFamily: familyFromArchetype(dossier?.machineClass),
    operating,
    connection,
    feedMode: feedModeValue,
    health: operationsHealth({
      openIncident,
      configured,
      observations,
      transportDown,
      currentAdvisory,
      unitMismatch,
      badQuality,
    }),
    severity: severityForOperations(openIncident, currentAdvisory),
    forecast: forecastForOperations(input.forecastReady, advisories, deployment, dossier),
    model: operationsModel(dossier),
    placement: "none",
    observations,
    incidents,
    advisories,
    deployment,
  });
}

function operationsObservation(
  signal: OperationsReadingWire,
  machineRef: ResourceRef,
  input: OperationsAdaptInput,
  dossier: OpsDossier | null,
  forceStale: boolean,
): Observation {
  const observedAt = parseInstant(signal.observedAt, "source-observed");
  const receivedAt = signal.receivedAt == null ? null : parseInstant(signal.receivedAt, "receipt");
  const freshness = operationsFreshness(signal, observedAt, forceStale);
  const binding = dossier?.bindings.find((item) => item.signalId === signal.signalId && item.status === "active");
  const expected = blankToNull(binding?.unit);
  const actual = blankToNull(signal.unit);
  const original = blankToNull(signal.originalUnit);
  let unitCheck = unitCheckFor(actual, expected);
  if (unitCheck.result !== "mismatch" && original && actual && original !== actual) {
    unitCheck = { actual, expected: original, result: "mismatch" };
  }
  return observation({
    source: "operations",
    signalId: signal.signalId,
    machineRef,
    scope: input.scope,
    generation: input.generation,
    metricName: signal.code,
    value: readMeasuredValue(signal.value),
    unit: actual,
    originalUnit: original,
    quality: qualityOf(signal.quality),
    observedAt,
    receivedAt,
    expectedCadenceMs: null,
    freshWithinMs: null,
    freshness,
    unitCheck,
  });
}

function operationsFreshness(signal: OperationsReadingWire, observedAt: Instant, forceStale: boolean): Freshness {
  if (observedAt.epochMs === null) return "untimed";
  if (forceStale || signal.status === "stale") return "stale";
  if (signal.value == null || signal.value.trim() === "") return "missing";
  if (signal.status === "fresh") return "fresh";
  return "undetermined";
}

function operationsAdvisory(
  prediction: OpsPredictionDocument,
  machineRef: ResourceRef,
  input: OperationsAdaptInput,
  deployment: DeploymentCompatibility,
  dossier: OpsDossier | null,
  withhold: boolean,
): Advisory {
  const limit = dossier?.limits.find((item) => item.signalId === prediction.signalId);
  const limits = !limit ? "missing" : limit.approved ? "approved" : "pending";
  let validity: Advisory["validity"] = "unknown";
  if (withhold || deployment.state === "incompatible" || input.forecastReady === false) validity = "withheld";
  else if (prediction.expired || prediction.validity === "expired") validity = "expired";
  else if (prediction.validity === "valid" && limits === "approved" && (deployment.state === "compatible" || deployment.state === "missing")) validity = "current";
  else if (prediction.validity === "learning") validity = "unsupported";
  else validity = "withheld";
  return {
    ref: ref("operations", "advisory", prediction.predictionId, input.scope, input.generation),
    machineRef,
    kind: prediction.kind,
    text: prediction.reasonText,
    asOf: parseInstant(prediction.asOf, "source-observed"),
    validity,
    limits: limits === "approved" ? "approved" : limits,
    opensTicket: false,
    ticket: "none",
    severity: { level: "unavailable", reason: "An operations advisory is not a fault severity and does not open a ticket." },
  };
}

function operationsHealth(input: {
  openIncident: boolean;
  configured: boolean;
  observations: Observation[];
  transportDown: boolean;
  currentAdvisory: boolean;
  unitMismatch: boolean;
  badQuality: boolean;
}): HealthClaim {
  if (input.openIncident) return { claim: "attention", because: "incident" };
  if (input.unitMismatch) return { claim: "attention", because: "unit-mismatch" };
  if (input.badQuality) return { claim: "attention", because: "bad-quality" };
  if (!input.configured) return { claim: "none", reason: "missing" };
  if (input.observations.length === 0) return { claim: "none", reason: "missing" };
  if (input.observations.some((item) => item.freshness === "untimed")) return { claim: "none", reason: "untimed" };
  if (input.transportDown || input.observations.some((item) => item.freshness === "stale")) {
    return { claim: "none", reason: input.transportDown ? "offline" : "stale" };
  }
  if (input.observations.some((item) => item.freshness !== "fresh" || item.value === null)) {
    return { claim: "none", reason: "undetermined" };
  }
  if (input.observations.some((item) => item.quality !== "good")) return { claim: "none", reason: "unverified" };
  if (input.currentAdvisory) return { claim: "attention", because: "advisory" };
  return { claim: "clear", basis: "Fresh good-quality sample, configured monitor, no open incident, no current advisory, transport up." };
}

function severityForOperations(openIncident: boolean, currentAdvisory: boolean): SeverityClaim {
  if (openIncident || currentAdvisory) {
    return { level: "unavailable", reason: "Incident state and advisory validity are not a severity grade." };
  }
  return { level: "none" };
}

function forecastForOperations(
  forecastReady: boolean | null,
  advisories: Advisory[],
  deployment: DeploymentCompatibility,
  dossier: OpsDossier | null,
): ForecastEligibility {
  if (forecastReady === false) return { state: "ineligible", reason: "forecast-not-ready" };
  if (deployment.state === "incompatible") return { state: "ineligible", reason: "incompatible-revision" };
  const latest = dossier?.predictions.latest ?? [];
  if (!dossier || latest.length === 0) return { state: "unknown" };
  if (dossier.predictions.synthetic || latest.every((item) => item.demoReference)) {
    return { state: "ineligible", reason: "unsupported" };
  }
  if (advisories.some((item) => item.validity === "current")) {
    return { state: "eligible", basis: "Valid operations prediction with an approved limit and a compatible deployment." };
  }
  if (dossier.limits.length === 0 || dossier.limits.every((item) => !item.approved)) {
    return { state: "ineligible", reason: "no-approved-limit" };
  }
  return { state: "ineligible", reason: "unsupported" };
}

function deploymentFor(dossier: OpsDossier | null): DeploymentCompatibility {
  if (!dossier || dossier.deployments.length === 0) {
    return { state: "missing", deployedRevision: null, expectedRevision: null, detail: "No deployment revision was returned." };
  }
  const active = dossier.deployments.filter((item) => item.status === "active");
  const revisions = [...new Set(active.map((item) => item.revision))];
  const expected = dossier.predictions.latest.find((item) => item.revision != null)?.revision ?? null;
  if (active.length === 0) {
    return {
      state: "incompatible",
      deployedRevision: dossier.deployments[0]?.revision ?? null,
      expectedRevision: expected,
      detail: "No active deployment matches this asset.",
    };
  }
  if (revisions.length > 1) {
    return { state: "incompatible", deployedRevision: null, expectedRevision: expected, detail: "Active deployments disagree on revision." };
  }
  const deployed = revisions[0] ?? null;
  if (expected != null && deployed != null && expected !== deployed) {
    return { state: "incompatible", deployedRevision: deployed, expectedRevision: expected, detail: "Prediction revision does not match the active deployment." };
  }
  if (expected == null) {
    return { state: "unknown", deployedRevision: deployed, expectedRevision: null, detail: "Active deployment has no prediction revision to compare." };
  }
  return { state: "compatible", deployedRevision: deployed, expectedRevision: expected, detail: "Active deployment revision matches the prediction." };
}

function operationsModel(dossier: OpsDossier | null): ModelAvailability {
  if (!dossier) return { state: "missing" };
  // OpsDossier.illustrativeModel is the literal true. The client type has no verified-parts state.
  return { state: "illustrative", partsVerified: false };
}

function liveConnection(observations: Observation[], available: (boolean | undefined)[]): ConnectionState {
  if (observations.length === 0) return "unknown";
  const rows = observations.map((item, index) => ({ freshness: item.freshness, available: available[index] }));
  if (rows.some((item) => item.available !== false && item.freshness === "fresh")) return "connected";
  if (rows.some((item) => item.available !== false && item.freshness === "delayed")) return "degraded";
  if (rows.every((item) => item.available === false || item.freshness === "stale" || item.freshness === "untimed" || item.freshness === "missing")) {
    return "offline";
  }
  return "unknown";
}

function liveHealth(observations: Observation[], openIncident: boolean): HealthClaim {
  if (openIncident) return { claim: "attention", because: "incident" };
  if (observations.some((item) => item.unitCheck.result === "mismatch")) return { claim: "attention", because: "unit-mismatch" };
  if (observations.length === 0) return { claim: "none", reason: "missing" };
  if (observations.some((item) => item.freshness === "untimed")) return { claim: "none", reason: "untimed" };
  if (observations.some((item) => item.freshness === "stale")) return { claim: "none", reason: "stale" };
  if (observations.some((item) => item.freshness === "delayed")) return { claim: "none", reason: "delayed" };
  return { claim: "none", reason: "unverified" };
}

function studioHealth(observations: Observation[], openIncident: boolean): HealthClaim {
  if (openIncident) return { claim: "attention", because: "incident" };
  if (observations.length === 0) return { claim: "none", reason: "missing" };
  if (observations.some((item) => item.freshness === "untimed")) return { claim: "none", reason: "untimed" };
  if (observations.some((item) => item.freshness === "stale")) return { claim: "none", reason: "stale" };
  return { claim: "none", reason: "unverified" };
}

function familyFromArchetype(raw: string | null | undefined): EquipmentFamily {
  if (!raw || !raw.trim()) return "unknown";
  const value = raw.trim().toLowerCase();
  if (value === "host" || value === "it-host") return "it-host";
  return FAMILIES.has(value as EquipmentFamily) ? value as EquipmentFamily : "unknown";
}

function knownOperating(modes: (string | null)[], state: string): OperatingMode {
  for (const mode of modes) {
    const parsed = operatingMode(mode);
    if (parsed.kind === "known") return parsed;
  }
  return operatingMode(state);
}

function feedMode(mode: string): FeedMode {
  if (mode === "simulated") return "simulated";
  if (mode === "live") return "live";
  return "unknown";
}

function qualityOf(raw: string | null | undefined): SampleQuality {
  if (raw === "good" || raw === "bad" || raw === "uncertain") return raw;
  if (raw == null || raw.trim() === "") return "missing";
  return "unspecified";
}

function blankToNull(value: string | null | undefined): string | null {
  if (value == null) return null;
  const text = value.trim();
  return text ? text : null;
}

function unitCheckFor(actual: string | null, expected: string | null): UnitCheck {
  if (!expected) return { actual, expected: null, result: "unchecked" };
  if (!actual || actual !== expected) return { actual, expected, result: "mismatch" };
  return { actual, expected, result: "match" };
}

function observation(input: {
  source: SpatialSource;
  signalId: string;
  machineRef: ResourceRef;
  scope: ResourceRef["scope"];
  generation: string;
  metricName: string;
  value: number | null;
  unit: string | null;
  originalUnit: string | null;
  quality: SampleQuality;
  observedAt: Instant;
  receivedAt: Instant | null;
  expectedCadenceMs: number | null;
  freshWithinMs: number | null;
  freshness: Freshness;
  unitCheck: UnitCheck;
}): Observation {
  const comparable = input.value !== null
    && input.freshness !== "untimed"
    && input.freshness !== "missing"
    && input.quality !== "bad"
    && input.quality !== "missing"
    && input.unitCheck.result !== "mismatch";
  return {
    ref: ref(input.source, "signal", input.signalId, input.scope, input.generation),
    machineRef: input.machineRef,
    metricName: input.metricName,
    value: input.value,
    unit: input.unit,
    originalUnit: input.originalUnit,
    quality: input.quality,
    observedAt: input.observedAt,
    receivedAt: input.receivedAt,
    expectedCadenceMs: input.expectedCadenceMs,
    freshWithinMs: input.freshWithinMs,
    freshness: input.freshness,
    unitCheck: input.unitCheck,
    comparable,
  };
}

function incidentLink(input: {
  source: SpatialSource;
  id: string;
  scope: ResourceRef["scope"];
  generation: string;
  machineRef: ResourceRef | null;
  status: string;
  lineLabel: string | null;
  text: string | null;
}): IncidentLink {
  const status = incidentStatus(input.status);
  return {
    ref: ref(input.source, "incident", input.id, input.scope, input.generation),
    machineRef: input.machineRef,
    status,
    visibleWhenFeedDown: status === "open" || status === "acknowledged",
    sourceName: SOURCE_NAME[input.source],
    lineLabel: input.lineLabel,
    displayLabel: "",
    text: input.text,
  };
}

function incidentStatus(raw: string): IncidentLink["status"] {
  const value = raw.trim().toLowerCase();
  if (value === "open" || value === "acknowledged" || value === "resolved" || value === "closed") return value;
  return "unknown";
}

function machineShell(input: Omit<MachineSummary, "disambiguatedLabel">): MachineSummary {
  return { ...input, disambiguatedLabel: "" };
}

function pack(machines: MachineSummary[], incidents: IncidentLink[]): { machines: MachineSummary[]; incidents: IncidentLink[] } {
  const labeled = labelMachines(machines);
  const relabeled = relabelIncidents(incidents, labeled);
  return {
    incidents: relabeled,
    machines: labeled.map((machine) => ({
      ...machine,
      incidents: relabeled.filter((item) => item.machineRef != null && sameResource(item.machineRef, machine.ref)),
    })),
  };
}

function labelMachines(machines: MachineSummary[]): MachineSummary[] {
  const counts = new Map<string, number>();
  const keys = machines.map((machine) => labelKey(machine));
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return machines.map((machine, index) => ({
    ...machine,
    disambiguatedLabel: disambiguatedLabel(
      machine.label,
      machine.lineLabel,
      machine.ref.source,
      machine.ref.scope,
      machine.ref.id,
      (counts.get(keys[index] ?? "") ?? 0) > 1,
    ),
  }));
}

function labelKey(machine: MachineSummary): string {
  return `${machine.label}\u001f${machine.lineLabel ?? ""}\u001f${machine.ref.source}\u001f${scopeCaption(machine.ref.scope)}`;
}

function relabelIncidents(incidents: IncidentLink[], machines: MachineSummary[]): IncidentLink[] {
  return incidents.map((item) => {
    const machine = item.machineRef ? lookupMachine(machines, item.machineRef) : null;
    const line = machine?.lineLabel ?? item.lineLabel;
    const label = machine?.disambiguatedLabel
      ?? disambiguatedLabel(item.text || item.ref.id, line, item.ref.source, item.ref.scope, item.ref.id, false);
    return { ...item, lineLabel: line, displayLabel: `${item.sourceName} incident · ${label}` };
  });
}

function monitorFor(machine: MachineSummary): MonitoringState {
  const sample = machine.observations.some((item) => item.quality === "bad")
    ? "bad"
    : machine.observations[0]?.freshness ?? "missing";
  const incidentOpen = machine.incidents.some((item) => item.visibleWhenFeedDown);
  const advisoryPresent = machine.advisories.some((item) => item.validity === "current");
  let attention: MonitoringState["attention"] = "unavailable";
  if (machine.health.claim === "attention" && machine.health.because === "incident") attention = "incident";
  else if (machine.health.claim === "none" && machine.health.reason === "missing" && machine.observations.length === 0) attention = "observing";
  else if (machine.health.claim === "attention") attention = "warning";
  else if (machine.health.claim === "clear") attention = "clear";
  else attention = "unknown";
  return {
    machineRef: machine.ref,
    configured: machine.forecast.state !== "unknown" || machine.observations.length > 0,
    sample,
    incidentOpen,
    advisoryPresent,
    transportDown: machine.connection === "offline",
    operating: machine.operating,
    connection: machine.connection,
    attention,
  };
}

function ref(
  source: SpatialSource,
  kind: ResourceRef["kind"],
  id: string,
  scope: AuthorizedScope,
  generation: string,
): ResourceRef {
  return { source, kind, id, scope, generation };
}

function deniedEnterprise(
  source: "enterprise-live" | "enterprise-twin",
  access: SourceAccess,
  scope: EnterpriseScope,
  generation: string,
): DisplayBundle | null {
  if (access.state === "allowed" && scope.membership === "active") return null;
  const effective: SourceAccess = scope.membership === "revoked" ? { state: "revoked", detail: "Membership is revoked." } : access;
  return blocked(source, scope, generation, effective);
}

function blocked(
  source: SpatialSource,
  scope: AuthorizedScope,
  generation: string,
  access: SourceAccess,
): DisplayBundle {
  const effective: SourceAccess = scope.membership === "revoked"
    ? { state: "revoked", detail: access.state === "revoked" ? access.detail : "Membership is revoked." }
    : access;
  const availability: Available<true> = effective.state === "allowed"
    ? { status: "forbidden", detail: "Membership is not active." }
    : effective.state === "revoked"
      ? { status: "revoked", detail: effective.detail }
      : { status: effective.state, detail: effective.detail };
  return emptyBundle(source, scope, generation, availability, deniedCapabilities(source, scope));
}

function emptyBundle(
  source: SpatialSource,
  scope: AuthorizedScope,
  generation: string,
  availability: Available<true>,
  capabilities: CapabilitySet,
): DisplayBundle {
  return {
    source,
    availability,
    scope,
    generation,
    serverTime: null,
    provenance: null,
    machines: [],
    incidents: [],
    advisories: [],
    evidence: [],
    monitoring: [],
    capabilities,
  };
}

function allows(permissions: readonly string[], key: string): boolean {
  return permissions.includes("*") || permissions.includes(key);
}

function capabilitiesForEnterprise(
  source: "enterprise-live" | "enterprise-twin",
  scope: EnterpriseScope,
  permissions: readonly string[],
  allowed: boolean,
): CapabilitySet {
  const open = allowed && scope.membership === "active";
  return {
    source,
    scope,
    canRead: open && allows(permissions, "twins:read"),
    canConnect: open && allows(permissions, "connectors:manage"),
    canDraftRule: open && allows(permissions, "workflows:create"),
    canApprove: open && allows(permissions, "workflows:approve"),
    canAcknowledgeIncident: open && allows(permissions, "incidents:manage"),
    canPublishHandover: open && allows(permissions, "handovers:create"),
    nativeActions: NATIVE_ACTIONS.filter((item) => item.client === "enterprise-live" || item.client === "enterprise-api"),
  };
}

function opsCapabilities(scope: AuthorizedScope, permissions: OperationsAdaptInput["permissions"]): CapabilitySet {
  const open = scope.membership === "active" && permissions != null;
  return {
    source: "operations",
    scope,
    canRead: Boolean(open && permissions?.readOperations),
    canConnect: Boolean(open && permissions?.manageSimulatorConnections),
    canDraftRule: Boolean(open && permissions?.draftProposals),
    canApprove: Boolean(open && permissions?.reviewAnotherAuthorsRevision),
    canAcknowledgeIncident: false,
    canPublishHandover: false,
    nativeActions: NATIVE_ACTIONS.filter((item) => item.client === "ops" || item.client === "v1"),
  };
}

function studioCapabilities(scope: AuthorizedScope, processRouterMounted: boolean): CapabilitySet {
  return {
    source: "studio",
    scope,
    canRead: scope.membership === "active",
    canConnect: false,
    canDraftRule: false,
    canApprove: false,
    canAcknowledgeIncident: false,
    canPublishHandover: false,
    nativeActions: NATIVE_ACTIONS.filter((item) => {
      if (item.client !== "studio-api") return false;
      if (!processRouterMounted && (item.id === "studio-handover" || item.id === "studio-incident")) return false;
      return true;
    }),
  };
}

function deniedCapabilities(source: SpatialSource, scope: AuthorizedScope): CapabilitySet {
  return {
    source,
    scope,
    canRead: false,
    canConnect: false,
    canDraftRule: false,
    canApprove: false,
    canAcknowledgeIncident: false,
    canPublishHandover: false,
    nativeActions: NATIVE_ACTIONS.filter((item) => item.client === clientFor(source) || (source === "operations" && item.client === "v1") || (source.startsWith("enterprise") && item.client === "enterprise-api")),
  };
}

function clientFor(source: SpatialSource): NativeAction["client"] {
  if (source === "enterprise-live") return "enterprise-live";
  if (source === "enterprise-twin") return "enterprise-api";
  if (source === "studio") return "studio-api";
  return "ops";
}

function verifiedHref(target: ResourceRef, intent: NavigationRequest["intent"]): string | null {
  if (target.source === "operations" && intent === "machine" && target.kind === "machine") {
    return `/ops/machines/${encodeURIComponent(target.id)}`;
  }
  if (target.source === "operations" && intent === "incident" && target.kind === "incident") {
    return `/incidents/${encodeURIComponent(target.id)}`;
  }
  return null;
}

function sameSourceWorkspace(source: SpatialSource, intent: NavigationRequest["intent"]): string {
  if (source === "enterprise-live" && intent === "incident") return "/?view=incidents";
  if (source === "enterprise-live" && intent === "handover") return "/operations";
  if (source === "enterprise-live") return "/";
  if (source === "enterprise-twin" && intent === "machine") return "/machine-twin";
  if (source === "enterprise-twin" && intent === "incident") return "/operations";
  if (source === "enterprise-twin" && intent === "handover") return "/operations";
  if (source === "enterprise-twin") return "/factory";
  if (source === "studio" && intent === "handover") return "/process#handover";
  if (source === "studio" && intent === "incident") return "/process";
  if (source === "studio") return "/machine";
  if (intent === "incident") return "/incidents";
  if (intent === "handover") return "/handover";
  if (intent === "machine") return "/ops/machines";
  return "/ops";
}

function linkLabel(request: NavigationRequest): string {
  const source = request.target?.source ?? request.targetSource;
  const scope = request.target?.scope ?? request.origin.scope;
  const id = request.target?.id ?? request.origin.id;
  return disambiguatedLabel(request.displayLabel, request.lineLabel, source, scope, id, false);
}

function isKnownPair(mapping: StoredMapping): boolean {
  const studio = mapping.from.source === "studio" ? mapping.from : mapping.to.source === "studio" ? mapping.to : null;
  const operations = mapping.from.source === "operations" ? mapping.from : mapping.to.source === "operations" ? mapping.to : null;
  if (!studio || !operations) return false;
  return studio.id === STUDIO_M12_MACHINE_ID && operations.id === OPS_M12_ASSET_ID && studio.scope.kind === "studio" && operations.scope.kind === "operations";
}

function matchedMapping(mapping: StoredMapping | null, origin: ResourceRef, target: ResourceRef): boolean {
  if (!mapping || !mapping.bridgeActive || !isKnownPair(mapping)) return false;
  const forward = mapping.from.source === origin.source
    && mapping.from.id === origin.id
    && compareScope(mapping.from.scope, origin.scope) === "same"
    && mapping.to.source === target.source
    && mapping.to.id === target.id
    && compareScope(mapping.to.scope, target.scope) === "same";
  const reverse = mapping.to.source === origin.source
    && mapping.to.id === origin.id
    && compareScope(mapping.to.scope, origin.scope) === "same"
    && mapping.from.source === target.source
    && mapping.from.id === target.id
    && compareScope(mapping.from.scope, target.scope) === "same";
  return forward || reverse;
}
