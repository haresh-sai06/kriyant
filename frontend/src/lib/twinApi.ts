// Self-contained typed API client for Kriyant Enterprise Twin, Studio & Operations pages.
// ZERO fake/hardcoded live datasets — communicates strictly with /v1/enterprise/* using
// active org & role headers (`X-Org-Id`, `X-Dev-Role`) synced via `kriyant-org-changed`.

export type DataSourceMode = "LIVE" | "OFFLINE";

export type EquipmentArchetype =
  | "press"
  | "cnc"
  | "robot"
  | "conveyor"
  | "reactor"
  | "furnace"
  | "turbine"
  | "rack"
  | "loom";

export type IndustryId =
  | "automotive"
  | "pharmaceutical"
  | "textile"
  | "food_processing"
  | "electronics"
  | "steel"
  | "energy"
  | "warehousing";

export type FaultType =
  | "bearing_drift"
  | "thermal_runaway"
  | "brief_spike"
  | "sustained_breach"
  | "sensor_gap"
  | "reset";

export type MachineStatus = "healthy" | "watch" | "warning" | "critical" | "offline";

export interface TelemetrySignal {
  name: string;
  label: string;
  unit: string;
  value: number | null;
  warnLimit: number | null;
  critLimit: number | null;
  minExpected: number;
  maxExpected: number;
  trend: "stable" | "rising" | "falling" | "volatile" | "unknown";
  history: Array<{ t: string; value: number; anomaly?: boolean }>;
  projected?: Array<{ t: string; value: number; low: number; high: number }>;
}

export type PrimitiveShape = "box" | "cylinder" | "cone" | "torus" | "sphere";
export type PrimitiveMaterial =
  | "steel_brushed"
  | "cast_iron"
  | "enamel_industrial"
  | "safety_accent"
  | "glass"
  | "rubber_conveyor"
  | "copper_coil"
  | "emissive_beacon";
export type PrimitiveAnimation =
  | "none"
  | "reciprocate_y"
  | "rotate_y"
  | "rotate_z"
  | "pulse_emissive"
  | "conveyor_scroll";

export interface GeometryPrimitive {
  id: string;
  name: string;
  shape: PrimitiveShape;
  dimensions: number[];
  position: [number, number, number];
  rotation: [number, number, number];
  material: PrimitiveMaterial;
  animation: PrimitiveAnimation;
}

export interface SensorPin {
  signal_name: string;
  unit: string;
  label: string;
  position: [number, number, number];
}

export interface GeometrySpec {
  reference?: { model: string; source_url: string; travel_mm: [number, number, number] };
  primitives: GeometryPrimitive[];
  sensor_pins: SensorPin[];
  bounding_box: [number, number, number];
}

export interface SynthesizedSignal {
  name: string;
  unit: string;
  normal_range: [number, number] | string;
  proposed_limit: number | null;
  limit_status: "pending_engineer_approval";
}

export interface SynthesizedMachine {
  asset_code: string;
  name: string;
  industry: IndustryId;
  archetype: EquipmentArchetype;
  floor_position: [number, number];
  geometry_spec: GeometrySpec;
  recommended_signals: SynthesizedSignal[];
  connector_hint: {
    protocol: string;
    endpoint_hint: string;
    register_or_node_map: Record<string, string>;
  };
  kg_links: {
    dependencies: string[];
    spare_parts: string[];
    matched_lessons: string[];
  };
}

export interface SynthesizeTwinRequest {
  description?: string;
  language?: string;
  image_base64?: string;
  image_filename?: string;
  industry?: IndustryId;
}

export interface SynthesizeTwinResponse {
  provider: string;
  source: DataSourceMode;
  limits_pending_engineer_approval: boolean;
  summary: string;
  machines: SynthesizedMachine[];
  error?: string;
}

export interface MachineAsset {
  id: string;
  code: string;
  name: string;
  site: string;
  department: string;
  line: string;
  industry: IndustryId;
  archetype: EquipmentArchetype;
  status: MachineStatus;
  healthScore: number | null; // 0-100 when telemetry/forecast exists
  rulHours: number | null;
  rulLowHours: number | null;
  rulHighHours: number | null;
  driftScore: number | null;
  protocol: string;
  endpoint: string;
  connectorId: string;
  lastSeen: string;
  position: { x: number; z: number; rotation?: number };
  downtimeCostPerHr: number;
  signals: TelemetrySignal[];
  dependencies: string[];
  sparePartIds: string[];
  lessonIds: string[];
  limitsPendingApproval?: boolean;
  activeFault?: FaultType | null;
  geometrySpec?: GeometrySpec | null;
}

export interface KGNode {
  id: string;
  kind: "machine" | "experience" | "process";
  label: string;
  subtitle: string;
  status: "healthy" | "watch" | "warning" | "critical" | "offline" | "verified" | "pending";
  x: number;
  y: number;
  meta?: Record<string, string | number>;
}

export interface KGEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
}

export interface KnowledgeGraphData {
  nodes: KGNode[];
  edges: KGEdge[];
  source: DataSourceMode;
  error?: string;
}

export interface BlastRadiusReport {
  assetId: string;
  assetName: string;
  severity: "low" | "medium" | "high" | "critical";
  riskScore?: number;
  downstreamAssets: Array<{ id: string; name: string; line: string; impactType: string }>;
  ordersAtRisk: Array<{ id: string; product: string; qty: number; due: string; valueInr: number }>;
  downtimeCostPerHrInr: number;
  estimatedStoppageHours: number;
  totalExposureInr: number;
  qualifiedTechnicians: Array<{ id: string; name: string; shift: string; language: string; available: boolean }>;
  spareParts: Array<{ id: string; sku: string; name: string; required: number; inStock: number; readiness: "ready" | "low" | "missing" }>;
  lessons: Array<{ id: string; title: string; language: string; verified: boolean; confidence: number }>;
  source: DataSourceMode;
  error?: string;
}

export interface ExperienceRecord {
  id: string;
  title: string;
  type: "sop" | "manual" | "lesson";
  assetIds: string[];
  faultCode: string;
  language: string;
  status: "approved" | "pending_review" | "rejected" | "retired";
  author: string;
  reviewer?: string;
  updatedAt: string;
  summary: string;
  content: string;
  steps: string[];
  safetyWarnings: string[];
  spareParts: string[];
  citations: string[];
  extractionProvider?: string;
  translations?: Record<string, { title?: string; summary?: string; text?: string; steps?: string[] }>;
}

export interface DocumentExtractionPreview {
  fileName: string;
  provider: string;
  faultCodes: string[];
  repairSteps: string[];
  safetyWarnings: string[];
  spareParts: string[];
  confidence: number;
  summary: string;
  error?: string;
}

export interface ShiftSchedule {
  id: string;
  name: string;
  window: string;
  site: string;
  supervisor: string;
  language: string;
  headcount: number;
  active: boolean;
  linkedWorkflowIds: string[];
}

export interface ProductionOrder {
  id: string;
  sku: string;
  product: string;
  line: string;
  assetIds: string[];
  quantity: number;
  completed: number;
  due: string;
  priority: "standard" | "high" | "critical";
  status: "scheduled" | "running" | "at_risk" | "completed";
  valueInr: number;
}

export interface ResponsibilityEntry {
  assetLine: string;
  primaryRole: string;
  escalationRole: string;
  slaMinutes: number;
  approvalPolicy: string;
}

export interface ProcessTwinData {
  shifts: ShiftSchedule[];
  orders: ProductionOrder[];
  calendarNotes: Array<{ date: string; label: string; type: "maintenance" | "audit" | "changeover" | "holiday" }>;
  responsibilities: ResponsibilityEntry[];
  source: DataSourceMode;
  error?: string;
}

export interface WorkflowNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: {
    label: string;
    agent: string;
    role: string;
    detail: string;
    config?: Record<string, string | number | boolean>;
  };
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface SimulationVerdict {
  scenario: "brief_spike" | "sustained_breach" | "sensor_gap" | string;
  verdict: string;
  expectedAlert: boolean;
  actualAlert: boolean;
  passed: boolean;
  summary: string;
  timeline: string[];
}

export interface WorkflowVersion {
  version: string;
  createdAt: string;
  createdBy: string;
  note: string;
  status: "draft" | "pending_approval" | "approved" | "active" | "archived";
}

