/**
 * Shared display model for later spatial phases.
 * These types describe one source at a time. They are not a merged store.
 * A display label is never an identity.
 */

export type SpatialSource = "enterprise-live" | "enterprise-twin" | "studio" | "operations";

export type ResourceKind = "machine" | "signal" | "incident" | "advisory" | "evidence" | "handover" | "rule" | "ticket";

export type MembershipState = "active" | "revoked" | "unknown";

/** Enterprise live and enterprise twin both require an organization. They are still different sources. */
export interface EnterpriseScope {
  kind: "enterprise";
  organizationId: string;
  /** Session membership generation. Not an organization id and not a resource id. */
  membershipRevision: string;
  membership: MembershipState;
}

/** Operations requires a site and, when the principal is line-restricted, that line. */
export interface OperationsScope {
  kind: "operations";
  siteId: string;
  lineId: string | null;
  lineRestricted: boolean;
  subject: string;
  membership: MembershipState;
}

/** Studio keeps the signed-in account. It is not an enterprise org and not a v1 site. */
export interface StudioScope {
  kind: "studio";
  accountId: string;
  membership: MembershipState;
}

export type AuthorizedScope = EnterpriseScope | OperationsScope | StudioScope;

export interface ResourceRef {
  source: SpatialSource;
  kind: ResourceKind;
  /** Opaque id from that source. Never a display label. */
  id: string;
  scope: AuthorizedScope;
  /**
   * Generation captured with the response that produced this ref.
   * Identity ignores it. Stale-response checks do not.
   */
  generation: string;
}

export type UnavailableStatus = "missing" | "forbidden" | "unsupported" | "stale" | "offline" | "revoked";

export type Available<T> =
  | { status: "ready"; value: T }
  | { status: UnavailableStatus; detail: string };

export type TimestampUnit = "unix-seconds" | "unix-milliseconds" | "iso-8601";

export type TimeBasis = "source-observed" | "receipt" | "server" | "unknown";

/** One normalized instant. epochMs is null when the source gave no parseable time. Zero is a real instant. */
export interface Instant {
  epochMs: number | null;
  raw: string | number | null;
  unit: TimestampUnit | "absent";
  basis: TimeBasis;
}

export type Freshness = "fresh" | "delayed" | "stale" | "untimed" | "missing" | "undetermined";

export type SampleQuality = "good" | "bad" | "uncertain" | "unspecified" | "missing";

export interface UnitCheck {
  actual: string | null;
  expected: string | null;
  result: "match" | "mismatch" | "unchecked";
}

export interface Observation {
  ref: ResourceRef;
  machineRef: ResourceRef;
  /** Original metric name or source signal key. Not a renamed display title. */
  metricName: string;
  /** Finite measurement. Null stays null. Zero and negatives are preserved. */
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
  /** False when the value must not be compared with a limit. */
  comparable: boolean;
}

export type OperatingMode =
  | { kind: "known"; value: "running" | "stopped" | "idle" }
  | { kind: "unknown" }
  | { kind: "unsupported"; raw: string };

export type ConnectionState = "connected" | "offline" | "degraded" | "unknown" | "forbidden";

export type FeedMode = "live" | "simulated" | "unknown";

export type HealthClaim =
  | { claim: "clear"; basis: string }
  | { claim: "attention"; because: "incident" | "advisory" | "bad-quality" | "unit-mismatch" }
  | {
      claim: "none";
      reason: "missing" | "forbidden" | "unsupported" | "stale" | "untimed" | "offline" | "unverified" | "revoked" | "delayed" | "undetermined";
    };

export type SeverityClaim =
  | { level: "none" }
  | { level: "info" | "warning" | "critical"; basis: string }
  | { level: "unavailable"; reason: string };

export type ForecastReason =
  | "no-approved-limit"
  | "limits-unverified"
  | "incompatible-revision"
  | "stale"
  | "unsupported"
  | "forecast-not-ready"
  | "not-a-forecast-source";

export type ForecastEligibility =
  | { state: "eligible"; basis: string }
  | { state: "ineligible"; reason: ForecastReason }
  | { state: "unknown" };

export type ModelAvailability =
  | { state: "missing" }
  | { state: "present"; illustrative: true; partsVerified: false }
  | { state: "illustrative"; partsVerified: false }
  | { state: "unsupported" };

