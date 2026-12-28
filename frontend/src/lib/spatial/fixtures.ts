/**
 * Deterministic synthetic fixtures for the display-model tests.
 * These objects are not seed data and are not fetched.
 */
import type { OpsDossier, OpsPredictionDocument } from "../ops/client";
import type { MachineAsset } from "../twinApi";
import type {
  EnterpriseLiveAdaptInput,
  EnterpriseLiveWorkspace,
  EnterpriseScope,
  EnterpriseTwinAdaptInput,
  EnterpriseTwinNode,
  OperationsAdaptInput,
  OperationsAssetWire,
  OperationsIncidentWire,
  OperationsScope,
  StudioAdaptInput,
  StudioScope,
} from "./types";

export const NOW_ISO = "2026-06-15T12:00:00.000Z";
export const NOW_MS = Date.parse(NOW_ISO);
export const NOW_UNIX = NOW_MS / 1000;

export const ORG_A = "org-alpha";
export const ORG_B = "org-beta";
export const LIVE_M12_A = "live-opaque-a";
export const LIVE_M12_B = "live-opaque-b";
export const TWIN_M12_A = "twin-opaque-a";
export const STUDIO_ACCOUNT = "studio-account-1";
export const OPS_SITE = "site-fixture-1";
export const OPS_LINE = "line-fixture-1";
export const OPS_OTHER_LINE = "line-fixture-2";
export const OPS_SUBJECT = "persona-fixture-1";
export const OPS_M12 = "cccccccc-cccc-4ccc-8ccc-cccccccc0001";

export function enterpriseScope(
  organizationId: string,
  membership: EnterpriseScope["membership"] = "active",
  membershipRevision = "mem-1",
): EnterpriseScope {
  return { kind: "enterprise", organizationId, membershipRevision, membership };
}

export function operationsScope(
  membership: OperationsScope["membership"] = "active",
  lineId: string | null = OPS_LINE,
): OperationsScope {
  return {
    kind: "operations",
    siteId: OPS_SITE,
    lineId,
    lineRestricted: true,
    subject: OPS_SUBJECT,
    membership,
  };
}

export function studioScope(membership: StudioScope["membership"] = "active"): StudioScope {
  return { kind: "studio", accountId: STUDIO_ACCOUNT, membership };
}

function liveAsset(
  id: string,
  label: string,
  source: string,
  signals: EnterpriseLiveWorkspace["assets"][number]["signals"],
): EnterpriseLiveWorkspace["assets"][number] {
  return { id, label, name: label, source, key: `key-${id}`, line: "line-1", mode: "live", has_model: false, signals };
}

export function liveWorkspaceA(): EnterpriseLiveWorkspace {
  const fresh = NOW_UNIX - 1;
  return {
    lines: [{ id: "line-1", label: "Line 1" }],
    sources: [
      { id: "src-plc", name: "PLC", kind: "plc" },
      { id: "src-host", name: "Host", kind: "host" },
    ],
    assets: [
      liveAsset(LIVE_M12_A, "M-12", "src-plc", [{ name: "vibration", value: 1.2, unit: "mm/s", fresh: true, available: true, ts: fresh }]),
      liveAsset("live-it-host", "edge-box", "host", [{ name: "cpu_percent", value: 0, unit: "%", fresh: true, available: true, ts: fresh }]),
      liveAsset("live-delayed", "delay-press", "src-plc", [{ name: "vibration", value: 4, unit: "mm/s", fresh: true, available: true, ts: NOW_UNIX - 8 }]),
      liveAsset("live-untimed", "no-clock", "src-plc", [{ name: "vibration", value: 5, unit: "mm/s", fresh: true, available: true, ts: null }]),
      liveAsset("live-zero", "zero-press", "src-plc", [{ name: "vibration", value: 0, unit: "mm/s", fresh: true, available: true, ts: fresh }]),
      liveAsset("live-mismatch", "unit-press", "src-plc", [{ name: "vibration", value: -2.5, unit: "mm/s", fresh: true, available: true, ts: fresh }]),
      liveAsset("live-stale", "stale-press", "src-plc", [{ name: "vibration", value: 9, unit: "mm/s", fresh: false, available: false, ts: NOW_UNIX - 120 }]),
      liveAsset("live-dup-1", "DUP", "src-plc", []),
      liveAsset("live-dup-2", "DUP", "src-plc", []),
    ],
    chart: [[NOW_UNIX, 1.2]],
    gap: 15,
    rules: [
      { id: "rule-1", asset: "live-mismatch", name: "Vibration", status: "active", author: "fixture", spec: { signal: "vibration", unit: "g", threshold: 1 } },
    ],
    incidents: [
      { id: "inc-stale", asset: "live-stale", status: "open", text: "Open while the feed is down.", created: NOW_ISO },
    ],
  };
}