export interface EnterpriseWorkflow {
  id: string;
  name: string;
  description: string;
  instruction: string;
  language: string;
  assetId: string;
  signal: string;
  durationSeconds: number;
  thresholdRef: string;
  status: "draft" | "pending_approval" | "approved" | "active" | "blocked_governance";
  createdBy: string;
  approvedBy?: string;
  requiresApproval: boolean;
  requiresEngineerLimitApproval: boolean;
  version: string;
  versions: WorkflowVersion[];
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  lastSimulation?: SimulationVerdict[];
  updatedAt: string;
}

export interface AgentInfo {
  id: string;
  name: string;
  category: "onboarding" | "intelligence" | "execution" | "governance";
  purpose: string;
  status: "ready" | "active" | "standby";
  guardrail: string;
}

export interface AgentTrace {
  id: string;
  agent: string;
  action: string;
  inputSummary: string;
  outputSummary: string;
  citations: string[];
  governanceChecks: Array<{ rule: string; passed: boolean }>;
  latencyMs: number;
  timestamp: string;
}

export interface VoiceCommandResult {
  ok: boolean;
  transcript: string;
  language: string;
  provider: string;
  intent: string;
  summary: string;
  audioBase64?: string | null;
  audioMime?: string;
  workflowDraft?: EnterpriseWorkflow;
  traces: AgentTrace[];
  source: DataSourceMode;
  error?: string;
}

export interface IncidentRecord {
  id: string;
  title: string;
  assetId: string;
  assetName: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "acknowledged" | "resolved";
  detectedAt: string;
  assignedTo: string;
  sapNotificationId: string;
  sapSyncStatus: "synced" | "draft_queued" | "error" | "none";
  triggerReason: string;
  blastRadiusSummary: string;
  ordersImpacted: number;
  costPerHrInr: number;
  citedLessonId?: string;
  acknowledgedBy?: string;
  resolvedNote?: string;
}

export interface HandoverRecord {
  id: string;
  shiftFrom: string;
  shiftTo: string;
  createdAt: string;
  author: string;
  language: string;
  summary: string;
  openRisks: string[];
  actionsNextShift: string[];
  citations: string[];
  provider: string;
  audioBase64?: string | null;
  audioMime?: string;
}

export interface SparePartRecord {
  id: string;
  sku: string;
  name: string;
  category: string;
  warehouse: string;
  inStock: number;
  minStock: number;
  reorderQty: number;
  unitCostInr: number;
  leadTimeDays: number;
  sapMaterialId: string;
  sapSyncStatus: "synced" | "pending" | "draft_po" | "none";
  lastChecked: string;
  linkedAssetIds: string[];
  status: "optimal" | "low" | "critical" | "ordered";
}

export interface PredictionRecord {
  assetId: string;
  assetName: string;
  line: string;
  healthScore: number;
  rulHours: number;
  rulLowHours: number;
  rulHighHours: number;
  driftScore: number;
  primarySignal: string;
  anomalyMethod: "CUSUM" | "EWMA" | "Z-Score";
  rootCauseHypothesis: string;
  confidence: number;
  recommendedAction: string;
  sapDraftId?: string;
  evidenceCitations: string[];
  status: MachineStatus;
}

export interface AdaptationProposal {
  industry: string;
  facilitySummary: string;
  status: "pending_engineer_approval";
  provider: string;
  proposedTwins: Array<{ archetype: EquipmentArchetype; assetName: string; signals: string[]; protocol: string }>;
  signalMappings: Array<{ rawTag: string; canonicalSignal: string; unit: string; requiresLimitApproval: boolean }>;
  draftPipelines: Array<{ name: string; trigger: string; actions: string[] }>;
  governanceNote: string;
  error?: string;
}

// --- Structural Catalogs ONLY (no fake plant records) ---

export const SUPPORTED_LANGUAGES = [
  { code: "en-IN", label: "English" },
  { code: "ta-IN", label: "தமிழ் (Tamil)" },
  { code: "hi-IN", label: "हिन्दी (Hindi)" },
  { code: "kn-IN", label: "ಕನ್ನಡ (Kannada)" },
  { code: "te-IN", label: "తెలుగు (Telugu)" },
  { code: "ml-IN", label: "മലയാളം (Malayalam)" },
  { code: "mr-IN", label: "मराठी (Marathi)" },
  { code: "bn-IN", label: "বাংলা (Bengali)" },
  { code: "gu-IN", label: "ગુજરાતી (Gujarati)" },
  { code: "pa-IN", label: "ਪੰਜਾਬੀ (Punjabi)" },
  { code: "or-IN", label: "ଓଡ଼ିଆ (Odia)" },
] as const;

export const INDUSTRIES: Array<{ id: IndustryId; label: string }> = [
  { id: "automotive", label: "Automotive" },
  { id: "pharmaceutical", label: "Pharmaceutical" },
  { id: "textile", label: "Textile" },
  { id: "food_processing", label: "Food Processing" },
  { id: "electronics", label: "Electronics" },
  { id: "steel", label: "Steel" },
  { id: "energy", label: "Energy" },
  { id: "warehousing", label: "Warehousing" },
];

export const AGENT_REGISTRY: AgentInfo[] = [
  { id: "IndustryAdaptationAgent", name: "Industry Adaptation", category: "onboarding", purpose: "Proposes twin schemas, tags & pipelines for any sector", status: "ready", guardrail: "Pending engineer approval" },
  { id: "OnboardingAgent", name: "Onboarding", category: "onboarding", purpose: "Guides plant hierarchy & asset registration", status: "ready", guardrail: "No auto-activation" },
  { id: "ConnectorAgent", name: "Connector", category: "onboarding", purpose: "Maps OPC UA, Modbus TCP, S7 & MQTT tag schemas", status: "ready", guardrail: "Read-only PLC access" },
  { id: "VoiceAgent", name: "Voice (Saaras/Bulbul)", category: "execution", purpose: "10-language speech-to-intent & spoken read-back", status: "ready", guardrail: "Confidence thresholded" },
  { id: "PlanningAgent", name: "Planning (105B)", category: "intelligence", purpose: "Compiles natural language into typed multi-agent DAGs", status: "ready", guardrail: "Never invents limits" },
  { id: "MachineAgent", name: "Machine Twin", category: "intelligence", purpose: "Tracks telemetry provenance, limits & health score", status: "ready", guardrail: "Deterministic bands" },
  { id: "KnowledgeAgent", name: "Experience Twin", category: "intelligence", purpose: "Retrieves cited SOPs, manuals & verified lessons", status: "ready", guardrail: "Verified citations only" },
  { id: "SimulationAgent", name: "Simulation Sandbox", category: "governance", purpose: "Replays brief spike, sustained breach & sensor gap", status: "ready", guardrail: "Isolated sandbox" },
  { id: "MonitoringAgent", name: "Monitoring", category: "execution", purpose: "Continuously evaluates drift (EWMA/CUSUM/Z-score)", status: "ready", guardrail: "Runs without LLM" },
  { id: "DiagnosticAgent", name: "Diagnostic (RCA)", category: "intelligence", purpose: "Synthesizes evidence-backed root cause hypotheses", status: "ready", guardrail: "Evidence required" },
  { id: "MaintenanceAgent", name: "Maintenance", category: "execution", purpose: "Drafts checklists, technician alerts & work orders", status: "ready", guardrail: "Human approval gate" },
  { id: "InventoryAgent", name: "Inventory", category: "execution", purpose: "Checks spare part stock & Knowledge Graph links", status: "ready", guardrail: "Draft POs only" },
  { id: "ERPAgent", name: "ERP (SAP S/4HANA)", category: "execution", purpose: "Syncs OData maintenance notifications idempotently", status: "ready", guardrail: "Idempotent outbox" },
  { id: "HandoverAgent", name: "Handover (Token Factory)", category: "execution", purpose: "Creates multilingual cited shift briefings", status: "ready", guardrail: "Source citations" },
  { id: "GovernanceAgent", name: "Governance", category: "governance", purpose: "Enforces safety invariants & no self-approval", status: "ready", guardrail: "Non-overridable lock" },
];

// --- Cross-worker Org/Role Context Sync ---

export function getActiveOrgId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem("kriyant-active-org-id") ?? "";
  } catch {
    return "";
  }
}

export function getActiveDevRole(): string {
  if (typeof window === "undefined") return "org_admin";
  try {
    return window.localStorage.getItem("kriyant-dev-role") ?? "org_admin";
  } catch {
    return "org_admin";
  }
}