/** No surveyed plant coordinates exist in this checkout. */
export type Placement = "unsurveyed" | "unknown" | "none";

export type EquipmentFamily =
  | "press"
  | "cnc"
  | "robot"
  | "conveyor"
  | "reactor"
  | "furnace"
  | "turbine"
  | "rack"
  | "loom"
  | "it-host"
  | "unknown";

export interface DeploymentCompatibility {
  state: "compatible" | "incompatible" | "unknown" | "missing" | "unsupported";
  deployedRevision: number | null;
  expectedRevision: number | null;
  detail: string;
}

export interface IncidentLink {
  ref: ResourceRef;
  machineRef: ResourceRef | null;
  status: "open" | "acknowledged" | "resolved" | "closed" | "unknown";
  /** Open and acknowledged rows stay listed when the feed is stale or offline. */
  visibleWhenFeedDown: boolean;
  sourceName: string;
  lineLabel: string | null;
  displayLabel: string;
  text: string | null;
}

export interface Advisory {
  ref: ResourceRef;
  machineRef: ResourceRef;
  kind: string;
  text: string | null;
  asOf: Instant;
  validity: "current" | "expired" | "withheld" | "unsupported" | "unknown";
  limits: "approved" | "pending" | "missing" | "unverified" | "unknown";
  /** Operations advisories set this false. A draft SAP note is not an opened ticket. */
  opensTicket: false;
  ticket: "none" | "draft-not-delivered" | "demo-record" | "unknown";
  severity: SeverityClaim;
}

export interface MachineSummary {
  ref: ResourceRef;
  /** Display only. Equality uses ref, not this string. */
  label: string;
  disambiguatedLabel: string;
  lineId: string | null;
  lineLabel: string | null;
  equipmentFamily: EquipmentFamily;
  operating: OperatingMode;
  connection: ConnectionState;
  feedMode: FeedMode;
  health: HealthClaim;
  severity: SeverityClaim;
  forecast: ForecastEligibility;
  model: ModelAvailability;
  placement: Placement;
  observations: Observation[];
  incidents: IncidentLink[];
  advisories: Advisory[];
  deployment: DeploymentCompatibility;
}

export interface MonitoringState {
  machineRef: ResourceRef;
  configured: boolean;
  sample: Freshness | "bad";
  incidentOpen: boolean;
  advisoryPresent: boolean;
  transportDown: boolean;
  operating: OperatingMode;
  connection: ConnectionState;
  /** Independent of selection and of any health score. */
  attention: "incident" | "observing" | "unknown" | "warning" | "clear" | "unavailable";
}

export interface SceneSelection {
  machineRef: ResourceRef | null;
  signalRef: ResourceRef | null;
  reason: "user" | "deep-link" | "none";
}

export interface EvidenceRef {
  ref: ResourceRef;
  role: "reading" | "lesson" | "incident" | "replay" | "limit" | "citation" | "repair" | "unsupported";
  label: string;
  availability: Available<true>;
}

export interface NativeAction {
  id: string;
  label: string;
  method: "GET" | "POST" | "PATCH";
  /** Existing path. This module does not call it. */
  path: string;
  client: "enterprise-live" | "enterprise-api" | "studio-api" | "ops" | "v1";
}

export interface CapabilitySet {
  source: SpatialSource;
  scope: AuthorizedScope;
  canRead: boolean;
  canConnect: boolean;
  canDraftRule: boolean;
  canApprove: boolean;
  canAcknowledgeIncident: boolean;
  canPublishHandover: boolean;
  nativeActions: NativeAction[];
}

export interface DisplayBundle {
  source: SpatialSource;
  availability: Available<true>;
  scope: AuthorizedScope;
  generation: string;
  serverTime: Instant | null;
  provenance: string | null;
  machines: MachineSummary[];
  incidents: IncidentLink[];
  advisories: Advisory[];
  evidence: EvidenceRef[];
  monitoring: MonitoringState[];
  capabilities: CapabilitySet;
}

export type SourceAccess =
  | { state: "allowed" }
  | { state: "forbidden"; detail: string }
  | { state: "offline"; detail: string }
  | { state: "missing"; detail: string }
  | { state: "revoked"; detail: string };

export interface ScopedEnvelope<T> {
  scope: AuthorizedScope;
  generation: string;
  body: T;
}