export function liveWorkspaceB(): EnterpriseLiveWorkspace {
  return {
    lines: [{ id: "line-9", label: "Line 9" }],
    sources: [],
    assets: [
      {
        id: LIVE_M12_B,
        label: "M-12",
        name: "M-12",
        source: "src-b",
        key: "key-b",
        line: "line-9",
        mode: "live",
        has_model: false,
        signals: [{ name: "vibration", value: 3, unit: "mm/s", fresh: true, available: true, ts: NOW_UNIX - 1 }],
      },
    ],
    chart: [],
    gap: 15,
    rules: [],
    incidents: [],
  };
}

export function liveInput(
  organizationId: string,
  workspace: EnterpriseLiveWorkspace | null,
  membership: EnterpriseScope["membership"] = "active",
  access: EnterpriseLiveAdaptInput["access"] = { state: "allowed" },
): EnterpriseLiveAdaptInput {
  return {
    access,
    scope: enterpriseScope(organizationId, membership),
    generation: "gen-live-1",
    nowMs: NOW_MS,
    workspace,
    expectedCadenceMs: 2000,
    permissions: ["twins:read"],
  };
}

export function twinNodes(): EnterpriseTwinNode[] {
  return [
    {
      id: TWIN_M12_A,
      org_id: ORG_A,
      node_type: "asset",
      label: "M-12",
      line_id: "line-1",
      archetype: "not-a-real-class",
      status: "healthy",
      health_score: 99,
      position: { x: 0, y: 0, z: 0 },
      geometry_spec: null,
      forecasts: [{ id: "fc-1", signal_name: "vibration", severity: "critical", health_score: 10, draft_sap_notification_id: "draft-1", computed_at: NOW_ISO }],
    },
    {
      id: "twin-other-org",
      org_id: ORG_B,
      node_type: "asset",
      label: "M-12",
      archetype: "press",
    },
    {
      id: "twin-not-asset",
      org_id: ORG_A,
      node_type: "signal",
      label: "vibration",
    },
    {
      id: "twin-illustrated",
      org_id: ORG_A,
      node_type: "asset",
      label: "illustrated",
      archetype: "press",
      geometry_spec: { parts: [] },
    },
  ];
}

export function twinInput(membership: EnterpriseScope["membership"] = "active"): EnterpriseTwinAdaptInput {
  return {
    access: { state: "allowed" },
    scope: enterpriseScope(ORG_A, membership),
    generation: "gen-twin-1",
    nowMs: NOW_MS,
    nodes: twinNodes(),
    permissions: ["*"],
    provenance: "v1.enterprise.graph",
  };
}

export function coercedMachineAsset(): MachineAsset {
  return {
    id: "normalized-lie",
    code: "M12",
    name: "M-12",
    site: "site",
    department: "dept",
    line: "Line 1",
    industry: "automotive",
    archetype: "press",
    status: "healthy",
    healthScore: null,
    rulHours: null,
    rulLowHours: null,
    rulHighHours: null,
    driftScore: null,
    protocol: "none",
    endpoint: "",
    connectorId: "",
    lastSeen: "",
    position: { x: 0, z: 0 },
    downtimeCostPerHr: 0,
    signals: [{
      name: "vibration",
      label: "Vibration",
      unit: "mm/s",
      value: 0,
      warnLimit: 75,
      critLimit: 95,
      minExpected: 0,
      maxExpected: 100,
      trend: "unknown",
      history: [],
    }],
    dependencies: [],
    sparePartIds: [],
    lessonIds: [],
    limitsPendingApproval: true,
    geometrySpec: null,
  };
}

export function studioInput(
  membership: StudioScope["membership"] = "active",
  processRouterMounted = false,
): StudioAdaptInput {
  return {
    access: { state: "allowed" },
    scope: studioScope(membership),
    generation: "gen-studio-1",
    nowMs: NOW_MS,
    expectedCadenceMs: 6000,
    freshWithinMs: 30000,
    processRouterMounted,
    workspace: {
      machine: { id: "M-12", name: "Press 12", line: "Line 1", status: "stopped" },
      readings: [
        { id: 1, metric: "vibration_mm_s", value: 5, recorded_at: null, source: "simulator" },
        { id: 2, metric: "temperature_c", value: 0, recorded_at: NOW_ISO, source: "simulator" },
      ],
      incidents: [{
        id: 7,
        incident_key: "INC-7",
        status: "open",
        metric: "vibration_mm_s",
        alert_message: "Studio open incident.",
        created_at: NOW_ISO,
        evidence_citations: [{ record_id: "lesson-1", title: "Lesson", record_type: "lesson", reviewed_by: null }],
      }],
      tickets: [{ id: 3, ticket_key: "T-3", status: "open", incident_id: 7 }],
    },
  };
}