export function subscribeOrgChanged(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => onChange();
  window.addEventListener("kriyant-org-changed", handler);
  return () => window.removeEventListener("kriyant-org-changed", handler);
}

// --- HTTP helper attaching active org & role headers ---

type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string };

async function apiFetch<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  const orgId = getActiveOrgId();
  const role = getActiveDevRole();
  const headers: Record<string, string> = {
    "X-Dev-Role": role,
    ...(orgId ? { "X-Org-Id": orgId } : {}),
    ...(!(init?.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    ...((init?.headers as Record<string, string>) ?? {}),
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), path.endsWith("/synthesize") ? 68000 : path.endsWith("/translate") ? 32000 : 8000);
    const res = await fetch(path, {
      ...init,
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = (await res.json()) as { detail?: string; message?: string };
        detail = errJson.detail ?? errJson.message ?? detail;
      } catch {
        // ignore parse failure
      }
      return { ok: false, status: res.status, error: detail };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : "Backend API unreachable",
    };
  }
}

function normalizeArchetype(value: unknown, label = ""): EquipmentArchetype {
  const generic = !value || ["press","machine","equipment","generic"].includes(String(value).toLowerCase());
  if(generic){
    if(/conveyor|roller table/i.test(label))return "conveyor";
    if(/cnc|machining cent/i.test(label))return "cnc";
    if(/robot|weld(ing)? arm/i.test(label))return "robot";
    if(/reactor|tank|mixing/i.test(label))return "reactor";
    if(/server|rack/i.test(label))return "rack";
    if(/loom/i.test(label))return "loom";
    if(/furnace/i.test(label))return "furnace";
    if(/turbine/i.test(label))return "turbine";
  }
  const s = String(value ?? "press").toLowerCase();
  const allowed: EquipmentArchetype[] = [
    "press",
    "cnc",
    "robot",
    "conveyor",
    "reactor",
    "furnace",
    "turbine",
    "rack",
    "loom",
  ];
  return allowed.includes(s as EquipmentArchetype) ? (s as EquipmentArchetype) : "press";
}

function deriveStatus(health: number | null): MachineStatus {
  if (health === null) return "healthy";
  if (health < 55) return "critical";
  if (health < 72) return "warning";
  if (health < 84) return "watch";
  return "healthy";
}

function normalizeMachine(raw: Record<string, unknown>, idx: number): MachineAsset {
  const id = String(raw.id ?? raw.asset_id ?? `asset-${idx + 1}`);
  const props = (raw.properties ?? raw.properties_json ?? {}) as Record<string, unknown>;
  const forecasts = Array.isArray(raw.forecasts) ? (raw.forecasts as Array<Record<string, unknown>>) : [];
  const worstFc =
    forecasts.length > 0
      ? [...forecasts].sort((a, b) => Number(a.rul_hours ?? 999999) - Number(b.rul_hours ?? 999999))[0]
      : undefined;

  const hasHealth = raw.health_score !== undefined && raw.health_score !== null
    ? true
    : raw.healthScore !== undefined && raw.healthScore !== null
      ? true
      : worstFc?.health_score !== undefined && worstFc?.health_score !== null;

  const healthVal = hasHealth
    ? Math.round(Number(raw.health_score ?? raw.healthScore ?? worstFc?.health_score))
    : null;
  const rulVal =
    raw.rul_hours !== undefined && raw.rul_hours !== null
      ? Math.round(Number(raw.rul_hours))
      : worstFc?.rul_hours !== undefined && worstFc?.rul_hours !== null
        ? Math.round(Number(worstFc.rul_hours))
        : null;
  const rulLowVal =
    raw.rul_low_hours !== undefined && raw.rul_low_hours !== null
      ? Math.round(Number(raw.rul_low_hours))
      : worstFc?.rul_low_hours !== undefined && worstFc?.rul_low_hours !== null
        ? Math.round(Number(worstFc.rul_low_hours))
        : null;
  const rulHighVal =
    raw.rul_high_hours !== undefined && raw.rul_high_hours !== null
      ? Math.round(Number(raw.rul_high_hours))
      : worstFc?.rul_high_hours !== undefined && worstFc?.rul_high_hours !== null
        ? Math.round(Number(worstFc.rul_high_hours))
        : null;
  const driftVal =
    raw.drift_score !== undefined && raw.drift_score !== null
      ? Number(Number(raw.drift_score).toFixed(2))
      : worstFc?.drift_score !== undefined && worstFc?.drift_score !== null
        ? Number(Number(worstFc.drift_score).toFixed(2))
        : null;

  const sevRaw = String(raw.status ?? worstFc?.severity ?? "").toLowerCase();
  const status: MachineStatus =
    sevRaw === "critical" || sevRaw === "warning" || sevRaw === "watch" || sevRaw === "healthy" || sevRaw === "offline"
      ? (sevRaw as MachineStatus)
      : deriveStatus(healthVal);

  const posObj = (raw.position as Record<string, unknown> | undefined) ?? undefined;
  const posX = Number(raw.pos_x ?? posObj?.x ?? ((idx % 4) * 5.2 - 7.8));
  const posZ = Number(raw.pos_z ?? posObj?.z ?? (Math.floor(idx / 4) * 5.2 - 3.8));
  const geometrySpec = (raw.geometry_spec ?? raw.geometrySpec ?? null) as GeometrySpec | null;

  // Build real signals ONLY from real telemetry/forecasts/history returned by the backend.
  const signals: TelemetrySignal[] = [];
  if (Array.isArray(raw.signals)) {
    for (const s of raw.signals as Array<Record<string, unknown>>) {
      const historyRaw = Array.isArray(s.history) ? (s.history as Array<Record<string, unknown>>) : [];
      const history = historyRaw.map((pt) => ({
        t: String(pt.t ?? pt.timestamp ?? "").slice(11, 16) || String(pt.t ?? ""),
        value: Number(pt.value ?? 0),
        anomaly: Boolean(pt.anomaly),
      }));
      signals.push({
        name: String(s.name ?? "signal"),
        label: String(s.label ?? s.name ?? "Signal"),
        unit: String(s.unit ?? ""),
        value: s.value !== undefined && s.value !== null ? Number(s.value) : history[history.length - 1]?.value ?? null,
        warnLimit: s.warn_limit !== undefined && s.warn_limit !== null ? Number(s.warn_limit) : s.proposed_limit !== undefined && s.proposed_limit !== null ? Number(s.proposed_limit) : null,
        critLimit: s.crit_limit !== undefined && s.crit_limit !== null ? Number(s.crit_limit) : null,
        minExpected: Number(s.min_expected ?? 0),
        maxExpected: Number(s.max_expected ?? 100),
        trend: (s.trend as TelemetrySignal["trend"]) ?? "unknown",
        history,
      });
    }
  } else if (forecasts.length > 0) {
    for (const fc of forecasts) {
      const sName = String(fc.signal_name ?? "signal");
      signals.push({
        name: sName,
        label: sName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        unit: sName.includes("temp") ? "°C" : sName.includes("press") ? "bar" : sName.includes("vib") ? "mm/s" : "",
        value: fc.ewma_value !== undefined && fc.ewma_value !== null ? Number(fc.ewma_value) : null,
        warnLimit: null,
        critLimit: null,
        minExpected: 0,
        maxExpected: 100,
        trend: String(fc.severity ?? "") === "critical" || String(fc.severity ?? "") === "warning" ? "rising" : "stable",
        history: [],
      });
    }
  }

  return {
    id,
    code: String(raw.code ?? raw.asset_code ?? props.asset_code ?? id.toUpperCase()),
    name: String(raw.name ?? raw.label ?? id),
    site: String(raw.site ?? raw.site_id ?? props.site ?? ""),
    department: String(raw.department ?? props.department ?? ""),
    line: String(raw.line ?? raw.line_id ?? props.line ?? ""),
    industry: (props.industry as IndustryId) ?? (raw.industry as IndustryId) ?? "automotive",
    archetype: normalizeArchetype(raw.archetype ?? props.archetype, String(raw.name ?? raw.label ?? "")),
    status,
    healthScore: healthVal,
    rulHours: rulVal,
    rulLowHours: rulLowVal,
    rulHighHours: rulHighVal,
    driftScore: driftVal,
    protocol: String(raw.protocol ?? props.protocol ?? "—"),
    endpoint: String(raw.endpoint ?? props.endpoint ?? "—"),
    connectorId: String(raw.connector_id ?? props.connector_id ?? ""),
    lastSeen: String(raw.last_seen ?? raw.lastSeen ?? (hasHealth ? "Synced" : "Awaiting telemetry")),
    position: { x: Number.isFinite(posX) ? posX : 0, z: Number.isFinite(posZ) ? posZ : 0 },
    downtimeCostPerHr: Number(raw.downtime_cost_per_hr ?? props.downtime_cost_per_hr ?? 0),
    signals,
    dependencies: Array.isArray(raw.dependencies) ? (raw.dependencies as string[]) : [],
    sparePartIds: Array.isArray(raw.spare_parts) ? (raw.spare_parts as string[]) : [],
    lessonIds: Array.isArray(raw.lesson_ids) ? (raw.lesson_ids as string[]) : [],
    limitsPendingApproval: Boolean(props.limits_pending_engineer_approval ?? raw.limits_pending_engineer_approval),
    activeFault: null,
    geometrySpec,
  };
}

