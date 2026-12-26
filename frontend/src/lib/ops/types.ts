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

export interface OpsConnection {
  connectionId: string;
  name: string;
  kind: "simulator" | "external_gateway";
  identity: "simulator" | "external_gateway";
  simulator: boolean;
  transportState: "unknown" | "reachable" | "offline";
  status: "draft" | "active" | "disabled";
  lineId: string;
  siteId: string;
  machineClientKey: string | null;
  createdAt: string;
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
}
