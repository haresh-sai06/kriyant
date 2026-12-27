/**
 * Network client for /v1/ops.
 * A failed request throws. This module does not read or write mock incidents.
 */

import type { DiscoveryReport, ReviewDevice } from "./discovery";
import type { OpsConnection, OpsContext, OpsErrorBody, OpsPage } from "./types";

export interface OpsMonitor {
  primary: "incident" | "observing" | "unknown" | "warning" | "normal";
  label: string;
  stale: boolean;
  transportDown: boolean;
  advisory: boolean;
  pendingExcursion: boolean;
}

export interface OpsSnapshot {
  serverTime: string;
  assets: {
    assetId: string;
    code: string;
    lineId: string;
    state: string;
    monitor?: OpsMonitor;
    signals: {
      signalId: string;
      code: string;
      unit: string;
      quality: string | null;
      status: string;
      value: string | null;
      observedAt: string | null;
      ageSeconds: number | null;
      mode: string | null;
      source: {
        connectionId?: string;
        kind?: string;
        name?: string;
        transport?: string;
        simulator?: boolean;
      } | null;
    }[];
  }[];
  incidents: {
    incidentId: string;
    assetId: string | null;
    signalId: string | null;
    state: string;
    openedAt: string | null;
  }[];
}

export interface OpsTopology {
  lineId: string | null;
  lineCode?: string;
  needsLine: boolean;
  lines: { lineId: string; code: string; name: string }[];
  structuralRevision: number | null;
  reviewed: boolean;
  suggested: boolean;
  nodes: {
    assetId: string;
    code: string;
    lineId: string;
    machineClass: string | null;
    profileRevision: number | null;
    activeBindings: number;
    linked: boolean;
  }[];
  edges: { edgeId: string; fromAssetId: string; toAssetId: string; relation: string; revision: number }[];
  placements: { assetId: string; x: number; y: number }[];
  unlinkedAssetIds: string[];
  timeAboveLimit: null;
  forecastReady: false;
}

export interface OpsDiscovery {
  discoveryRunId: string;
  connectionId: string;
  identity: string;
  demo: boolean;
  dictionaryVersion: string;
  devices: ReviewDevice[];
  bands: { exact: number; suggested: number; unresolved: number };
  report: DiscoveryReport;
  suggestedTopology: { reviewed: boolean; source?: string; edges?: unknown[] } | null;
  productionConnectionConfirmed: boolean;
}

export interface OpsResult<T> {
  data: T;
  requestId: string | null;
  provenance: string | null;
  provenanceMissing: boolean;
}

export class OpsClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId: string | null;
  readonly requestId: string | null;
  readonly details: OpsErrorBody["details"] | null;

  constructor(
    status: number,
    code: string,
    message: string,
    traceId: string | null,
    requestId: string | null,
    details: OpsErrorBody["details"] | null = null,
  ) {
    super(message);
    this.name = "OpsClientError";
    this.status = status;
    this.code = code;
    this.traceId = traceId;
    this.requestId = requestId;
    this.details = details;
  }
}

export interface OpsRequest {
  path: string;
  method?: string;
  subject: string;
  body?: unknown;
  signal?: AbortSignal;
  requestId?: string;
}

type FetchFn = typeof fetch;

function baseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
  return raw === "same-origin" ? "" : raw.replace(/\/$/, "");
}

export function opsErrorFromResponse(status: number, payload: unknown, requestId: string | null): OpsClientError {
  const body = payload && typeof payload === "object" ? (payload as OpsErrorBody) : undefined;
  const code = body?.code || (status === 0 ? "network" : "invalid");
  const message = body?.message || "Operations request failed.";
  return new OpsClientError(status, code, message, body?.traceId ?? null, requestId, body?.details ?? null);
}

