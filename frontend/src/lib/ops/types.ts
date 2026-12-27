/** Types for /v1/ops. Field names match the operations JSON contracts. */

export interface OpsProvenance {
  source: string;
  generatedAt: string;
  demoPersona: boolean;
}

export interface OpsSite {
  siteId: string;
  code: string;
  name: string;
  zone: string;
}

export interface OpsLine {
  lineId: string;
  code: string;
  name: string;
}

export interface OpsCapabilities {
  readOperations: boolean;
  curateMappings: boolean;
  draftProposals: boolean;
  manageSimulatorConnections: boolean;
  reviewAnotherAuthorsRevision: boolean;
  manageExternalGateways: boolean;
}

export interface OpsFeatureFlags {
  "ops.context": boolean;
  "ops.connections": boolean;
  "ops.discovery": boolean;
  "ops.jobs": boolean;
  "ops.ingest": boolean;
  "ops.pipelines": boolean;
  "ops.forecasts": boolean;
}

export interface OpsContext {
  site: OpsSite;
  lines: OpsLine[];
  lineScope: { lineId: string | null; restricted: boolean };
  role: string;
  subject: string;
  capabilities: OpsCapabilities;
  serverTime: string;
  featureFlags: OpsFeatureFlags;
  provenance: OpsProvenance;
}

export interface OpsManifestSignal {
  tag: string;
  rawAlias: string;
  unit: string | null;
  canonical: string;
  cadenceS: number;
  ambiguous?: boolean;
  unitMissing?: boolean;
}

export interface OpsManifestDevice {
  deviceKey: string;
  label: string;
  equipmentClass: string;
  optional?: boolean;
  unclassified?: boolean;
  signals: OpsManifestSignal[];
}

export interface OpsManifest {
  version: string;
  industry: string;
  demo: boolean;
  cadenceS: number;
  fictionalLimits?: { approved: boolean; label: string };
  devices: OpsManifestDevice[];
}

export interface OpsConnection {
  connectionId: string;
  name: string;
  kind: "simulator" | "external_gateway";
  identity: "simulator" | "external_gateway";
  simulator: boolean;
  demoContext?: boolean;
  transportState: "unknown" | "reachable" | "offline";
  status: "draft" | "active" | "disabled";
  lifecycle?: string;
  industryHint?: string | null;
  codePrefix?: string | null;
  lineId: string;
  siteId: string;
  machineClientKey: string | null;
  adapterId?: string | null;
  sourceRef?: string | null;
  mappingErrors?: string[];
  gatewayIdentity?: { status: string; keyId: string | null; expiresAt: string | null; revoked: boolean };
  lastContactAt?: string | null;
  lastSampleAt?: string | null;
  lastError?: string | null;
  manifestVersion?: string | null;
  manifest?: OpsManifest | null;
  createdAt: string;
  preview?: {
    emitterStatus: string;
    scenario: string | null;
    scenarioRunId: string | null;
    scenarioAt: string | null;
    seq: number;
    cadenceS: number;
    previewCap: number;
    pointCount: number;
    incidentsCreated: number;
    writesSamples: boolean;
    demo: boolean;
  };
  progress?: {
    jobs: { jobId: string; kind: string; status: string; lastError: string | null; attempts: number }[];
  };
  latestDiscoveryRunId?: string | null;
  provenance: OpsProvenance;
}

export interface OpsPage<T> {
  items: T[];
  nextCursor: string | null;
  limit: number;
  provenance: OpsProvenance;
}

export interface OpsErrorBody {
  code: string;
  message: string;
  traceId?: string;
  details?: { headRevision?: number; fieldErrors?: { nodeId?: string; field?: string; code?: string; message?: string }[]; fields?: string[] };
}