function opsSignal(
  signalId: string,
  value: string | null,
  observedAt: string | null,
  extras: Partial<OperationsAssetWire["signals"][number]> = {},
): OperationsAssetWire["signals"][number] {
  return {
    signalId,
    code: "vibration_mm_s",
    unit: "mm/s",
    quality: "good",
    status: "fresh",
    value,
    observedAt,
    ageSeconds: null,
    mode: null,
    source: { transport: "reachable", simulator: false, name: "fixture" },
    ...extras,
  };
}

function opsAsset(
  assetId: string,
  code: string,
  lineId: string,
  state: string,
  signals: OperationsAssetWire["signals"],
  monitor: OperationsAssetWire["monitor"],
): OperationsAssetWire {
  return { assetId, code, lineId, state, signals, monitor };
}

export function healthyStoppedAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-stopped",
    "STOP-1",
    OPS_LINE,
    "stopped",
    [opsSignal("sig-stopped", "0", NOW_ISO, { mode: "stopped" })],
    { primary: "normal", label: "Normal", stale: false, transportDown: false, advisory: false, pendingExcursion: false },
  );
}

export function staleIncidentAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-stale",
    "STALE-1",
    OPS_LINE,
    "running",
    [opsSignal("sig-stale", "3.3", new Date(NOW_MS - 120_000).toISOString(), { status: "stale", source: { transport: "offline", simulator: false } })],
    { primary: "incident", label: "Incident", stale: true, transportDown: true, advisory: false, pendingExcursion: false },
  );
}

export function unitMismatchAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-mismatch",
    "UNIT-1",
    OPS_LINE,
    "running",
    [opsSignal("sig-mismatch", "-2.5", NOW_ISO, { originalUnit: "g" })],
    { primary: "normal", label: "Normal", stale: false, transportDown: false, advisory: false, pendingExcursion: false },
  );
}

export function untimedOpsAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-untimed",
    "NOTIME-1",
    OPS_LINE,
    "running",
    [opsSignal("sig-untimed", "8", null)],
    { primary: "normal", label: "Normal", stale: false, transportDown: false, advisory: false, pendingExcursion: false },
  );
}

export function otherLineAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-other-line",
    "M-12",
    OPS_OTHER_LINE,
    "running",
    [opsSignal("sig-other", "1", NOW_ISO)],
    { primary: "normal", label: "Normal", stale: false, transportDown: false, advisory: false, pendingExcursion: false },
  );
}

export function emptySignalsAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-empty",
    "EMPTY-1",
    OPS_LINE,
    "running",
    [],
    { primary: "normal", label: "Normal", stale: false, transportDown: false, advisory: false, pendingExcursion: false },
  );
}

function prediction(input: {
  predictionId: string;
  assetId: string;
  signalId: string;
  revision: number | null;
  validity: string;
  demoReference: boolean;
  expired?: boolean;
}): OpsPredictionDocument {
  return {
    predictionId: input.predictionId,
    assetId: input.assetId,
    signalId: input.signalId,
    pipelineId: "pipe-1",
    revision: input.revision,
    kind: "drift",
    source: "operations",
    asOf: NOW_ISO,
    validUntil: null,
    validity: input.validity,
    mode: null,
    unit: "mm/s",
    limitValue: "7.5",
    slope: null,
    slopeUnit: null,
    fitR2: null,
    fitR2Meaning: "not used by the display model",
    estimateSeconds: null,
    estimateAt: null,
    reasonCode: null,
    reasonText: "Synthetic fixture advisory.",
    calculation: {},
    evidence: [],
    opensTicket: false,
    demoReference: input.demoReference,
    expired: input.expired ?? false,
    configVersion: null,
    baselineStart: null,
    baselineEnd: null,
  };
}