// --- Live Enterprise API Methods ---

export async function fetchMachines(): Promise<{ machines: MachineAsset[]; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<Record<string, unknown> | Array<Record<string, unknown>>>("/v1/enterprise/twins/machines");
  if (!res.ok) return { machines: [], source: "OFFLINE", error: res.error };
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data.machines)
      ? (res.data.machines as Array<Record<string, unknown>>)
      : Array.isArray(res.data.items)
        ? (res.data.items as Array<Record<string, unknown>>)
        : [];
  return {
    machines: rawList.map((r, i) => normalizeMachine(r, i)),
    source: "LIVE",
  };
}

export async function fetchMachineDetail(assetId: string): Promise<{ telemetry: Record<string, Array<{ t: string; value: number }>>; latestReading: number | null; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<Record<string, unknown>>(`/v1/enterprise/twins/machines/${encodeURIComponent(assetId)}`);
  if (!res.ok) return { telemetry: {}, latestReading:null, source: "OFFLINE", error: res.error };
  const grouped: Record<string, Array<{ t: string; value: number }>> = {};
  const rows = Array.isArray(res.data.telemetry) ? (res.data.telemetry as Array<Record<string, unknown>>) : [];
  let latestReading = 0;
  for (const row of rows) {
    if (typeof row.value !== "number" || (row.quality && row.quality !== "good")) continue;
    const sig = String(row.signal_name ?? row.signal ?? "signal");
    grouped[sig] = grouped[sig] ?? [];
    const ts = String(row.timestamp ?? row.recorded_at ?? "");
    const timestamp = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(ts) ? ts : `${ts}Z`);
    if (Number.isFinite(timestamp)) latestReading = Math.max(latestReading, timestamp);
    grouped[sig].push({
      t: ts.length >= 19 ? ts.slice(11, 19) : ts,
      value: Number(row.value ?? 0),
    });
  }
  return { telemetry: grouped, latestReading:latestReading || null, source: "LIVE" };
}

export async function fetchKnowledgeGraph(): Promise<KnowledgeGraphData> {
  const res = await apiFetch<{ nodes?: Array<Record<string, unknown>>; edges?: Array<Record<string, unknown>> }>("/v1/enterprise/graph");
  if (!res.ok) return { nodes: [], edges: [], source: "OFFLINE", error: res.error };
  const rawNodes = Array.isArray(res.data.nodes) ? res.data.nodes : [];
  const rawEdges = Array.isArray(res.data.edges) ? res.data.edges : [];
  const nodes: KGNode[] = rawNodes.map((n, i) => {
    const rawKind = String(n.kind ?? n.node_type ?? "asset").toLowerCase();
    const kind: KGNode["kind"] =
      rawKind.includes("exp") || rawKind.includes("sop") || rawKind.includes("lesson") || rawKind.includes("doc")
        ? "experience"
        : rawKind.includes("proc") || rawKind.includes("order") || rawKind.includes("shift") || rawKind.includes("line") || rawKind.includes("dept") || rawKind.includes("org") || rawKind.includes("site") || rawKind.includes("warehouse")
          ? "process"
          : "machine";
    const xVal = n.x ?? n.pos_x;
    const yVal = n.y ?? n.pos_y;
    const hasCustomPos = xVal !== undefined && xVal !== null && yVal !== undefined && yVal !== null && (Number(xVal) !== 0 || Number(yVal) !== 0);
    return {
      id: String(n.id ?? `n-${i}`),
      kind,
      label: String(n.label ?? n.name ?? n.id),
      subtitle: String(n.subtitle ?? n.description ?? rawKind),
      status: (n.status as KGNode["status"]) ?? "healthy",
      x: hasCustomPos ? Number(xVal) * (Math.abs(Number(xVal)) < 30 ? 35 : 1) + 400 : (i % 4) * 235 + 40,
      y: hasCustomPos ? Number(yVal) * (Math.abs(Number(yVal)) < 30 ? 35 : 1) + 180 : Math.floor(i / 4) * 140 + 40,
    };
  });
  const edges: KGEdge[] = rawEdges.map((e, i) => ({
    id: String(e.id ?? `e-${i}`),
    source: String(e.source ?? e.source_id),
    target: String(e.target ?? e.target_id),
    relation: String(e.relation ?? e.edge_type ?? "links"),
  }));
  return { nodes, edges, source: "LIVE" };
}

export async function fetchBlastRadius(assetId: string): Promise<BlastRadiusReport | null> {
  if (!assetId) return null;
  const res = await apiFetch<Record<string, unknown>>(`/v1/enterprise/graph/impact/${encodeURIComponent(assetId)}`);
  if (!res.ok) {
    return {
      assetId,
      assetName: assetId,
      severity: "low",
      downstreamAssets: [],
      ordersAtRisk: [],
      downtimeCostPerHrInr: 0,
      estimatedStoppageHours: 0,
      totalExposureInr: 0,
      qualifiedTechnicians: [],
      spareParts: [],
      lessons: [],
      source: "OFFLINE",
      error: res.error,
    };
  }
  const d = res.data;
  const downstream = Array.isArray(d.downstream_assets)
    ? (d.downstream_assets as Array<Record<string, unknown>>).map((x) => ({
        id: String(x.id ?? x.asset_id ?? ""),
        name: String(x.name ?? x.label ?? x.id ?? ""),
        line: String(x.line ?? x.line_id ?? ""),
        impactType: String(x.impact_type ?? x.edge_type ?? "Downstream dependency"),
      }))
    : [];
  const orders = Array.isArray(d.impacted_orders)
    ? (d.impacted_orders as Array<Record<string, unknown>>).map((x) => ({
        id: String(x.order_no ?? x.id ?? ""),
        product: String(x.product ?? x.sku ?? ""),
        qty: Number(x.quantity ?? 0),
        due: String(x.due_date ?? x.due ?? ""),
        valueInr: Number(x.value_inr ?? 0),
      }))
    : [];
  const spares = Array.isArray(d.spare_parts)
    ? (d.spare_parts as Array<Record<string, unknown>>).map((x) => {
        const inStock = Number(x.quantity_on_hand ?? x.in_stock ?? 0);
        const req = Number(x.required ?? 1);
        return {
          id: String(x.id ?? x.sku ?? ""),
          sku: String(x.sku ?? x.id ?? ""),
          name: String(x.name ?? x.sku ?? ""),
          required: req,
          inStock,
          readiness: (inStock >= req ? "ready" : inStock > 0 ? "low" : "missing") as "ready" | "low" | "missing",
        };
      })
    : [];
  const lessons = Array.isArray(d.matched_lessons)
    ? (d.matched_lessons as Array<Record<string, unknown>>).map((x) => ({
        id: String(x.id ?? ""),
        title: String(x.title ?? ""),
        language: String(x.language_code ?? "en-IN"),
        verified: String(x.status ?? "") === "approved",
        confidence: Number(x.confidence ?? 0.85),
      }))
    : [];
  const techs = Array.isArray(d.qualified_technicians)
    ? (d.qualified_technicians as Array<Record<string, unknown>>).map((x, idx) => ({
        id: String(x.id ?? `tech-${idx}`),
        name: String(x.name ?? x.lead ?? ""),
        shift: String(x.shift ?? x.shift_name ?? ""),
        language: String(x.language ?? x.language_code ?? "en-IN"),
        available: x.available !== false,
      }))
    : [];
  const costHr = Number(d.downtime_cost_per_hr ?? d.downtime_cost_per_hr_inr ?? 0);
  const estHours = Number(d.estimated_stoppage_hours ?? (costHr > 0 ? 4 : 0));
  return {
    assetId: String(d.asset_id ?? assetId),
    assetName: String(d.asset_name ?? assetId),
    severity: (String(d.severity ?? "low").toLowerCase() as BlastRadiusReport["severity"]) || "low",
    riskScore: d.risk_score !== undefined ? Number(d.risk_score) : undefined,
    downstreamAssets: downstream,
    ordersAtRisk: orders,
    downtimeCostPerHrInr: costHr,
    estimatedStoppageHours: estHours,
    totalExposureInr: Number(d.total_exposure_inr ?? costHr * estHours),
    qualifiedTechnicians: techs,
    spareParts: spares,
    lessons,
    source: "LIVE",
  };
}