export async function opsRequest<T>(
  input: OpsRequest,
  fetcher: FetchFn = globalThis.fetch,
): Promise<OpsResult<T>> {
  const requestId = input.requestId ?? crypto.randomUUID();
  let response: Response;
  try {
    response = await fetcher(`${baseUrl()}${input.path}`, {
      method: input.method ?? "GET",
      signal: input.signal,
      credentials: "include",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${input.subject}`,
        "X-Demo-User": input.subject,
        "X-Request-Id": requestId,
        ...((input.method ?? "GET") === "GET"
          ? {}
          : { "Idempotency-Key": input.requestId ?? requestId }),
        ...(input.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: input.body === undefined ? undefined : JSON.stringify(input.body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new OpsClientError(0, "aborted", "The operations request was aborted.", null, requestId);
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new OpsClientError(0, "aborted", "The operations request was aborted.", null, requestId);
    }
    throw new OpsClientError(0, "network", "Operations request failed.", null, requestId);
  }
  const echoed = response.headers.get("x-request-id") ?? requestId;
  const provenance = response.headers.get("x-data-provenance");
  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    throw opsErrorFromResponse(response.status, payload, echoed);
  }
  const data = payload as T;
  const embedded =
    data && typeof data === "object" && "provenance" in data
      ? (data as { provenance?: { source?: string } }).provenance?.source
      : undefined;
  return {
    data,
    requestId: echoed,
    provenance: provenance ?? embedded ?? null,
    provenanceMissing: !provenance && !embedded,
  };
}

export function getOpsContext(subject: string, signal?: AbortSignal): Promise<OpsResult<OpsContext>> {
  return opsRequest<OpsContext>({ path: "/v1/ops/context", subject, signal });
}

export function listOpsConnections(
  subject: string,
  signal?: AbortSignal,
): Promise<OpsResult<OpsPage<OpsConnection>>> {
  return opsRequest<OpsPage<OpsConnection>>({ path: "/v1/ops/connections", subject, signal });
}

export function getOpsConnection(subject: string, connectionId: string, signal?: AbortSignal) {
  return opsRequest<OpsConnection>({ path: `/v1/ops/connections/${connectionId}`, subject, signal });
}

export interface OpsDiagnostics {
  connectionId: string;
  identity: string;
  simulator: boolean;
  transportState: string;
  lastContactAt: string | null;
  lastHeartbeatAt: string | null;
  events: { processed: number; duplicate: number; quarantined: number; rejected: number };
  activeMappings: number;
  mappings: { bindingId: string; assetId: string; signalId: string; tag: string; unit: string }[];
  workerHeartbeat: { workerId: string; kind: string; beatAt: string } | null;
  latestAnalysis: { analysisId: string; assetId: string; status: string; pipelineId: string | null; revision: number | null; updatedAt: string } | null;
  errors: { source: string; jobId?: string; message: string }[];
  recovery?: {
    reported: boolean;
    live: number | null;
    delayed: number | null;
    gaps: number | null;
    overflow: number | null;
    deadLetters: number | null;
    state: string;
    lastRecoveryAt: string | null;
    fixture?: boolean | null;
    preview?: { deviceKey: string | null; tag: string | null; value: unknown; unit: string | null; quality: string | null; observedAt: string | null; fixture?: boolean }[];
  };
  asset: {
    assetId: string;
    code: string | null;
    incidentId: string | null;
    incidentState: string | null;
    deploymentId: string | null;
    deploymentStatus: string | null;
    href: { asset: string; incident: string | null; pipeline: string | null };
  } | null;
  freshness: { display: string; excursionGapS: number; customGap: boolean };
}

export function getOpsDiagnostics(subject: string, connectionId: string, assetId?: string, signal?: AbortSignal) {
  const query = assetId ? `?assetId=${encodeURIComponent(assetId)}` : "";
  return opsRequest<OpsDiagnostics>({ path: `/v1/ops/connections/${connectionId}/diagnostics${query}`, subject, signal });
}

export function listOpsAdapters(subject: string, signal?: AbortSignal) {
  return opsRequest<{ items: { id: string; adapter: string; label: string; sourceRef: string; note: string; installed: boolean; fixture?: boolean }[]; serial: { enabled: boolean; reason: string } }>({
    path: "/v1/ops/adapters",
    subject,
    signal,
  });
}

export function importOpsMapping(
  subject: string,
  connectionId: string,
  body: { points: { deviceKey: string; tag: string; unit: string; scale?: number; quality?: string }[] },
  signal?: AbortSignal,
) {
  return opsRequest<{ stored: boolean; validationErrors: string[]; discoveryRunId: string | null }>({
    path: `/v1/ops/connections/${connectionId}/mapping`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function createOpsConnection(
  subject: string,
  body: { name: string; kind: "simulator" | "external_gateway"; lineId: string; industryHint: string; transportState: "unknown"; adapterId?: string; sourceRef?: string },
  signal?: AbortSignal,
) {
  return opsRequest<OpsConnection>({ path: "/v1/ops/connections", method: "POST", subject, body, signal });
}

export function mutateOpsConnection(
  subject: string,
  connectionId: string,
  action: "test" | "discover" | "pause" | "resume",
  signal?: AbortSignal,
) {
  return opsRequest<Record<string, unknown>>({
    path: `/v1/ops/connections/${connectionId}/${action}`,
    method: "POST",
    subject,
    body: {},
    signal,
  });
}

export function getOpsDiscovery(subject: string, discoveryId: string, signal?: AbortSignal) {
  return opsRequest<OpsDiscovery>({ path: `/v1/ops/discoveries/${discoveryId}`, subject, signal });
}

export function patchOpsCandidate(
  subject: string,
  candidateId: string,
  body: { expectedRevision: number; declaredUnit?: string; include?: boolean; ignoreReason?: string },
  signal?: AbortSignal,
) {
  return opsRequest<OpsDiscovery["devices"][number]["candidates"][number]>({
    path: `/v1/ops/candidates/${candidateId}`,
    method: "PATCH",
    subject,
    body,
    signal,
  });
}

export function confirmOpsDiscovery(
  subject: string,
  discoveryId: string,
  body: {
    confirmExact?: boolean;
    candidateIds?: string[];
    expectedRevisions?: Record<string, number>;
    productionConnectionConfirmed?: boolean;
    acknowledgeRemap?: boolean;
    manualDevices?: { deviceKey: string; label: string; machineClass: string; tags: { tagKey: string; unit: string; canonical: string }[] }[];
  },
  signal?: AbortSignal,
) {
  return opsRequest<{
    partial: boolean;
    profiles: string[];
    report: DiscoveryReport;
    productionConnectionConfirmed: boolean;
    suggestedTopologyReviewed: boolean;
    unresolvedDevices: string[];
  }>({
    path: `/v1/ops/discoveries/${discoveryId}/confirm`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function analyzeOpsFleet(subject: string, signal?: AbortSignal) {
  return opsRequest<{ queued: number; externalModel: boolean }>({
    path: "/v1/ops/assets/analyze",
    method: "POST",
    subject,
    body: {},
    signal,
  });
}

export function getOpsSnapshot(subject: string, signal?: AbortSignal) {
  return opsRequest<OpsSnapshot>({ path: "/v1/ops/snapshot", subject, signal });
}

export function getOpsTopology(subject: string, lineId: string | null, signal?: AbortSignal) {
  const query = lineId ? `?lineId=${encodeURIComponent(lineId)}` : "";
  return opsRequest<OpsTopology>({ path: `/v1/ops/topology${query}`, subject, signal });
}

export function placeOpsTopology(
  subject: string,
  body: { lineId: string; expectedRevision: number; placements: { assetId: string; x: number; y: number }[] },
  signal?: AbortSignal,
) {
  return opsRequest<{ structuralRevision: number; placements: { assetId: string; x: number; y: number }[] }>({
    path: "/v1/ops/topology",
    method: "PATCH",
    subject,
    body,
    signal,
  });
}

export interface OpsPipelineSummary {
  pipelineId: string;
  assetId: string;
  assetCode: string | null;
  lineId: string;
  connectionId?: string | null;
  revision: number | null;
  headRevision?: number | null;
  status: string | null;
  plannerLabel: string | null;
  reason: string | null;
  demo: boolean;
  sourceIdentity: string | null;
  activated: false;
  activatedRevision: number | null;
  recordKind?: "draft" | "active" | "rejected" | "analysis";
  unresolved?: boolean;
}

export interface OpsAnalysisSummary {
  analysisId: string;
  status: string;
  connectionId: string | null;
  counts: Record<string, number>;
  blocked: { assetId: string; status: string; reason: string | null }[];
  recordKind: "analysis";
  activated: false;
}

export interface OpsPipelineRevision {
  pipelineId: string;
  revision: number;
  assetId: string;
  status: string;
  plannerLabel: string | null;
  plannerVersion: string;
  author: string;
  contentDigest: string;
  explanations: string[];
  questions: string[];
  nextSteps: string[];
  blockedActions: string[];
  unsupportedRequirements: { code?: string; message?: string }[];
  validationFailures: { code?: string; message?: string; signalId?: string }[];
  nodes: FlowNode[];
  edges?: FlowEdge[];
  inputs: { signalId: string; metric?: string; unit?: string; role?: string }[];
  demo: boolean;
  sourceIdentity: string | null;
  activated: false;
  activatedRevision: number | null;
  deployable?: false;
  execution: "none";
  executionPreview?: { nodeId: string; kind: string; runs: false; support: string; reason: string }[];
  summary?: string;
  fieldErrors?: { nodeId?: string; field?: string; code?: string; message?: string }[];
  headRevision?: number;
  assetCode?: string | null;
  recordKind?: string;
  rejectReason?: string | null;
  compare?: { nodeId?: string; field?: string; change?: string; before?: unknown; after?: unknown; from?: string; to?: string }[];
  externalModel: boolean;
  observation?: unknown;
}

export interface FlowNode {
  id: string;
  kind: string;
  execution?: string;
  limitRef?: string;
  signalId?: string;
  unit?: string;
  metric?: string;
  durationS?: number;
  windowS?: number;
  window?: number;
  text?: string;
  input?: string;
  dimension?: string;
  bindingId?: string;
  revision?: number;
}

export interface FlowEdge {
  from: string;
  to: string;
}

export function listOpsPipelines(subject: string, signal?: AbortSignal) {
  return opsRequest<{ items: OpsPipelineSummary[]; activated: false }>({
    path: "/v1/ops/pipelines",
    subject,
    signal,
  });
}

export function getOpsPipelineRevision(
  subject: string,
  pipelineId: string,
  revision: number,
  signal?: AbortSignal,
  compare?: number,
) {
  const query = compare == null ? "" : `?compare=${compare}`;
  return opsRequest<OpsPipelineRevision>({
    path: `/v1/ops/pipelines/${pipelineId}/revisions/${revision}${query}`,
    subject,
    signal,
  });
}

export function getOpsPipeline(subject: string, pipelineId: string, signal?: AbortSignal) {
  return opsRequest<{
    pipelineId: string;
    assetId: string;
    assetCode: string | null;
    headRevision: number;
    activatedRevision: number | null;
    activated: false;
    connectionId: string | null;
    revisions: { revision: number; status: string; author: string; contentDigest: string }[];
    blocks: { id: string; execution: string; executable: boolean }[];
  }>({
    path: `/v1/ops/pipelines/${pipelineId}`,
    subject,
    signal,
  });
}

export function postOpsRevision(
  subject: string,
  pipelineId: string,
  body: {
    expectedRevision: number;
    baseRevision: number;
    nodes: FlowNode[];
    edges: FlowEdge[];
    duplicate?: boolean;
    reapply?: boolean;
  },
  signal?: AbortSignal,
) {
  return opsRequest<OpsPipelineRevision>({
    path: `/v1/ops/pipelines/${pipelineId}/revisions`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export interface OpsReplay {
  replayId: string;
  revision: number;
  inputLabel: string;
  inputWindow: { from: string; to: string } | null;
  samplesRead: number;
  samplesExcludedCount: number;
  timeAboveThresholdS: number;
  resets: { at: string; reason: string }[];
  wouldOpen: { observedAt: string; elapsedS: number }[];
  timeline: {
    observedAt: string;
    value: string;
    quality: string;
    above?: boolean;
    excluded?: boolean;
    wouldOpen?: boolean;
    reset?: string | null;
    elapsedS?: number | null;
  }[];
  notice: string;
  comparison: { activeVersionId: string | null; reason?: string; wouldOpen?: { observedAt: string }[] } | null;
  liveMutations: false;
}

export interface OpsActivation {
  pipelineId: string;
  headRevision: number | null;
  activatedRevision: number | null;
  activationCas: number;
  authorId: string | null;
  compile: {
    acceptable: boolean;
    demoReference?: boolean;
    demoNotice?: string | null;
    errors?: { message: string }[];
    deferred?: { nodeId: string; reason: string }[];
    targets?: { signalId: string; unit: string; durationS: number; limitValue: string; actions: string[] }[];
  } | null;
  submission: { decision: string; replayId: string; reason: string } | null;
  deployment: {
    deploymentId: string;
    revision: number;
    status: string;
    versionId: string;
    watermarkAt: string;
    evaluation: { lastEventAt: string | null; highSince: string | null; armed: boolean } | null;
    incidents: { incidentId: string; state: string; openedAt: string }[];
    summary: { mockErp?: string; machineWrite?: boolean };
  } | null;
  limitReviews: {
    limitReviewId: string;
    status: string;
    value: string;
    unit: string;
    durationS: number;
    limitId: string | null;
    demoReference: boolean;
    citation: string;
    signalId: string;
  }[];
}

export function getOpsActivation(subject: string, pipelineId: string, signal?: AbortSignal) {
  return opsRequest<OpsActivation>({ path: `/v1/ops/pipelines/${pipelineId}/activation`, subject, signal });
}

export interface AttentionBoard {
  assetCount: number;
  noAssets: boolean;
  reviewer: boolean;
  queue: {
    kind: "incident" | "telemetry" | "forecast";
    href: string;
    incidentId?: string;
    predictionId?: string;
    assetId?: string | null;
    assetCode?: string | null;
    state?: string;
    label?: string;
    reasonText?: string;
    primary?: string;
    opensTicket?: boolean;
  }[];
  graph: { assetId: string; code: string; primary: string; label: string; href: string }[];
  approvals: { kind: string; id: string; revision: number; href: string; label: string }[];
  connections: {
    connectionId: string;
    name: string;
    kind: string;
    simulator: boolean;
    status: string;
    transportState: string;
    href: string;
  }[];
  serverTime: string;
}

export function getAttention(subject: string, signal?: AbortSignal) {
  return opsRequest<AttentionBoard>({ path: "/v1/ops/attention", subject, signal });
}

export interface AdvisoryFeedback {
  feedbackId: string;
  predictionId: string;
  rating: string;
  findingRef: string | null;
  note: string | null;
  retrains: boolean;
  editsLessons: boolean;
  effect: string;
}

export function liveGet<T>(subject: string, path: string, signal?: AbortSignal) {
  return opsRequest<T>({ path, subject, signal });
}

export function livePost<T>(subject: string, path: string, body: unknown, idempotencyKey: string, signal?: AbortSignal) {
  return opsRequest<T>({ path, method: "POST", subject, body, requestId: idempotencyKey, signal });
}

export function postAdvisoryFeedback(
  subject: string,
  predictionId: string,
  body: { rating: "useful" | "incorrect" | "unclear"; findingRef?: string; note?: string },
  idempotencyKey: string,
  signal?: AbortSignal,
) {
  return opsRequest<AdvisoryFeedback>({
    path: `/v1/ops/predictions/${predictionId}/feedback`,
    method: "POST",
    subject,
    body,
    requestId: idempotencyKey,
    signal,
  });
}

export interface OpsSeriesPoint {
  observedAt: string;
  value: string | null;
  quality: string | null;
  gapBefore: boolean;
  mode: string | null;
}

export interface OpsSeries {
  assetId: string;
  serverTime: string;
  from: string;
  to: string;
  series: { signalId: string; unit: string; truncated: boolean; points: OpsSeriesPoint[] }[];
}

export interface OpsPredictionDocument {
  predictionId: string;
  assetId: string;
  signalId: string;
  pipelineId: string | null;
  revision: number | null;
  kind: string;
  source: string;
  asOf: string;
  validUntil: string | null;
  validity: string;
  mode: string | null;
  unit: string | null;
  limitValue: string | null;
  slope: string | null;
  slopeUnit: string | null;
  fitR2: string | null;
  fitR2Meaning: string;
  estimateSeconds: string | null;
  estimateAt: string | null;
  reasonCode: string | null;
  reasonText: string | null;
  calculation: { collected?: number; required?: number; message?: string; formula?: string };
  evidence: { observedAt?: string; value?: string; id?: string }[];
  opensTicket: false;
  demoReference: boolean;
  expired: boolean;
  configVersion: string | null;
  baselineStart: string | null;
  baselineEnd: string | null;
}

export interface OpsPredictionList {
  latest: OpsPredictionDocument[];
  history: OpsPredictionDocument[];
  live: OpsPredictionDocument[];
  realValidation: false;
  synthetic: boolean;
}

export interface OpsDossier {
  asset: OpsSnapshot["assets"][number] & { serverTime?: string };
  machineClass: string | null;
  profileRevision: number | null;
  sensors: string[];
  components: { componentId: string; signalId: string }[];
  illustrativeModel: true;
  limits: { limitId: string; signalId: string; code: string; revision: number; value: string; unit: string; approved: boolean }[];
  bindings: { bindingId: string; signalId: string; connectionId: string; tag: string; unit: string; revision: number; status: string }[];
  deployments: { deploymentId: string; pipelineId: string; signalId: string; revision: number; status: string; at: string }[];
  incidents: { incidentId: string; signalId: string; state: string; openedAt: string; ticketStatus: string | null; findings: string | null }[];
  openIncident: { incidentId: string; state: string } | null;
  lessons: { lessonId: string; status: string; revision: number; body: string; at: string }[];
  predictions: OpsPredictionList;
  history: { kind: string; at: string; label: string; ref: Record<string, unknown> }[];
}

export function getOpsDossier(subject: string, assetId: string, signal?: AbortSignal) {
  return opsRequest<OpsDossier>({ path: `/v1/ops/assets/${encodeURIComponent(assetId)}/dossier`, subject, signal });
}

export function getOpsSeries(
  subject: string,
  assetId: string,
  query: { signalId?: string; from?: string; to?: string },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams();
  if (query.signalId) params.set("signalId", query.signalId);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  const suffix = params.toString();
  return opsRequest<OpsSeries>({
    path: `/v1/ops/assets/${encodeURIComponent(assetId)}/series${suffix ? `?${suffix}` : ""}`,
    subject,
    signal,
  });
}

export function listOpsPredictions(subject: string, assetId?: string, signal?: AbortSignal) {
  const path = assetId ? `/v1/ops/assets/${encodeURIComponent(assetId)}/predictions` : "/v1/ops/predictions";
  return opsRequest<OpsPredictionList>({ path, subject, signal });
}

export function listOpsAssetPipelines(subject: string, assetId: string, signal?: AbortSignal) {
  return opsRequest<{ items: OpsPipelineSummary[] }>({
    path: `/v1/ops/pipelines?assetId=${encodeURIComponent(assetId)}`,
    subject,
    signal,
  });
}

export function patchOpsProfile(
  subject: string,
  assetId: string,
  body: { expectedRevision: number; purpose?: string; technicianNotes?: string },
  signal?: AbortSignal,
) {
  return opsRequest<{ revision: number }>({
    path: `/v1/ops/assets/${encodeURIComponent(assetId)}/profile`,
    method: "PATCH",
    subject,
    body,
    signal,
  });
}

export function createOpsLimitReview(
  subject: string,
  body: { signalId: string; value: string; unit: string; citation: string; durationS: number },
  signal?: AbortSignal,
) {
  return opsRequest<{ limitReviewId: string; demoReference: boolean; notice: string | null }>({
    path: "/v1/ops/limit-reviews",
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function decideOpsLimitReview(
  subject: string,
  reviewId: string,
  body: { decision: "approve" | "reject"; reason: string },
  signal?: AbortSignal,
) {
  return opsRequest<{ limitId: string | null; status: string; demoReference: boolean }>({
    path: `/v1/ops/limit-reviews/${reviewId}/decision`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function replayOpsRevision(
  subject: string,
  pipelineId: string,
  revision: number,
  body: {
    source: "fixture" | "historical";
    from?: string;
    to?: string;
    samples?: { observedAt: string; value: string; quality: "good" | "bad" | "uncertain" }[];
    limitReviewId?: string;
  },
  signal?: AbortSignal,
) {
  return opsRequest<OpsReplay>({
    path: `/v1/ops/pipelines/${pipelineId}/revisions/${revision}/replay`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function submitOpsRevision(
  subject: string,
  pipelineId: string,
  revision: number,
  body: { expectedRevision: number; replayId: string; reason: string },
  signal?: AbortSignal,
) {
  return opsRequest<{ submissionId: string; status: string }>({
    path: `/v1/ops/pipelines/${pipelineId}/revisions/${revision}/submit`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function approveOpsRevision(
  subject: string,
  pipelineId: string,
  revision: number,
  body: { expectedRevision: number; expectedCas: number; replayId: string; reason: string; confirmDownstream: boolean },
  signal?: AbortSignal,
) {
  return opsRequest<OpsActivation["deployment"] & { downstreamConfirmed: boolean }>({
    path: `/v1/ops/pipelines/${pipelineId}/revisions/${revision}/approve`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function reviewRejectOpsRevision(
  subject: string,
  pipelineId: string,
  revision: number,
  body: { expectedRevision: number; replayId: string; reason: string },
  signal?: AbortSignal,
) {
  return opsRequest<{ status: string; activated: false }>({
    path: `/v1/ops/pipelines/${pipelineId}/revisions/${revision}/review-reject`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function disableOpsPipeline(
  subject: string,
  pipelineId: string,
  body: { expectedCas: number; confirm: boolean },
  signal?: AbortSignal,
) {
  return opsRequest<{ status: string }>({
    path: `/v1/ops/pipelines/${pipelineId}/disable`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function rollbackOpsPipeline(
  subject: string,
  pipelineId: string,
  body: { expectedCas: number; deploymentId: string; confirm: boolean },
  signal?: AbortSignal,
) {
  return opsRequest<{ deploymentId: string; status: string }>({
    path: `/v1/ops/pipelines/${pipelineId}/rollback`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function rejectOpsRevision(
  subject: string,
  pipelineId: string,
  revision: number,
  body: { expectedRevision: number; reason: string },
  signal?: AbortSignal,
) {
  return opsRequest<OpsPipelineRevision>({
    path: `/v1/ops/pipelines/${pipelineId}/revisions/${revision}/reject`,
    method: "POST",
    subject,
    body,
    signal,
  });
}

export function listOpsAnalyses(subject: string, signal?: AbortSignal) {
  return opsRequest<{ items: OpsAnalysisSummary[] }>({
    path: "/v1/ops/analyses",
    subject,
    signal,
  });
}

export function setOpsScenario(subject: string, connectionId: string, scenario: string, signal?: AbortSignal) {
  return opsRequest<Record<string, unknown>>({
    path: `/v1/ops/connections/${connectionId}/scenario`,
    method: "POST",
    subject,
    body: { scenario },
    signal,
  });
}