function dossier(
  asset: OperationsAssetWire,
  input: {
    machineClass?: string | null;
    deployments: OpsDossier["deployments"];
    predictions: OpsPredictionDocument[];
    synthetic?: boolean;
    limits?: OpsDossier["limits"];
    bindings?: OpsDossier["bindings"];
  },
): OpsDossier {
  return {
    asset: {
      assetId: asset.assetId,
      code: asset.code,
      lineId: asset.lineId,
      state: asset.state,
      monitor: asset.monitor,
      signals: asset.signals.map((signal) => ({
        signalId: signal.signalId,
        code: signal.code,
        unit: signal.unit ?? "",
        quality: signal.quality,
        status: signal.status,
        value: signal.value,
        observedAt: signal.observedAt,
        ageSeconds: signal.ageSeconds,
        mode: signal.mode,
        source: signal.source,
      })),
    },
    machineClass: input.machineClass ?? "press",
    profileRevision: 1,
    sensors: [],
    components: [],
    illustrativeModel: true,
    limits: input.limits ?? [{
      limitId: "lim-1",
      signalId: asset.signals[0]?.signalId ?? "sig",
      code: "vibration_mm_s",
      revision: 1,
      value: "7.5",
      unit: "mm/s",
      approved: true,
    }],
    bindings: input.bindings ?? [{
      bindingId: "bind-1",
      signalId: asset.signals[0]?.signalId ?? "sig",
      connectionId: "conn-1",
      tag: "vib",
      unit: "mm/s",
      revision: 1,
      status: "active",
    }],
    deployments: input.deployments,
    incidents: [],
    openIncident: null,
    lessons: [],
    predictions: {
      latest: input.predictions,
      history: [],
      live: [],
      realValidation: false,
      synthetic: input.synthetic ?? false,
    },
    history: [],
  };
}

export function incompatibleDossier(asset: OperationsAssetWire): OpsDossier {
  return dossier(asset, {
    deployments: [{ deploymentId: "dep-1", pipelineId: "pipe-1", signalId: "sig-rev", revision: 4, status: "active", at: NOW_ISO }],
    predictions: [prediction({
      predictionId: "pred-rev",
      assetId: asset.assetId,
      signalId: "sig-rev",
      revision: 9,
      validity: "valid",
      demoReference: false,
    })],
  });
}

export function eligibleDossier(asset: OperationsAssetWire, synthetic = false, demoReference = false): OpsDossier {
  return dossier(asset, {
    deployments: [{ deploymentId: "dep-2", pipelineId: "pipe-1", signalId: asset.signals[0]?.signalId ?? "sig", revision: 2, status: "active", at: NOW_ISO }],
    predictions: [prediction({
      predictionId: "pred-ok",
      assetId: asset.assetId,
      signalId: asset.signals[0]?.signalId ?? "sig",
      revision: 2,
      validity: "valid",
      demoReference,
    })],
    synthetic,
  });
}

export function revisionAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-revision",
    "REV-1",
    OPS_LINE,
    "running",
    [opsSignal("sig-rev", "1.1", NOW_ISO)],
    { primary: "normal", label: "Normal", stale: false, transportDown: false, advisory: false, pendingExcursion: false },
  );
}

export function eligibleAsset(): OperationsAssetWire {
  return opsAsset(
    "ops-eligible",
    "ELIG-1",
    OPS_LINE,
    "running",
    [opsSignal("sig-eligible", "1.1", NOW_ISO, { receivedAt: NOW_ISO })],
    { primary: "normal", label: "Normal", stale: false, transportDown: false, advisory: true, pendingExcursion: false },
  );
}

export function opsInput(
  assets: OperationsAssetWire[],
  incidents: OperationsIncidentWire[],
  options: {
    dossiers?: OpsDossier[];
    membership?: OperationsScope["membership"];
    access?: OperationsAdaptInput["access"];
    forecastReady?: boolean | null;
    contextLineId?: string | null;
    generation?: string;
  } = {},
): OperationsAdaptInput {
  const scope = operationsScope(options.membership ?? "active");
  return {
    access: options.access ?? { state: "allowed" },
    scope,
    generation: options.generation ?? "gen-ops-1",
    nowMs: NOW_MS,
    contextSiteId: scope.siteId,
    contextLineId: options.contextLineId === undefined ? scope.lineId : options.contextLineId,
    contextLineRestricted: scope.lineRestricted,
    contextSubject: scope.subject,
    snapshot: {
      serverTime: NOW_ISO,
      assets,
      incidents,
      provenance: { source: "v1.ops.snapshot" },
    },
    dossiers: options.dossiers ?? [],
    lineLabels: { [OPS_LINE]: "Line 1", [OPS_OTHER_LINE]: "Line 2" },
    permissions: {
      readOperations: true,
      manageSimulatorConnections: false,
      draftProposals: true,
      reviewAnotherAuthorsRevision: false,
    },
    forecastReady: options.forecastReady === undefined ? null : options.forecastReady,
  };
}