export async function sendSimulatorControl(payload: {
  action: "inject" | "clear" | "industry" | "start" | "stop" | "status";
  assetId?: string;
  fault?: FaultType;
  industry?: IndustryId;
}): Promise<{ ok: boolean; source: DataSourceMode; message: string; streaming?: boolean }> {
  const res = await apiFetch<{ live: boolean; message?: string; data?: { streaming?: boolean } }>("/v1/enterprise/simulator/control", {
    method: "POST",
    body: JSON.stringify({
      action: payload.action === "industry" ? "switch_industry" : payload.action,
      asset_id: payload.assetId, fault_type: payload.fault, industry: payload.industry,
    }),
  });
  if (!res.ok) {
    return { ok: false, source: "OFFLINE", message: res.error };
  }
  if (!res.data.live) return { ok:false, source:"OFFLINE", message:"Simulator is unavailable." };
  return { ok:true, source:"LIVE", message:res.data.message ?? `Simulator ${payload.action} executed.`, streaming:res.data.data?.streaming };
}

export async function fetchExperience(): Promise<{ records: ExperienceRecord[]; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<{ items?: Array<Record<string, unknown>>; documents?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>("/v1/enterprise/twins/experience");
  if (!res.ok) return { records: [], source: "OFFLINE", error: res.error };
  const list = Array.isArray(res.data) ? res.data : res.data.documents ?? res.data.items ?? [];
  const records: ExperienceRecord[] = list.map((d) => ({
    id: String(d.id ?? ""),
    title: String(d.title ?? "Untitled document"),
    type: (d.doc_type === "sop" || d.doc_type === "manual" ? d.doc_type : "lesson") as ExperienceRecord["type"],
    assetIds: d.asset_id ? [String(d.asset_id)] : Array.isArray(d.asset_ids) ? (d.asset_ids as string[]) : [],
    faultCode: String(d.fault_code ?? (Array.isArray(d.tags) && d.tags[0] ? d.tags[0] : "—")),
    language: String(d.language_code ?? d.language ?? "en-IN"),
    status: (String(d.status ?? "pending_review") as ExperienceRecord["status"]),
    author: String(d.author ?? "Operator"),
    reviewer: d.reviewed_by ? String(d.reviewed_by) : undefined,
    updatedAt: String(d.updated_at ?? d.created_at ?? "").slice(0, 10),
    summary: String(d.summary ?? String(d.content ?? "").slice(0, 220)),
    content: String(d.content ?? ""),
    steps: Array.isArray(d.steps)
      ? (d.steps as string[])
      : String(d.content ?? "")
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 8),
    safetyWarnings: Array.isArray(d.safety_warnings) ? (d.safety_warnings as string[]) : [],
    spareParts: Array.isArray(d.spare_parts) ? (d.spare_parts as string[]) : [],
    citations: Array.isArray(d.citations) ? (d.citations as string[]) : [],
    extractionProvider: (d.extracted as { provider?: string } | undefined)?.provider,
    translations: (d.translations ?? d.translations_json ?? undefined) as ExperienceRecord["translations"],
  }));
  return { records, source: "LIVE" };
}

export async function createExperience(payload: {
  title: string;
  doc_type: "sop" | "manual" | "lesson";
  asset_id?: string | null;
  content: string;
  summary?: string;
  language_code: string;
  tags?: string[];
}): Promise<{ ok: boolean; error?: string; id?: string }> {
  const res = await apiFetch<{ id?: string }>("/v1/enterprise/twins/experience", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.ok ? { ok: true, id: res.data.id } : { ok: false, error: res.error };
}

export async function uploadExperienceFile(
  file: File,
  assetId: string | null,
  languageCode: string
): Promise<{ ok: boolean; error?: string; id?: string; summary?: string; extracted?: { provider?: string; status?: string; pages?: { page: number; text: string }[] } }> {
  const fd = new FormData();
  fd.append("file", file);
  const qs = new URLSearchParams();
  if (assetId) qs.set("asset_id", assetId);
  qs.set("language_code", languageCode);
  const res = await apiFetch<{ id?: string; summary?: string; extracted?: { provider?: string; status?: string; pages?: { page: number; text: string }[] } }>(`/v1/enterprise/twins/experience/upload?${qs.toString()}`, {
    method: "POST",
    body: fd,
  });
  return res.ok ? { ok: true, ...res.data } : { ok: false, error: res.error };
}

export async function reviewExperience(
  docId: string,
  decision: "approved" | "rejected" | "retired"
): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch(`/v1/enterprise/twins/experience/${encodeURIComponent(docId)}/review`, {
    method: "POST",
    body: JSON.stringify({ decision, note: "" }),
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function extractDocumentPreview(fileName: string, text: string): Promise<DocumentExtractionPreview> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/documents/extract", {
    method: "POST",
    body: JSON.stringify({ file_name: fileName, content: text }),
  });
  if (!res.ok) {
    return {
      fileName,
      provider: "offline",
      faultCodes: [],
      repairSteps: [],
      safetyWarnings: [],
      spareParts: [],
      confidence: 0,
      summary: "",
      error: res.error,
    };
  }
  return {
    fileName,
    provider: String(res.data.provider ?? "sarvam_mock"),
    faultCodes: Array.isArray(res.data.fault_codes) ? (res.data.fault_codes as string[]) : [],
    repairSteps: Array.isArray(res.data.repair_steps) ? (res.data.repair_steps as string[]) : [],
    safetyWarnings: Array.isArray(res.data.safety_warnings) ? (res.data.safety_warnings as string[]) : [],
    spareParts: Array.isArray(res.data.spare_parts) ? (res.data.spare_parts as string[]) : [],
    confidence: Number(res.data.confidence ?? 0),
    summary: String(res.data.summary ?? "Document extraction completed."),
  };
}

export async function translateExperience(
  docId: string,
  targetLanguage: string,
  section = 0
): Promise<{ ok: boolean; sourceText?: string; sections?: number; title?: string; summary?: string; steps?: string[]; provider?: string; error?: string }> {
  const res = await apiFetch<Record<string, unknown>>(
    `/v1/enterprise/twins/experience/${encodeURIComponent(docId)}/translate`,
    {
      method: "POST",
      body: JSON.stringify({ target_language: targetLanguage, section }),
    }
  );
  if (!res.ok) return { ok: false, error: res.error };
  return {
    ok: true,
    sourceText: String(res.data.source_text ?? ""),
    sections: Number(res.data.sections ?? 1),
    title: res.data.translated_title ? String(res.data.translated_title) : undefined,
    summary: String(res.data.translated_text ?? res.data.translation ?? ""),
    steps: Array.isArray(res.data.translated_steps) ? (res.data.translated_steps as string[]) : undefined,
    provider: String(res.data.provider ?? "sarvam_mock"),
  };
}