export type AcceptResult<T> =
  | { ok: true; body: T }
  | { ok: false; reason: "stale" | "scope-mismatch" | "revoked" | "forbidden"; detail: string };

export interface StoredMapping {
  provenance: "integration.asset_key";
  /** integration.dispatch runs only when the API is integrated. Default workstation bridge is off. */
  bridgeActive: boolean;
  from: { source: SpatialSource; id: string; scope: AuthorizedScope };
  to: { source: SpatialSource; id: string; scope: AuthorizedScope };
}

export interface NavigationRequest {
  intent: "machine" | "incident" | "handover" | "workspace";
  origin: ResourceRef;
  targetSource: SpatialSource;
  /** Specific resource in the destination. Null asks only for the other workspace. */
  target: ResourceRef | null;
  /** Access to that resource. A presentation flag is not access. */
  destinationAllowed: boolean;
  /** Access to the destination workspace when no resource id is transferred. */
  workspaceAllowed: boolean;
  mapping: StoredMapping | null;
  displayLabel: string;
  lineLabel: string | null;
}

export type NavigationResult =
  | { kind: "verified"; href: string; label: string; ref: ResourceRef; carriesResourceId: true }
  | { kind: "workspace-only"; href: string; label: string; carriesResourceId: false; reason: string }
  | {
      kind: "unavailable";
      reason: "scope-mismatch" | "forbidden" | "revoked" | "unmapped" | "bridge-inactive" | "missing" | "unsupported";
      detail: string;
    };

export interface RefreshRecord {
  source: SpatialSource | "enterprise-session";
  owner: string;
  clientInterval: string;
  serverInterval: string;
  spatialPoller: "none";
}

export interface EnterpriseLiveSignal {
  name: string;
  value?: number | null;
  unit?: string | null;
  fresh?: boolean;
  available?: boolean;
  /** Unix seconds from feed.latest.ts. Absent is not zero. */
  ts?: number | null;
}

export interface EnterpriseLiveAsset {
  id: string;
  label: string;
  source: string;
  key: string;
  line: string | null;
  mode: string;
  name: string;
  has_model: boolean;
  signals: EnterpriseLiveSignal[];
}

/** Shape returned by GET /v1/enterprise/live/workspace. The page keeps this type private. */
export interface EnterpriseLiveWorkspace {
  lines: { id: string; label: string }[];
  sources: { id: string; name: string; kind: string }[];
  assets: EnterpriseLiveAsset[];
  chart: [number, number][];
  gap: number | null;
  rules: {
    id: string;
    asset: string;
    name: string;
    status: string;
    author: string;
    spec?: { signal?: string; unit?: string; threshold?: number };
  }[];
  incidents: { id: string; asset: string; status: string; text: string; created: string | number | null }[];
}

/** Wire node from KG serialize_node plus forecast rows. Not MachineAsset. */
export interface EnterpriseTwinNode {
  id: string;
  org_id?: string | null;
  node_type?: string | null;
  label?: string | null;
  site_id?: string | null;
  line_id?: string | null;
  archetype?: string | null;
  status?: string | null;
  health_score?: number | null;
  rul_hours?: number | null;
  position?: { x?: number; y?: number; z?: number } | null;
  geometry_spec?: unknown | null;
  properties?: Record<string, unknown> | null;
  forecasts?: {
    id?: string;
    signal_name?: string | null;
    health_score?: number | null;
    severity?: string | null;
    drift_score?: number | null;
    draft_sap_notification_id?: string | null;
    computed_at?: string | null;
  }[];
}

export interface EnterpriseLiveAdaptInput {
  access: SourceAccess;
  scope: EnterpriseScope;
  generation: string;
  nowMs: number;
  workspace: EnterpriseLiveWorkspace | null;
  /** Documented server loop. Null when the caller does not want a cadence claim. */
  expectedCadenceMs: number | null;
  permissions: readonly string[];
}

export interface EnterpriseTwinAdaptInput {
  access: SourceAccess;
  scope: EnterpriseScope;
  generation: string;
  nowMs: number;
  nodes: EnterpriseTwinNode[];
  permissions: readonly string[];
  provenance: string | null;
}

export interface StudioReadingWire {
  id: number;
  metric: string;
  value: number | null;
  recorded_at: string | null;
  source: string;
}