export async function fetchProcessTwin(): Promise<ProcessTwinData> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/twins/process");
  if (!res.ok) {
    return { shifts: [], orders: [], calendarNotes: [], responsibilities: [], source: "OFFLINE", error: res.error };
  }
  const rawShifts = Array.isArray(res.data.shifts) ? (res.data.shifts as Array<Record<string, unknown>>) : [];
  const rawOrders = Array.isArray(res.data.production_orders)
    ? (res.data.production_orders as Array<Record<string, unknown>>)
    : Array.isArray(res.data.orders)
      ? (res.data.orders as Array<Record<string, unknown>>)
      : [];

  return {
    source: "LIVE",
    shifts: rawShifts.map((s) => ({
      id: String(s.id ?? ""),
      name: String(s.name ?? s.shift_name ?? "Shift"),
      window: String(s.window ?? `${s.start_time ?? "06:00"} – ${s.end_time ?? "14:00"}`),
      site: String(s.site ?? s.site_id ?? ""),
      supervisor: String(s.supervisor ?? s.lead ?? s.lead_name ?? "Unassigned"),
      language: String(s.language ?? s.language_code ?? "en-IN"),
      headcount: Number(s.headcount ?? 0),
      active: Boolean(s.active ?? s.is_current),
      linkedWorkflowIds: Array.isArray(s.linked_workflow_ids) ? (s.linked_workflow_ids as string[]) : [],
    })),
    orders: rawOrders.map((o) => ({
      id: String(o.order_no ?? o.id ?? ""),
      sku: String(o.sku ?? o.product_code ?? ""),
      product: String(o.product ?? o.product_name ?? o.name ?? o.order_no ?? "Order"),
      line: String(o.line ?? o.line_id ?? ""),
      assetIds: Array.isArray(o.asset_ids) ? (o.asset_ids as string[]) : o.asset_id ? [String(o.asset_id)] : [],
      quantity: Number(o.quantity ?? o.target_qty ?? 0),
      completed: Number(o.completed ?? o.completed_qty ?? 0),
      due: String(o.due_date ?? o.due ?? ""),
      priority: (String(o.priority ?? "standard") as ProductionOrder["priority"]),
      status: (String(o.status ?? "scheduled") as ProductionOrder["status"]),
      valueInr: Number(o.value_inr ?? 0),
    })),
    calendarNotes: Array.isArray(res.data.calendar_notes) ? (res.data.calendar_notes as ProcessTwinData["calendarNotes"]) : [],
    responsibilities: Array.isArray(res.data.responsibilities) ? (res.data.responsibilities as ResponsibilityEntry[]) : [],
  };
}

export async function createProcessShift(data: {
  name: string;
  start_time: string;
  end_time: string;
  lead: string;
  language_code: string;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch("/v1/enterprise/twins/process", {
    method: "POST",
    body: JSON.stringify({ record_type: "shift_schedule", data }),
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function createProcessOrder(data: {
  order_no: string;
  sku: string;
  product: string;
  line_id: string;
  quantity: number;
  due_date: string;
  priority: "standard" | "high" | "critical";
  value_inr: number;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch("/v1/enterprise/twins/process", {
    method: "POST",
    body: JSON.stringify({ record_type: "production_order", data }),
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

function normalizeWorkflow(raw: Record<string, unknown>): EnterpriseWorkflow {
  const graph = (raw.graph ?? raw.dag ?? {}) as Record<string, unknown>;
  const rule = (raw.rule_spec ?? {}) as Record<string, unknown>;
  const nodes = (Array.isArray(raw.nodes) ? raw.nodes : Array.isArray(graph.nodes) ? graph.nodes : []) as WorkflowNode[];
  const edges = (Array.isArray(raw.edges) ? raw.edges : Array.isArray(graph.edges) ? graph.edges : []) as WorkflowEdge[];
  const versionsRaw = Array.isArray(raw.versions) ? (raw.versions as Array<Record<string, unknown>>) : [];
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? "Workflow"),
    description: String(raw.description ?? ""),
    instruction: String(raw.instruction ?? rule.instruction ?? raw.description ?? ""),
    language: String(raw.language_code ?? raw.language ?? "en-IN"),
    assetId: String(raw.asset_id ?? rule.asset_id ?? ""),
    signal: String(rule.signal ?? rule.signal_name ?? ""),
    durationSeconds: Number(rule.duration_seconds ?? 300),
    thresholdRef: String(rule.threshold_ref ?? "Pending engineer limit"),
    status: (String(raw.status ?? "pending_approval") as EnterpriseWorkflow["status"]),
    createdBy: String(raw.created_by ?? "user"),
    approvedBy: raw.approved_by ? String(raw.approved_by) : undefined,
    requiresApproval: raw.requires_approval !== false,
    requiresEngineerLimitApproval: Boolean(rule.requires_engineer_limit_approval),
    version: `v${raw.current_version ?? raw.version ?? 1}`,
    versions: versionsRaw.map((v) => ({
      version: `v${v.version ?? 1}`,
      createdAt: String(v.created_at ?? "").slice(0, 10),
      createdBy: String(v.created_by ?? "user"),
      note: String(v.note ?? ""),
      status: (String(v.status ?? "draft") as WorkflowVersion["status"]),
    })),
    nodes,
    edges,
    lastSimulation: Array.isArray(raw.last_simulation) ? (raw.last_simulation as SimulationVerdict[]) : undefined,
    updatedAt: String(raw.updated_at ?? raw.created_at ?? ""),
  };
}

export async function fetchWorkflows(): Promise<{ workflows: EnterpriseWorkflow[]; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<{ items?: Array<Record<string, unknown>>; workflows?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>("/v1/enterprise/workflows");
  if (!res.ok) return { workflows: [], source: "OFFLINE", error: res.error };
  const list = Array.isArray(res.data) ? res.data : res.data.workflows ?? res.data.items ?? [];
  return { workflows: list.map(normalizeWorkflow), source: "LIVE" };
}

export async function runVoiceCommand(prompt: string, language: string): Promise<VoiceCommandResult> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/voice/command", {
    method: "POST",
    body: JSON.stringify({ transcript: prompt, text: prompt, language }),
  });
  if (!res.ok) {
    return {
      ok: false,
      transcript: prompt,
      language,
      provider: "offline",
      intent: "",
      summary: "",
      traces: [],
      source: "OFFLINE",
      error: res.error,
    };
  }
  const wfRaw = (res.data.workflow ?? res.data.dag ?? null) as Record<string, unknown> | null;
  const tracesRaw = Array.isArray(res.data.traces) ? (res.data.traces as Array<Record<string, unknown>>) : [];
  const traces: AgentTrace[] = tracesRaw.map((t, i) => ({
    id: String(t.id ?? `tr-${i}`),
    agent: String(t.agent ?? "Agent"),
    action: String(t.action ?? "execute"),
    inputSummary: String(t.input_summary ?? t.inputSummary ?? ""),
    outputSummary: String(t.output_summary ?? t.outputSummary ?? ""),
    citations: Array.isArray(t.citations) ? (t.citations as string[]) : [],
    governanceChecks: Array.isArray(t.governance_checks)
      ? (t.governance_checks as Array<{ rule: string; passed: boolean }>)
      : [],
    latencyMs: Number(t.latency_ms ?? t.latencyMs ?? 0),
    timestamp: String(t.timestamp ?? ""),
  }));

  const workflowDraft =
    wfRaw && (Array.isArray(wfRaw.nodes) || Array.isArray((wfRaw.graph as Record<string, unknown> | undefined)?.nodes))
      ? normalizeWorkflow({
          ...wfRaw,
          id: wfRaw.id ?? `draft-${Date.now()}`,
          name: wfRaw.name ?? "Compiled Voice Workflow",
          instruction: prompt,
          language_code: language,
          status: wfRaw.status ?? "pending_approval",
        })
      : undefined;

  return {
    ok: true,
    transcript: String(res.data.transcript ?? prompt),
    language,
    provider: String(res.data.provider ?? "sarvam_mock"),
    intent: String(res.data.intent ?? "create_workflow"),
    summary: String(res.data.summary ?? "Voice command processed."),
    audioBase64: (res.data.audio_base64 as string | null) ?? null,
    audioMime: String(res.data.audio_mime ?? "audio/wav"),
    workflowDraft,
    traces,
    source: "LIVE",
  };
}

export async function createWorkflow(wf: EnterpriseWorkflow): Promise<{ ok: boolean; workflow?: EnterpriseWorkflow; error?: string }> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/workflows", {
    method: "POST",
    body: JSON.stringify({
      name: wf.name,
      description: wf.description,
      asset_id: wf.assetId || null,
      language_code: wf.language,
      graph: { nodes: wf.nodes, edges: wf.edges },
      rule_spec: {
        instruction: wf.instruction,
        signal: wf.signal,
        duration_seconds: wf.durationSeconds,
        threshold_ref: wf.thresholdRef,
        requires_engineer_limit_approval: wf.requiresEngineerLimitApproval,
      },
    }),
  });
  return res.ok ? { ok: true, workflow: normalizeWorkflow(res.data) } : { ok: false, error: res.error };
}

export async function runWorkflowSimulation(wf: EnterpriseWorkflow): Promise<{ verdicts: SimulationVerdict[]; error?: string }> {
  const res = await apiFetch<{ results?: Array<Record<string, unknown>>; verdicts?: Array<Record<string, unknown>> }>(
    `/v1/enterprise/workflows/${encodeURIComponent(wf.id)}/simulate`,
    { method: "POST", body: JSON.stringify({ workflow: wf }) }
  );
  if (!res.ok) return { verdicts: [], error: res.error };
  const raw = res.data.results ?? res.data.verdicts ?? [];
  return {
    verdicts: raw.map((r) => ({
      scenario: String(r.scenario ?? "scenario"),
      verdict: String(r.verdict ?? "EVALUATED"),
      expectedAlert: Boolean(r.expected_alert ?? r.expectedAlert),
      actualAlert: Boolean(r.actual_alert ?? r.actualAlert),
      passed: r.passed !== false,
      summary: String(r.summary ?? r.reason ?? ""),
      timeline: Array.isArray(r.timeline) ? (r.timeline as string[]) : [],
    })),
  };
}

export async function approveWorkflow(workflowId: string, note = ""): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch(`/v1/enterprise/workflows/${encodeURIComponent(workflowId)}/approve`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function fetchAgents(): Promise<{ agents: AgentInfo[]; source: DataSourceMode }> {
  const res = await apiFetch<{ agents?: Array<Record<string, unknown>> }>("/v1/enterprise/ai/agents");
  if (!res.ok || !Array.isArray(res.data.agents) || res.data.agents.length === 0) {
    return { agents: AGENT_REGISTRY, source: "OFFLINE" };
  }
  return {
    source: "LIVE",
    agents: res.data.agents.map((a) => ({
      id: String(a.id ?? a.name ?? "Agent"),
      name: String(a.name ?? a.id ?? "Agent"),
      category: (["onboarding", "intelligence", "execution", "governance"].includes(String(a.category))
        ? String(a.category)
        : "execution") as AgentInfo["category"],
      purpose: String(a.purpose ?? a.description ?? ""),
      status: (["ready", "active", "standby"].includes(String(a.status)) ? String(a.status) : "ready") as AgentInfo["status"],
      guardrail: String(a.guardrail ?? "Governance enforced"),
    })),
  };
}

export async function fetchTraces(): Promise<{ traces: AgentTrace[]; source: DataSourceMode }> {
  const res = await apiFetch<{ traces?: Array<Record<string, unknown>> }>("/v1/enterprise/ai/traces");
  if (!res.ok || !Array.isArray(res.data.traces)) return { traces: [], source: "OFFLINE" };
  return {
    source: "LIVE",
    traces: res.data.traces.map((t, i) => ({
      id: String(t.id ?? `tr-${i}`),
      agent: String(t.agent ?? "Agent"),
      action: String(t.action ?? "execute"),
      inputSummary: String(t.input_summary ?? t.inputSummary ?? ""),
      outputSummary: String(t.output_summary ?? t.outputSummary ?? ""),
      citations: Array.isArray(t.citations) ? (t.citations as string[]) : [],
      governanceChecks: Array.isArray(t.governance_checks)
        ? (t.governance_checks as Array<{ rule: string; passed: boolean }>)
        : [],
      latencyMs: Number(t.latency_ms ?? t.latencyMs ?? 0),
      timestamp: String(t.timestamp ?? ""),
    })),
  };
}

export async function fetchIncidents(): Promise<{ incidents: IncidentRecord[]; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<{ items?: Array<Record<string, unknown>>; incidents?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>("/v1/enterprise/incidents");
  if (!res.ok) return { incidents: [], source: "OFFLINE", error: res.error };
  const list = Array.isArray(res.data) ? res.data : res.data.incidents ?? res.data.items ?? [];
  return {
    source: "LIVE",
    incidents: list.map((x) => ({
      id: String(x.id ?? ""),
      title: String(x.title ?? "Incident"),
      assetId: String(x.asset_id ?? x.assetId ?? ""),
      assetName: String(x.asset_name ?? x.asset_id ?? ""),
      severity: (String(x.severity ?? "medium") as IncidentRecord["severity"]),
      status: (String(x.status ?? "open") as IncidentRecord["status"]),
      detectedAt: String(x.created_at ?? x.detected_at ?? "").slice(0, 16).replace("T", " "),
      assignedTo: String(x.assigned_to ?? "Unassigned"),
      sapNotificationId: String(x.sap_notification_id ?? x.sapNotificationId ?? "—"),
      sapSyncStatus: x.sap_notification_id ? "synced" : "none",
      triggerReason: String(x.description ?? x.signal_name ?? ""),
      blastRadiusSummary: String(x.blast_radius_summary ?? (x.impact_summary ? JSON.stringify(x.impact_summary) : "—")),
      ordersImpacted: Number(x.orders_impacted ?? 0),
      costPerHrInr: Number(x.downtime_cost_per_hr ?? x.cost_per_hr_inr ?? 0),
      acknowledgedBy: x.acknowledged_by ? String(x.acknowledged_by) : undefined,
      resolvedNote: x.resolved_note ? String(x.resolved_note) : undefined,
    })),
  };
}

export async function patchIncident(id: string, patch: { status?: string; assigned_to?: string }): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch(`/v1/enterprise/incidents/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function fetchHandovers(): Promise<{ handovers: HandoverRecord[]; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<{ items?: Array<Record<string, unknown>>; handovers?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>("/v1/enterprise/handovers");
  if (!res.ok) return { handovers: [], source: "OFFLINE", error: res.error };
  const list = Array.isArray(res.data) ? res.data : res.data.handovers ?? res.data.items ?? [];
  return {
    source: "LIVE",
    handovers: list.map((h) => ({
      id: String(h.id ?? ""),
      shiftFrom: String(h.from_shift ?? h.shift_from ?? "Shift A"),
      shiftTo: String(h.to_shift ?? h.shift_to ?? "Shift B"),
      createdAt: String(h.created_at ?? "").slice(0, 16).replace("T", " "),
      author: String(h.outgoing_lead ?? h.author ?? "Supervisor"),
      language: String(h.language_code ?? h.language ?? "en-IN"),
      summary: String(h.summary ?? ""),
      openRisks: Array.isArray(h.open_risks) ? (h.open_risks as string[]) : [],
      actionsNextShift: Array.isArray(h.actions_next_shift) ? (h.actions_next_shift as string[]) : [],
      citations: Array.isArray(h.citations)
        ? (h.citations as Array<string | Record<string, unknown>>).map((c) => (typeof c === "string" ? c : String(c.id ?? c.label ?? "")))
        : [],
      provider: String(h.provider ?? "live"),
      audioBase64: (h.audio_base64 as string | null) ?? null,
    })),
  };
}

export async function createHandover(payload: {
  from_shift: string;
  to_shift: string;
  language_code: string;
  summary: string;
  outgoing_lead?: string;
  audio_base64?: string | null;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  const res = await apiFetch<{ id?: string }>("/v1/enterprise/handovers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.ok ? { ok: true, id: res.data.id } : { ok: false, error: res.error };
}

export async function generateHandoverBrief(
  language: string,
  notes: string
): Promise<{ ok: boolean; summary?: string; openRisks?: string[]; actionsNextShift?: string[]; citations?: string[]; audioBase64?: string | null; provider?: string; error?: string }> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/handover/brief", {
    method: "POST",
    body: JSON.stringify({ language, notes }),
  });
  if (!res.ok) return { ok: false, error: res.error };
  return {
    ok: true,
    summary: String(res.data.summary ?? ""),
    openRisks: Array.isArray(res.data.open_risks) ? (res.data.open_risks as string[]) : [],
    actionsNextShift: Array.isArray(res.data.actions_next_shift) ? (res.data.actions_next_shift as string[]) : [],
    citations: Array.isArray(res.data.citations) ? (res.data.citations as string[]) : [],
    audioBase64: (res.data.audio_base64 as string | null) ?? null,
    provider: String(res.data.provider ?? "sarvam_mock"),
  };
}

export async function fetchInventory(): Promise<{ parts: SparePartRecord[]; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<{ items?: Array<Record<string, unknown>>; spare_parts?: Array<Record<string, unknown>>; parts?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>("/v1/enterprise/inventory");
  if (!res.ok) return { parts: [], source: "OFFLINE", error: res.error };
  const list = Array.isArray(res.data)
    ? res.data
    : res.data.spare_parts ?? res.data.parts ?? res.data.items ?? [];
  return {
    source: "LIVE",
    parts: list.map((p) => {
      const qty = Number(p.quantity_on_hand ?? p.in_stock ?? 0);
      const min = Number(p.reorder_point ?? p.min_stock ?? 2);
      return {
        id: String(p.id ?? p.sku ?? ""),
        sku: String(p.sku ?? ""),
        name: String(p.name ?? p.sku ?? ""),
        category: String(p.category ?? "mechanical"),
        warehouse: String(p.warehouse ?? "Main Store"),
        inStock: qty,
        minStock: min,
        reorderQty: Number(p.reorder_qty ?? Math.max(min * 2, 1)),
        unitCostInr: Number(p.unit_cost_inr ?? 0),
        leadTimeDays: Number(p.lead_time_days ?? 5),
        sapMaterialId: String(p.sap_material_no ?? p.sap_material_id ?? "—"),
        sapSyncStatus: p.sap_material_no ? "synced" : "none",
        lastChecked: String(p.updated_at ?? "").slice(0, 10) || "—",
        linkedAssetIds: Array.isArray(p.compatible_assets) ? (p.compatible_assets as string[]) : [],
        status: qty <= 0 ? "critical" : qty < min ? "low" : "optimal",
      };
    }),
  };
}

export async function createSparePart(payload: {
  sku: string;
  name: string;
  category: string;
  quantity_on_hand: number;
  reorder_point: number;
  lead_time_days: number;
  unit_cost_inr: number;
  sap_material_no?: string;
  compatible_assets?: string[];
}): Promise<{ ok: boolean; error?: string }> {
  const res = await apiFetch("/v1/enterprise/inventory", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.ok ? { ok: true } : { ok: false, error: res.error };
}

export async function checkSapStock(materialNos: string[]): Promise<{ ok: boolean; message: string }> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/inventory/check-sap", {
    method: "POST",
    body: JSON.stringify({ material_nos: materialNos }),
  });
  return res.ok
    ? { ok: true, message: `SAP S/4HANA stock check succeeded for ${materialNos.join(", ")}.` }
    : { ok: false, message: res.error };
}

export async function createSapNotification(payload: {
  asset_id: string;
  title: string;
  description: string;
  notification_type?: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  const res = await apiFetch<{ notification_id?: string; id?: string }>("/v1/enterprise/sap/notifications", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return res.ok
    ? { ok: true, id: res.data.notification_id ?? res.data.id }
    : { ok: false, error: res.error };
}

export async function fetchPredictions(machines: MachineAsset[] = []): Promise<{ predictions: PredictionRecord[]; source: DataSourceMode; error?: string }> {
  const res = await apiFetch<{ items?: Array<Record<string, unknown>>; predictions?: Array<Record<string, unknown>> }>("/v1/enterprise/intelligence/predictions");
  if (!res.ok) return { predictions: [], source: "OFFLINE", error: res.error };
  const items = res.data.predictions ?? res.data.items ?? [];
  const mById = new Map(machines.map((m) => [m.id.toLowerCase(), m]));
  const mapped: PredictionRecord[] = items.map((r) => {
    const assetId = String(r.assetId ?? r.asset_id ?? "");
    const m = mById.get(assetId.toLowerCase());
    const health = Math.round(Number(r.healthScore ?? r.health_score ?? m?.healthScore ?? 0));
    const rul = Math.round(Number(r.rulHours ?? r.rul_hours ?? m?.rulHours ?? 0));
    const rulLow = Math.round(Number(r.rulLowHours ?? r.rul_low_hours ?? rul));
    const rulHigh = Math.round(Number(r.rulHighHours ?? r.rul_high_hours ?? rul));
    const drift = Number(Number(r.driftScore ?? r.drift_score ?? 0).toFixed(2));
    const sevRaw = String(r.status ?? r.severity ?? "").toLowerCase();
    const status: MachineStatus =
      sevRaw === "critical" || sevRaw === "warning" || sevRaw === "watch" || sevRaw === "healthy" || sevRaw === "offline"
        ? (sevRaw as MachineStatus)
        : deriveStatus(health);
    const cusum = Number(r.cusum_pos ?? 0);
    const ewma = Number(r.ewma_value ?? 0);
    const method: PredictionRecord["anomalyMethod"] = cusum > 1 ? "CUSUM" : ewma > 0 ? "EWMA" : "Z-Score";
    return {
      assetId,
      assetName: String(r.assetName ?? m?.name ?? assetId),
      line: String(r.line ?? m?.line ?? ""),
      healthScore: health,
      rulHours: rul,
      rulLowHours: rulLow,
      rulHighHours: rulHigh,
      driftScore: drift,
      primarySignal: String(r.primarySignal ?? r.signal_name ?? ""),
      anomalyMethod: method,
      rootCauseHypothesis: String(r.rootCauseHypothesis ?? r.excursion_state ?? ""),
      confidence: Number(r.confidence ?? 0),
      recommendedAction: String(r.recommendedAction ?? r.recommended_action ?? ""),
      sapDraftId: (r.sapDraftId ?? r.draft_sap_notification_id ?? undefined) as string | undefined,
      evidenceCitations: Array.isArray(r.evidenceCitations)
        ? (r.evidenceCitations as string[])
        : [String(r.estimator ?? "deterministic-rul"), String(r.signal_name ?? "telemetry")].filter(Boolean),
      status,
    };
  });
  return { predictions: mapped, source: "LIVE" };
}

export async function generateAdaptationProposal(industry: IndustryId, description: string): Promise<AdaptationProposal> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/adapt/propose", {
    method: "POST",
    body: JSON.stringify({ industry, description }),
  });
  if (!res.ok) {
    return {
      industry,
      facilitySummary: description,
      status: "pending_engineer_approval",
      provider: "offline",
      proposedTwins: [],
      signalMappings: [],
      draftPipelines: [],
      governanceNote: "",
      error: res.error,
    };
  }
  return {
    industry,
    facilitySummary: String(res.data.facility_summary ?? description),
    status: "pending_engineer_approval",
    provider: String(res.data.provider ?? "sarvam_mock"),
    proposedTwins: (res.data.proposed_twins as AdaptationProposal["proposedTwins"]) ?? [],
    signalMappings: (res.data.signal_mappings as AdaptationProposal["signalMappings"]) ?? [],
    draftPipelines: (res.data.draft_pipelines as AdaptationProposal["draftPipelines"]) ?? [],
    governanceNote: "All proposed schemas & limits require human engineer approval prior to activation.",
  };
}

// --- AI 3D Digital Twin Synthesis (strictly live backend) ---

export async function synthesizeTwin(req: SynthesizeTwinRequest): Promise<SynthesizeTwinResponse> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/twins/synthesize", {
    method: "POST",
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    return {
      provider: "offline",
      source: "OFFLINE",
      limits_pending_engineer_approval: true,
      summary: "",
      machines: [],
      error: res.error,
    };
  }
  const machines = Array.isArray(res.data.machines) ? (res.data.machines as SynthesizedMachine[]) : [];
  return {
    provider: String(res.data.provider ?? "sarvam_mock"),
    source: "LIVE",
    limits_pending_engineer_approval: true,
    summary: String(res.data.summary ?? `Synthesized ${machines.length} 3D Digital Twin assembly(ies).`),
    machines,
  };
}

export async function materializeTwins(
  machines: SynthesizedMachine[],
  approveLimits = false,
  targetAssetId?: string
): Promise<{ ok: boolean; created: MachineAsset[]; source: DataSourceMode; message: string }> {
  const res = await apiFetch<{ message?: string; machines?: Array<Record<string, unknown>>; created?: Array<Record<string, unknown>> }>(
    "/v1/enterprise/twins/materialize",
    {
      method: "POST",
      body: JSON.stringify({ machines, approve_limits: approveLimits, target_asset_id: targetAssetId }),
    }
  );
  if (!res.ok) {
    return { ok: false, created: [], source: "OFFLINE", message: res.error };
  }
  const list = res.data.machines ?? res.data.created ?? [];
  const created = list.map((r, i) => normalizeMachine(r, i));
  return {
    ok: true,
    created,
    source: "LIVE",
    message: res.data.message ?? `Materialized ${created.length || machines.length} twin(s) into Core API & Knowledge Graph.`,
  };
}

export function formatInr(amount: number): string {
  if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(2)} L`;
  return `₹${amount.toLocaleString("en-IN")}`;
}