export interface StudioIncidentWire {
  id: number;
  incident_key: string;
  status: string;
  metric: string;
  alert_message: string;
  created_at: string | null;
  evidence_citations?: {
    record_id: string;
    title: string;
    record_type: string;
    reviewed_by: string | null;
  }[];
}

export interface StudioTicketWire {
  id: number;
  ticket_key: string;
  status: string;
  incident_id: number;
}

export interface StudioWorkspaceWire {
  machine: { id: string; name: string; line: string; status: string } | null;
  readings: StudioReadingWire[];
  incidents: StudioIncidentWire[];
  tickets: StudioTicketWire[];
}

export interface StudioAdaptInput {
  access: SourceAccess;
  scope: StudioScope;
  generation: string;
  nowMs: number;
  workspace: StudioWorkspaceWire | null;
  /** Page interval. Not started here. Null leaves timestamped rows undetermined rather than fresh. */
  expectedCadenceMs: number | null;
  freshWithinMs: number | null;
  /** Process routes are unmounted when INTEGRATED. Unknown stays false. */
  processRouterMounted: boolean;
}

export interface OperationsReadingWire {
  signalId: string;
  code: string;
  unit: string | null;
  quality: string | null;
  status: string;
  value: string | null;
  observedAt: string | null;
  ageSeconds: number | null;
  mode: string | null;
  /** Present on the telemetry wire. The ops client type omits it. */
  originalUnit?: string | null;
  /** Present on the telemetry wire. The ops client type omits it. */
  receivedAt?: string | null;
  source: {
    connectionId?: string;
    kind?: string;
    name?: string;
    transport?: string;
    simulator?: boolean;
  } | null;
}

export interface OperationsMonitorWire {
  primary: "incident" | "observing" | "unknown" | "warning" | "normal";
  label: string;
  stale: boolean;
  transportDown: boolean;
  advisory: boolean;
  pendingExcursion: boolean;
}

export interface OperationsAssetWire {
  assetId: string;
  code: string;
  lineId: string;
  state: string;
  monitor?: OperationsMonitorWire;
  signals: OperationsReadingWire[];
}

export interface OperationsIncidentWire {
  incidentId: string;
  assetId: string | null;
  signalId: string | null;
  state: string;
  openedAt: string | null;
}

export interface OperationsSnapshotWire {
  serverTime: string | null;
  assets: OperationsAssetWire[];
  incidents: OperationsIncidentWire[];
  provenance?: { source?: string } | null;
}

export interface OperationsLimitWire {
  signalId: string;
  unit: string | null;
  approved: boolean;
  revision: number;
}

export interface OperationsBindingWire {
  signalId: string;
  unit: string | null;
  revision: number;
  status: string;
}

export interface OperationsDeploymentWire {
  signalId: string;
  revision: number;
  status: string;
}

export interface OperationsPredictionWire {
  predictionId: string;
  assetId: string;
  signalId: string;
  revision: number | null;
  kind: string;
  asOf: string | null;
  validity: string;
  expired: boolean;
  unit: string | null;
  limitValue: string | null;
  reasonText: string | null;
  opensTicket: false;
}

export interface OperationsDossierWire {
  assetId: string;
  machineClass: string | null;
  illustrativeModel: boolean;
  limits: OperationsLimitWire[];
  bindings: OperationsBindingWire[];
  deployments: OperationsDeploymentWire[];
  predictions: OperationsPredictionWire[];
}

export interface OperationsAdaptInput {
  access: SourceAccess;
  scope: OperationsScope;
  generation: string;
  nowMs: number;
  /** Server context. Site, line, and subject must match the scope. */
  contextSiteId: string | null;
  contextLineId: string | null;
  contextLineRestricted: boolean | null;
  contextSubject: string | null;
  snapshot: OperationsSnapshotWire | null;
  dossiers: OperationsDossierWire[];
  lineLabels: Readonly<Record<string, string>>;
  permissions: {
    readOperations: boolean;
    manageSimulatorConnections: boolean;
    draftProposals: boolean;
    reviewAnotherAuthorsRevision: boolean;
  } | null;
  /**
   * Ops topology types this as the literal false.
   * False blocks forecast eligibility. Null means the caller did not consult topology.
   */
  forecastReady: boolean | null;
}
