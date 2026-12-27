// Self-contained typed API client for Kriyant Enterprise Twin, Studio & Operations pages.
// Talks to /v1/enterprise/* (proxied by Next.js rewrite or direct NEXT_PUBLIC_API_BASE_URL)
// and gracefully falls back to realistic multi-industry seed data when backend is unreachable.

export type DataSourceMode = "LIVE" | "DEMO FALLBACK";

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
  value: number;
  warnLimit: number;
  critLimit: number;
  minExpected: number;
  maxExpected: number;
  trend: "stable" | "rising" | "falling" | "volatile";
  history: Array<{ t: string; value: number; anomaly?: boolean }>;
  projected?: Array<{ t: string; value: number; low: number; high: number }>;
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
  healthScore: number; // 0-100
  rulHours: number;
  rulLowHours: number;
  rulHighHours: number;
  driftScore: number; // 0-1
  protocol: string;
  endpoint: string;
  connectorId: string;
  lastSeen: string;
  position: { x: number; z: number; rotation?: number };
  downtimeCostPerHr: number;
  signals: TelemetrySignal[];
  dependencies: string[]; // downstream asset IDs
  sparePartIds: string[];
  lessonIds: string[];
  activeFault?: FaultType | null;
  geometrySpec?: GeometrySpec | null;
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
  primitives: GeometryPrimitive[];
  sensor_pins: SensorPin[];
  bounding_box: [number, number, number];
}

export interface SynthesizedSignal {
  name: string;
  unit: string;
  normal_range: [number, number] | string;
  proposed_limit: number;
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
  provider: "sarvam_live" | "sarvam_mock" | "demo_fallback";
  source: DataSourceMode;
  limits_pending_engineer_approval: boolean;
  summary: string;
  machines: SynthesizedMachine[];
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
}

export interface BlastRadiusReport {
  assetId: string;
  assetName: string;
  severity: "low" | "medium" | "high" | "critical";
  downstreamAssets: Array<{ id: string; name: string; line: string; impactType: string }>;
  ordersAtRisk: Array<{ id: string; product: string; qty: number; due: string; valueInr: number }>;
  downtimeCostPerHrInr: number;
  estimatedStoppageHours: number;
  totalExposureInr: number;
  qualifiedTechnicians: Array<{ id: string; name: string; shift: string; language: string; available: boolean }>;
  spareParts: Array<{ id: string; sku: string; name: string; required: number; inStock: number; readiness: "ready" | "low" | "missing" }>;
  lessons: Array<{ id: string; title: string; language: string; verified: boolean; confidence: number }>;
  source: DataSourceMode;
}

export interface ExperienceRecord {
  id: string;
  title: string;
  type: "sop" | "manual" | "lesson";
  assetIds: string[];
  faultCode: string;
  language: string;
  status: "approved" | "pending_review" | "retired";
  author: string;
  reviewer?: string;
  updatedAt: string;
  summary: string;
  steps: string[];
  safetyWarnings: string[];
  spareParts: string[];
  citations: string[];
  translations?: Record<string, { title: string; summary: string; steps: string[] }>;
}

export interface DocumentExtractionPreview {
  fileName: string;
  provider: "sarvam_live" | "sarvam_mock" | "demo_fallback";
  faultCodes: string[];
  repairSteps: string[];
  safetyWarnings: string[];
  spareParts: string[];
  confidence: number;
  summary: string;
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
  scenario: "brief_spike" | "sustained_breach" | "sensor_gap";
  verdict: "SUPPRESSED" | "TRIGGERED" | "SAFE_HOLD";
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
  status: "draft" | "pending_approval" | "approved" | "active";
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
  transcript: string;
  language: string;
  provider: "sarvam_live" | "sarvam_mock" | "demo_fallback";
  intent: string;
  summary: string;
  audioBase64?: string | null;
  audioMime?: string;
  workflowDraft: EnterpriseWorkflow;
  traces: AgentTrace[];
  source: DataSourceMode;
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
  sapSyncStatus: "synced" | "draft_queued" | "error";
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
  provider: "sarvam_live" | "sarvam_mock" | "demo_fallback";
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
  sapSyncStatus: "synced" | "pending" | "draft_po";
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
  provider: "sarvam_live" | "sarvam_mock" | "demo_fallback";
  proposedTwins: Array<{ archetype: EquipmentArchetype; assetName: string; signals: string[]; protocol: string }>;
  signalMappings: Array<{ rawTag: string; canonicalSignal: string; unit: string; requiresLimitApproval: boolean }>;
  draftPipelines: Array<{ name: string; trigger: string; actions: string[] }>;
  governanceNote: string;
}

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

export const INDUSTRIES: Array<{ id: IndustryId; label: string; site: string }> = [
  { id: "automotive", label: "Automotive", site: "Chennai Plant 01" },
  { id: "pharmaceutical", label: "Pharmaceutical", site: "Pune BioLab 02" },
  { id: "textile", label: "Textile", site: "Coimbatore Mill 03" },
  { id: "food_processing", label: "Food Processing", site: "Nashik Line 04" },
  { id: "electronics", label: "Electronics", site: "Sriperumbudur Fab" },
  { id: "steel", label: "Steel", site: "Jamshedpur Melt 01" },
  { id: "energy", label: "Energy", site: "Kutch Turbine Park" },
  { id: "warehousing", label: "Warehousing", site: "Bengaluru Hub 07" },
];

export const DEFAULT_TANGLISH_PROMPT =
  "Machine 12 vibration continuous ah five minutes limit cross panna maintenance team ku inform panni, spare parts availability check panni ticket create pannu";

export const AGENT_REGISTRY: AgentInfo[] = [
  { id: "IndustryAdaptationAgent", name: "Industry Adaptation", category: "onboarding", purpose: "Proposes twin schemas, tags & pipelines for any sector", status: "ready", guardrail: "Pending engineer approval" },
  { id: "OnboardingAgent", name: "Onboarding", category: "onboarding", purpose: "Guides plant hierarchy & asset registration", status: "ready", guardrail: "No auto-activation" },
  { id: "ConnectorAgent", name: "Connector", category: "onboarding", purpose: "Maps OPC UA, Modbus TCP, S7 & MQTT tag schemas", status: "active", guardrail: "Read-only PLC access" },
  { id: "VoiceAgent", name: "Voice (Saaras/Bulbul)", category: "execution", purpose: "10-language speech-to-intent & spoken read-back", status: "active", guardrail: "Confidence thresholded" },
  { id: "PlanningAgent", name: "Planning (105B)", category: "intelligence", purpose: "Compiles natural language into typed multi-agent DAGs", status: "active", guardrail: "Never invents limits" },
  { id: "MachineAgent", name: "Machine Twin", category: "intelligence", purpose: "Tracks telemetry provenance, limits & health score", status: "active", guardrail: "Deterministic bands" },
  { id: "KnowledgeAgent", name: "Experience Twin", category: "intelligence", purpose: "Retrieves cited SOPs, manuals & verified lessons", status: "active", guardrail: "Verified citations only" },
  { id: "SimulationAgent", name: "Simulation Sandbox", category: "governance", purpose: "Replays brief spike, sustained breach & sensor gap", status: "ready", guardrail: "Isolated sandbox" },
  { id: "MonitoringAgent", name: "Monitoring", category: "execution", purpose: "Continuously evaluates drift (EWMA/CUSUM/Z-score)", status: "active", guardrail: "Runs without LLM" },
  { id: "DiagnosticAgent", name: "Diagnostic (RCA)", category: "intelligence", purpose: "Synthesizes evidence-backed root cause hypotheses", status: "active", guardrail: "Evidence required" },
  { id: "MaintenanceAgent", name: "Maintenance", category: "execution", purpose: "Drafts checklists, technician alerts & work orders", status: "ready", guardrail: "Human approval gate" },
  { id: "InventoryAgent", name: "Inventory", category: "execution", purpose: "Checks spare part stock & Knowledge Graph links", status: "ready", guardrail: "Draft POs only" },
  { id: "ERPAgent", name: "ERP (SAP S/4HANA)", category: "execution", purpose: "Syncs OData maintenance notifications idempotently", status: "active", guardrail: "Idempotent outbox" },
  { id: "HandoverAgent", name: "Handover (Token Factory)", category: "execution", purpose: "Creates multilingual cited shift briefings", status: "ready", guardrail: "Source citations" },
  { id: "GovernanceAgent", name: "Governance", category: "governance", purpose: "Enforces safety invariants & no self-approval", status: "active", guardrail: "Non-overridable lock" },
];

// --- Seed generators ---

// Deterministic epoch anchor so SSR and client hydration ALWAYS produce byte-identical telemetry timestamps.
const SEED_BASE_EPOCH = Date.UTC(2026, 11, 27, 6, 15, 0);

function makeHistory(base: number, slope: number, noise: number, warnLimit: number, anomalyTail = 0): TelemetrySignal["history"] {
  const pts: TelemetrySignal["history"] = [];
  for (let i = 23; i >= 0; i--) {
    const t = new Date(SEED_BASE_EPOCH - i * 5 * 60_000);
    const label = `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`;
    const idx = 23 - i;
    const wave = Math.sin(idx * 0.7) * noise + Math.cos(idx * 1.3) * (noise * 0.4);
    const spike = anomalyTail > 0 && idx >= 24 - anomalyTail ? (idx - (24 - anomalyTail) + 1) * (noise * 1.6) : 0;
    const value = Number((base + slope * idx + wave + spike).toFixed(2));
    pts.push({ t: label, value, anomaly: value >= warnLimit });
  }
  return pts;
}

function makeProjection(lastValue: number, step: number, bandGrowth: number): TelemetrySignal["projected"] {
  const pts: TelemetrySignal["projected"] = [];
  for (let i = 1; i <= 8; i++) {
    const value = Number((lastValue + step * i).toFixed(2));
    const band = Number((bandGrowth * i).toFixed(2));
    pts.push({
      t: `+${i * 12}h`,
      value,
      low: Number(Math.max(0, value - band).toFixed(2)),
      high: Number((value + band).toFixed(2)),
    });
  }
  return pts;
}

export const SEED_MACHINES: MachineAsset[] = [
  {
    id: "M-12",
    code: "PRS-012",
    name: "Hydraulic Stamping Press 12",
    site: "Chennai Plant 01",
    department: "Stamping",
    line: "Line A",
    industry: "automotive",
    archetype: "press",
    status: "warning",
    healthScore: 68,
    rulHours: 42,
    rulLowHours: 31,
    rulHighHours: 58,
    driftScore: 0.78,
    protocol: "Modbus TCP",
    endpoint: "127.0.0.1:5020",
    connectorId: "conn-modbus-press12",
    lastSeen: "2s ago",
    position: { x: -8, z: -4, rotation: 0 },
    downtimeCostPerHr: 185000,
    dependencies: ["M-14", "M-15"],
    sparePartIds: ["SP-BRG-6208", "SP-SEAL-H12"],
    lessonIds: ["EXP-01", "EXP-04"],
    activeFault: "bearing_drift",
    signals: (() => {
      const vibHist = makeHistory(4.1, 0.14, 0.25, 7.0, 5);
      const tmpHist = makeHistory(58, 0.65, 1.1, 74, 4);
      const prsHist = makeHistory(182, 0.3, 2.5, 205, 0);
      return [
        { name: "vibration_rms", label: "Vibration RMS", unit: "mm/s", value: vibHist[vibHist.length - 1].value, warnLimit: 7.0, critLimit: 9.5, minExpected: 1.5, maxExpected: 10.5, trend: "rising", history: vibHist, projected: makeProjection(vibHist[vibHist.length - 1].value, 0.55, 0.45) },
        { name: "bearing_temp", label: "Bearing Temp", unit: "°C", value: tmpHist[tmpHist.length - 1].value, warnLimit: 74, critLimit: 88, minExpected: 35, maxExpected: 95, trend: "rising", history: tmpHist, projected: makeProjection(tmpHist[tmpHist.length - 1].value, 2.1, 1.5) },
        { name: "hydraulic_pressure", label: "Hydraulic Pressure", unit: "bar", value: prsHist[prsHist.length - 1].value, warnLimit: 205, critLimit: 220, minExpected: 150, maxExpected: 225, trend: "stable", history: prsHist },
      ];
    })(),
  },
  {
    id: "M-14",
    code: "ROB-014",
    name: "6-Axis Welding Robot 14",
    site: "Chennai Plant 01",
    department: "Body Shop",
    line: "Line A",
    industry: "automotive",
    archetype: "robot",
    status: "healthy",
    healthScore: 92,
    rulHours: 410,
    rulLowHours: 360,
    rulHighHours: 470,
    driftScore: 0.14,
    protocol: "OPC UA",
    endpoint: "opc.tcp://10.4.12.22:4840",
    connectorId: "conn-opcua-body",
    lastSeen: "1s ago",
    position: { x: -2, z: -4, rotation: Math.PI / 6 },
    downtimeCostPerHr: 120000,
    dependencies: ["M-15"],
    sparePartIds: ["SP-SRV-J4"],
    lessonIds: ["EXP-02"],
    signals: (() => {
      const tq = makeHistory(44, 0.05, 1.2, 68, 0);
      const cur = makeHistory(18.2, 0.04, 0.6, 26, 0);
      return [
        { name: "servo_torque", label: "Axis-4 Torque", unit: "Nm", value: tq[tq.length - 1].value, warnLimit: 68, critLimit: 80, minExpected: 20, maxExpected: 85, trend: "stable", history: tq },
        { name: "weld_current", label: "Weld Current", unit: "A", value: cur[cur.length - 1].value, warnLimit: 26, critLimit: 32, minExpected: 12, maxExpected: 34, trend: "stable", history: cur },
      ];
    })(),
  },
  {
    id: "M-15",
    code: "CNV-015",
    name: "Assembly Transfer Conveyor 15",
    site: "Chennai Plant 01",
    department: "Final Assembly",
    line: "Line A",
    industry: "automotive",
    archetype: "conveyor",
    status: "healthy",
    healthScore: 89,
    rulHours: 315,
    rulLowHours: 270,
    rulHighHours: 365,
    driftScore: 0.21,
    protocol: "MQTT",
    endpoint: "mqtt://edge-chn-01:1883/line-a",
    connectorId: "conn-mqtt-line-a",
    lastSeen: "1s ago",
    position: { x: 4.5, z: -4, rotation: 0 },
    downtimeCostPerHr: 95000,
    dependencies: ["M-21"],
    sparePartIds: ["SP-BELT-T15"],
    lessonIds: ["EXP-03"],
    signals: (() => {
      const spd = makeHistory(1.42, 0.0, 0.03, 1.8, 0);
      const amp = makeHistory(6.8, 0.03, 0.2, 10.5, 0);
      return [
        { name: "belt_speed", label: "Belt Speed", unit: "m/s", value: spd[spd.length - 1].value, warnLimit: 1.8, critLimit: 2.1, minExpected: 0.8, maxExpected: 2.2, trend: "stable", history: spd },
        { name: "motor_current", label: "Drive Current", unit: "A", value: amp[amp.length - 1].value, warnLimit: 10.5, critLimit: 12.8, minExpected: 4, maxExpected: 13.5, trend: "stable", history: amp },
      ];
    })(),
  },
  {
    id: "M-07",
    code: "CNC-007",
    name: "5-Axis CNC Machining Center 07",
    site: "Chennai Plant 01",
    department: "Powertrain",
    line: "Line B",
    industry: "automotive",
    archetype: "cnc",
    status: "watch",
    healthScore: 81,
    rulHours: 146,
    rulLowHours: 118,
    rulHighHours: 180,
    driftScore: 0.44,
    protocol: "MTConnect",
    endpoint: "http://10.4.14.07:5000/current",
    connectorId: "conn-mtc-cnc07",
    lastSeen: "3s ago",
    position: { x: -8, z: 3, rotation: 0 },
    downtimeCostPerHr: 140000,
    dependencies: ["M-15"],
    sparePartIds: ["SP-BRG-6208", "SP-COL-07"],
    lessonIds: ["EXP-01"],
    signals: (() => {
      const sp = makeHistory(3.1, 0.06, 0.18, 5.5, 2);
      const tmp = makeHistory(51, 0.2, 0.8, 66, 0);
      return [
        { name: "spindle_vibration", label: "Spindle Vibration", unit: "mm/s", value: sp[sp.length - 1].value, warnLimit: 5.5, critLimit: 7.5, minExpected: 1.0, maxExpected: 8.2, trend: "rising", history: sp, projected: makeProjection(sp[sp.length - 1].value, 0.18, 0.25) },
        { name: "coolant_temp", label: "Coolant Temp", unit: "°C", value: tmp[tmp.length - 1].value, warnLimit: 66, critLimit: 75, minExpected: 28, maxExpected: 78, trend: "stable", history: tmp },
      ];
    })(),
  },
  {
    id: "M-19",
    code: "RCT-019",
    name: "Jacketed Synthesis Reactor 19",
    site: "Pune BioLab 02",
    department: "API Synthesis",
    line: "Batch C",
    industry: "pharmaceutical",
    archetype: "reactor",
    status: "critical",
    healthScore: 49,
    rulHours: 18,
    rulLowHours: 11,
    rulHighHours: 28,
    driftScore: 0.91,
    protocol: "Siemens S7",
    endpoint: "s7://10.8.2.19:102/rack0/slot1",
    connectorId: "conn-s7-reactor19",
    lastSeen: "1s ago",
    position: { x: -2, z: 3, rotation: 0 },
    downtimeCostPerHr: 290000,
    dependencies: ["M-21"],
    sparePartIds: ["SP-VALVE-R19", "SP-SEAL-H12"],
    lessonIds: ["EXP-04"],
    activeFault: "thermal_runaway",
    signals: (() => {
      const temp = makeHistory(112, 0.9, 1.4, 128, 6);
      const p = makeHistory(4.6, 0.08, 0.12, 6.0, 4);
      return [
        { name: "jacket_temp", label: "Reactor Temp", unit: "°C", value: temp[temp.length - 1].value, warnLimit: 128, critLimit: 140, minExpected: 80, maxExpected: 148, trend: "rising", history: temp, projected: makeProjection(temp[temp.length - 1].value, 2.4, 1.8) },
        { name: "vessel_pressure", label: "Vessel Pressure", unit: "bar", value: p[p.length - 1].value, warnLimit: 6.0, critLimit: 7.2, minExpected: 2.0, maxExpected: 7.8, trend: "rising", history: p },
      ];
    })(),
  },
  {
    id: "M-23",
    code: "FRN-023",
    name: "Heat-Treatment Furnace 23",
    site: "Jamshedpur Melt 01",
    department: "Metallurgy",
    line: "Thermal D",
    industry: "steel",
    archetype: "furnace",
    status: "healthy",
    healthScore: 87,
    rulHours: 290,
    rulLowHours: 245,
    rulHighHours: 340,
    driftScore: 0.23,
    protocol: "SCADA OPC UA",
    endpoint: "opc.tcp://10.9.1.5:4841",
    connectorId: "conn-scada-frn",
    lastSeen: "4s ago",
    position: { x: 4.5, z: 3, rotation: 0 },
    downtimeCostPerHr: 210000,
    dependencies: ["M-24"],
    sparePartIds: ["SP-THRM-K23"],
    lessonIds: ["EXP-04"],
    signals: (() => {
      const z = makeHistory(915, 0.4, 5.2, 955, 0);
      return [
        { name: "zone_temp", label: "Zone-2 Temp", unit: "°C", value: z[z.length - 1].value, warnLimit: 955, critLimit: 990, minExpected: 840, maxExpected: 1000, trend: "stable", history: z },
      ];
    })(),
  },
  {
    id: "M-24",
    code: "TRB-024",
    name: "Recovery Steam Turbine 24",
    site: "Kutch Turbine Park",
    department: "Utilities",
    line: "Power E",
    industry: "energy",
    archetype: "turbine",
    status: "healthy",
    healthScore: 94,
    rulHours: 580,
    rulLowHours: 500,
    rulHighHours: 650,
    driftScore: 0.09,
    protocol: "IoT Gateway",
    endpoint: "https://iot-kutch.local/trb-24",
    connectorId: "conn-iot-trb",
    lastSeen: "2s ago",
    position: { x: 10, z: -4, rotation: 0 },
    downtimeCostPerHr: 160000,
    dependencies: [],
    sparePartIds: ["SP-BRG-6208"],
    lessonIds: ["EXP-01"],
    signals: (() => {
      const rpm = makeHistory(3002, 0.1, 4.0, 3060, 0);
      return [
        { name: "rotor_rpm", label: "Rotor Speed", unit: "RPM", value: rpm[rpm.length - 1].value, warnLimit: 3060, critLimit: 3120, minExpected: 2850, maxExpected: 3150, trend: "stable", history: rpm },
      ];
    })(),
  },
  {
    id: "M-21",
    code: "ASRS-021",
    name: "Automated Storage Rack 21",
    site: "Bengaluru Hub 07",
    department: "Fulfillment",
    line: "Bay W",
    industry: "warehousing",
    archetype: "rack",
    status: "healthy",
    healthScore: 96,
    rulHours: 690,
    rulLowHours: 610,
    rulHighHours: 780,
    driftScore: 0.07,
    protocol: "REST / SQL",
    endpoint: "https://wms.local/api/racks/21",
    connectorId: "conn-rest-asrs",
    lastSeen: "5s ago",
    position: { x: 10, z: 3, rotation: 0 },
    downtimeCostPerHr: 75000,
    dependencies: [],
    sparePartIds: ["SP-BELT-T15"],
    lessonIds: ["EXP-03"],
    signals: (() => {
      const cyc = makeHistory(148, 0.05, 3.0, 185, 0);
      return [
        { name: "shuttle_cycles", label: "Shuttle Cycles/hr", unit: "c/h", value: cyc[cyc.length - 1].value, warnLimit: 185, critLimit: 210, minExpected: 90, maxExpected: 215, trend: "stable", history: cyc },
      ];
    })(),
  },
  {
    id: "M-28",
    code: "LOM-028",
    name: "Air-Jet Weaving Loom 28",
    site: "Coimbatore Mill 03",
    department: "Weaving",
    line: "Shed 2",
    industry: "textile",
    archetype: "loom",
    status: "watch",
    healthScore: 79,
    rulHours: 164,
    rulLowHours: 132,
    rulHighHours: 204,
    driftScore: 0.49,
    protocol: "Modbus RTU",
    endpoint: "rtu:///dev/ttyUSB0@9600/id=28",
    connectorId: "conn-rtu-loom28",
    lastSeen: "2s ago",
    position: { x: -13.5, z: -0.5, rotation: Math.PI / 2 },
    downtimeCostPerHr: 62000,
    dependencies: ["M-21"],
    sparePartIds: ["SP-NOZ-L28"],
    lessonIds: ["EXP-02"],
    signals: (() => {
      const air = makeHistory(5.2, -0.02, 0.08, 4.5, 0);
      return [
        { name: "air_pressure", label: "Nozzle Air Pressure", unit: "bar", value: air[air.length - 1].value, warnLimit: 6.4, critLimit: 7.0, minExpected: 4.0, maxExpected: 7.2, trend: "falling", history: air },
      ];
    })(),
  },
];

export const SEED_EXPERIENCE: ExperienceRecord[] = [
  {
    id: "EXP-01",
    title: "Press-12 Main Drive Bearing Vibration Escalation SOP",
    type: "sop",
    assetIds: ["M-12", "M-07", "M-24"],
    faultCode: "VIB-BRG-04",
    language: "en-IN",
    status: "approved",
    author: "Karthik Subramanian",
    reviewer: "Meena Narayanan",
    updatedAt: "2026-12-21",
    summary: "Validated 4-step inspection and replacement procedure when RMS vibration crosses 7.0 mm/s for >5 minutes.",
    steps: [
      "Lock out hydraulic press main breaker (LOTO tag #ST-12) and bleed accumulator to 0 bar.",
      "Capture tri-axial bearing housing signature at 200mm radial distance to confirm inner-race wear.",
      "Check SAP stock for SKU SP-BRG-6208 (deep-groove spherical bearing) and high-temp grease pack.",
      "Replace bearing assembly, laser-align shaft within 0.05 mm, and execute 15-min no-load run-in.",
    ],
    safetyWarnings: ["Mandatory LOTO isolation before opening press guard doors.", "Verify hydraulic bleed gauge reads zero bar."],
    spareParts: ["SP-BRG-6208", "SP-SEAL-H12"],
    citations: ["OEM Manual v4.2 §6.4", "Plant Incident INC-2026-019"],
    translations: {
      "ta-IN": {
        title: "பிரஸ்-12 பிரதான டிரைவ் பேரிங் அதிர்வு சரிபார்ப்பு SOP",
        summary: "RMS அதிர்வு 5 நிமிடங்களுக்கு மேல் 7.0 mm/s-ஐ கடந்தால் பின்பற்ற வேண்டிய 4-படி சரிபார்ப்பு முறை.",
        steps: [
          "ஹைட்ராலிக் பிரஸ் பிரதான பிரேக்கரை LOTO லாக் செய்து அக்யுமுலேட்டர் அழுத்தத்தை 0 bar ஆக்கவும்.",
          "உள்-வளைய தேய்மானத்தை உறுதிப்படுத்த 200mm தூரத்தில் அதிர்வு சிக்னேச்சர் எடுக்கவும்.",
          "SKU SP-BRG-6208 பேரிங் SAP இருப்பு உள்ளதா என்று சரிபார்க்கவும்.",
          "பேரிங்கை மாற்றி, 0.05 mm துல்லியத்தில் அலைன்மென்ட் செய்து 15 நிமிடம் சோதனை ஓட்டம் நடத்தவும்.",
        ],
      },
      "hi-IN": {
        title: "प्रेस-12 मुख्य ड्राइव बेयरिंग कंपन निवारण SOP",
        summary: "यदि RMS कंपन 5 मिनट से अधिक समय तक 7.0 mm/s से ऊपर रहे तो 4-चरणीय निरीक्षण प्रक्रिया।",
        steps: [
          "हाइड्रोलिक प्रेस मुख्य ब्रेकर को LOTO लॉक करें और प्रेशर 0 bar करें।",
          "आंतरिक-रेस घिसाव की पुष्टि के लिए बेयरिंग हाउसिंग पर वाइब्रेशन रीडिंग लें।",
          "SP-BRG-6208 बेयरिंग के लिए SAP स्टॉक की जांच करें।",
          "बेयरिंग बदलें, शाफ्ट को 0.05 mm के भीतर अलाइन करें और 15 मिनट का नो-लोड परीक्षण करें।",
        ],
      },
    },
  },
  {
    id: "EXP-02",
    title: "Axis-4 Servo Over-Torque & Cable Fatigue Check",
    type: "lesson",
    assetIds: ["M-14", "M-28"],
    faultCode: "SRV-TQ-11",
    language: "ta-IN",
    status: "approved",
    author: "Aravindhan R.",
    reviewer: "Priya Menon",
    updatedAt: "2026-12-18",
    summary: "Technician lesson: intermittent torque spikes on Line A robot correlated with harness pinch inside wrist conduit.",
    steps: [
      "Pause cycle in teach-pendant safe mode.",
      "Inspect Axis-4 flex conduit for kinks or jacket abrasion.",
      "Re-seat encoder connector and log baseline torque over 10 weld cycles.",
    ],
    safetyWarnings: ["Enter weld cell only with interlocked safety key in pocket."],
    spareParts: ["SP-SRV-J4"],
    citations: ["Shift Lesson #L-882"],
  },
  {
    id: "EXP-03",
    title: "Conveyor Belt Tension & Tracking Drift Calibration",
    type: "manual",
    assetIds: ["M-15", "M-21"],
    faultCode: "CNV-TRK-02",
    language: "en-IN",
    status: "approved",
    author: "Deepak Kulkarni",
    reviewer: "Meena Narayanan",
    updatedAt: "2026-12-14",
    summary: "OEM alignment manual excerpt for modular transfer conveyor tensioning and drive current balance.",
    steps: [
      "Measure crown roller clearance on both sides.",
      "Adjust take-up bolts in half-turn increments.",
      "Confirm motor current drops below 7.5 A under rated load.",
    ],
    safetyWarnings: ["Never adjust tension screws while conveyor belt is moving."],
    spareParts: ["SP-BELT-T15"],
    citations: ["TransferSys Manual §3.1"],
  },
  {
    id: "EXP-04",
    title: "Jacketed Reactor Thermal Excursion Containment",
    type: "sop",
    assetIds: ["M-19", "M-23", "M-12"],
    faultCode: "THM-EX-09",
    language: "en-IN",
    status: "pending_review",
    author: "Dr. Rohan Deshmukh",
    updatedAt: "2026-12-26",
    summary: "AI-extracted draft SOP from updated Pune BioLab hazard manual. Awaiting supervisor sign-off.",
    steps: [
      "Trigger chilled glycol secondary loop valve via operator HMI.",
      "Hold dosing feed pump until jacket delta-T stabilizes below 4 °C/min.",
      "Escalate to Process Safety Lead and preserve batch telemetry snapshot.",
    ],
    safetyWarnings: ["Draft extracted via Document Intelligence — requires supervisor verification before floor use."],
    spareParts: ["SP-VALVE-R19", "SP-THRM-K23"],
    citations: ["Hazard Manual Rev 7 (extracted)"],
  },
];

export const SEED_PROCESS: ProcessTwinData = {
  source: "DEMO FALLBACK",
  shifts: [
    { id: "SH-A", name: "Shift A — Morning", window: "06:00 – 14:00", site: "Chennai Plant 01", supervisor: "Meena Narayanan", language: "ta-IN", headcount: 34, active: true, linkedWorkflowIds: ["WF-01", "WF-02"] },
    { id: "SH-B", name: "Shift B — Afternoon", window: "14:00 – 22:00", site: "Chennai Plant 01", supervisor: "Vikas Rao", language: "hi-IN", headcount: 31, active: false, linkedWorkflowIds: ["WF-01"] },
    { id: "SH-C", name: "Shift C — Night", window: "22:00 – 06:00", site: "Pune BioLab 02", supervisor: "Ananya Iyer", language: "mr-IN", headcount: 19, active: false, linkedWorkflowIds: ["WF-02"] },
  ],
  orders: [
    { id: "PO-8841", sku: "CHASSIS-EV-X2", product: "EV Door Stamp Panel Set", line: "Line A", assetIds: ["M-12", "M-14", "M-15"], quantity: 600, completed: 412, due: "Today 20:00", priority: "critical", status: "at_risk", valueInr: 4200000 },
    { id: "PO-8849", sku: "SHAFT-PT-09", product: "Precision Drive Shafts", line: "Line B", assetIds: ["M-07", "M-15"], quantity: 320, completed: 240, due: "Tomorrow 09:00", priority: "high", status: "running", valueInr: 1850000 },
    { id: "PO-8854", sku: "API-BATCH-441", product: "BioSynth Intermediate Lot 441", line: "Batch C", assetIds: ["M-19"], quantity: 120, completed: 88, due: "Today 18:00", priority: "critical", status: "at_risk", valueInr: 6800000 },
    { id: "PO-8862", sku: "SLAB-HT-23", product: "Tempered Steel Frame Billets", line: "Thermal D", assetIds: ["M-23", "M-24"], quantity: 450, completed: 410, due: "Tomorrow 16:00", priority: "standard", status: "running", valueInr: 2300000 },
  ],
  calendarNotes: [
    { date: "2026-12-27", label: "Press-12 Predictive Bearing Inspection", type: "maintenance" },
    { date: "2026-12-28", label: "ISO 45001 Safety Walk — Line A & Batch C", type: "audit" },
    { date: "2026-12-29", label: "EV-X3 Die Changeover Window (04:00)", type: "changeover" },
    { date: "2027-01-01", label: "Planned Annual Shutdown (Shift A/B)", type: "holiday" },
  ],
  responsibilities: [
    { assetLine: "Line A (Stamping / Body)", primaryRole: "Maintenance Technician", escalationRole: "Plant Engineer", slaMinutes: 15, approvalPolicy: "Supervisor + Engineer Sign-Off" },
    { assetLine: "Line B (Powertrain CNC)", primaryRole: "CNC Reliability Lead", escalationRole: "Shift Supervisor", slaMinutes: 20, approvalPolicy: "Single Supervisor Approval" },
    { assetLine: "Batch C (API Reactor)", primaryRole: "Process Safety Engineer", escalationRole: "Site Director", slaMinutes: 5, approvalPolicy: "Dual Safety Lock (No Self-Approval)" },
    { assetLine: "Thermal D / Power E", primaryRole: "Utilities Technician", escalationRole: "Chief Engineer", slaMinutes: 30, approvalPolicy: "Engineer Sign-Off" },
  ],
};

export function buildWorkflowFromPrompt(instruction: string, language = "ta-IN"): EnterpriseWorkflow {
  const isM19 = /19|reactor|temp/i.test(instruction);
  const assetId = isM19 ? "M-19" : "M-12";
  const signal = isM19 ? "jacket_temp" : "vibration_rms";
  const thresholdRef = isM19 ? "M-19.jacket_temp.warn (128 °C — existing limit)" : "M-12.vibration_rms.warn (7.0 mm/s — existing limit)";

  return {
    id: `WF-${Math.floor(100 + Math.random() * 899)}`,
    name: isM19 ? "Reactor-19 Thermal Guardrail Workflow" : "Machine-12 Sustained Vibration Workflow",
    description: "Compiled from multilingual voice instruction into typed multi-agent DAG. Awaiting independent human approval.",
    instruction,
    language,
    assetId,
    signal,
    durationSeconds: 300,
    thresholdRef,
    status: "pending_approval",
    createdBy: "org_admin (you)",
    requiresApproval: true,
    requiresEngineerLimitApproval: false,
    version: "v2.0-draft",
    updatedAt: new Date().toISOString(),
    versions: [
      { version: "v1.0", createdAt: "2026-12-10", createdBy: "Karthik S.", note: "Initial manual rule baseline", status: "archived" },
      { version: "v1.1", createdAt: "2026-12-19", createdBy: "Meena N.", note: "Added SAP draft notification node", status: "active" },
      { version: "v2.0-draft", createdAt: "2026-12-27", createdBy: "org_admin (you)", note: "Compiled via Voice + PlanningAgent", status: "pending_approval" },
    ],
    nodes: [
      { id: "n1", type: "voice", position: { x: 20, y: 120 }, data: { label: "Voice Trigger", agent: "VoiceAgent", role: "Ingress", detail: `${language} · Saaras STT intent parsed` } },
      { id: "n2", type: "monitor", position: { x: 270, y: 120 }, data: { label: "Sustained Condition", agent: "MonitoringAgent", role: "Detector", detail: `${assetId} · ${signal} > limit for 300s` } },
      { id: "n3", type: "knowledge", position: { x: 520, y: 30 }, data: { label: "Cite SOP Lesson", agent: "KnowledgeAgent", role: "Context", detail: "Match approved repair SOP & safety warnings" } },
      { id: "n4", type: "inventory", position: { x: 520, y: 205 }, data: { label: "Check Spare Stock", agent: "InventoryAgent", role: "Readiness", detail: "Verify SAP S/4HANA stock for linked SKUs" } },
      { id: "n5", type: "erp", position: { x: 780, y: 120 }, data: { label: "Notify + Draft Ticket", agent: "ERPAgent", role: "Action", detail: "Alert maintenance + draft SAP notification" } },
      { id: "n6", type: "governance", position: { x: 1030, y: 120 }, data: { label: "Approval Lock", agent: "GovernanceAgent", role: "Safety Gate", detail: "No self-approval · PLC writes blocked" } },
    ],
    edges: [
      { id: "e1-2", source: "n1", target: "n2", label: "rule spec" },
      { id: "e2-3", source: "n2", target: "n3", label: "sustained" },
      { id: "e2-4", source: "n2", target: "n4", label: "sustained" },
      { id: "e3-5", source: "n3", target: "n5", label: "citations" },
      { id: "e4-5", source: "n4", target: "n5", label: "stock ok?" },
      { id: "e5-6", source: "n5", target: "n6", label: "audit gate" },
    ],
    lastSimulation: [
      {
        scenario: "brief_spike",
        verdict: "SUPPRESSED",
        expectedAlert: false,
        actualAlert: false,
        passed: true,
        summary: "45s vibration spike to 8.2 mm/s cleared before 300s hold timer. Zero false ticket created.",
        timeline: ["00:00 baseline 4.8 mm/s", "00:15 spike 8.2 mm/s", "01:00 returned 5.1 mm/s → timer reset"],
      },
      {
        scenario: "sustained_breach",
        verdict: "TRIGGERED",
        expectedAlert: true,
        actualAlert: true,
        passed: true,
        summary: "320s sustained breach above 7.0 mm/s fired SOP lookup, SAP stock check, and draft notification.",
        timeline: ["00:00 breach 7.4 mm/s", "05:00 hold timer elapsed", "05:01 ERPAgent drafted SAP-NOTIF-88941"],
      },
      {
        scenario: "sensor_gap",
        verdict: "SAFE_HOLD",
        expectedAlert: false,
        actualAlert: false,
        passed: true,
        summary: "180s telemetry dropout flagged as quality=stale; timer paused without fabricating missing values.",
        timeline: ["00:00 last good 6.4 mm/s", "00:30 gap detected → stale", "03:30 stream resumed cleanly"],
      },
    ],
  };
}

export const SEED_WORKFLOWS: EnterpriseWorkflow[] = [
  {
    ...buildWorkflowFromPrompt(DEFAULT_TANGLISH_PROMPT, "ta-IN"),
    id: "WF-01",
    name: "Machine-12 Sustained Vibration Workflow",
  },
  {
    ...buildWorkflowFromPrompt("Reactor 19 temperature limit cross panna process safety alert + draft ticket create", "en-IN"),
    id: "WF-02",
    name: "Reactor-19 Thermal Guardrail Workflow",
    status: "active",
    approvedBy: "Meena Narayanan (Supervisor)",
    version: "v1.4",
  },
];

export const SEED_TRACES: AgentTrace[] = [
  {
    id: "tr-101",
    agent: "VoiceAgent",
    action: "transcribe_and_parse",
    inputSummary: "ta-IN Tanglish command (Machine 12 vibration, 5 min)",
    outputSummary: "Intent=create_workflow, asset=M-12, signal=vibration_rms, duration=300s",
    citations: ["Saaras STT · ta-IN"],
    governanceChecks: [{ rule: "confidence >= 0.85", passed: true }],
    latencyMs: 142,
    timestamp: "11:28:04",
  },
  {
    id: "tr-102",
    agent: "PlanningAgent",
    action: "compile_dag",
    inputSummary: "Structured rule spec for M-12 vibration_rms",
    outputSummary: "6-node typed React Flow DAG referencing existing warn limit (7.0 mm/s)",
    citations: ["MachineTwin M-12"],
    governanceChecks: [
      { rule: "ai_cannot_invent_limits", passed: true },
      { rule: "plc_write_forbidden", passed: true },
    ],
    latencyMs: 286,
    timestamp: "11:28:05",
  },
  {
    id: "tr-103",
    agent: "SimulationAgent",
    action: "replay_sandbox",
    inputSummary: "Scenarios: brief_spike, sustained_breach, sensor_gap",
    outputSummary: "3/3 simulation verdicts passed inside isolated sandbox",
    citations: ["Replay Harness v2"],
    governanceChecks: [{ rule: "isolated_execution", passed: true }],
    latencyMs: 94,
    timestamp: "11:28:06",
  },
  {
    id: "tr-104",
    agent: "GovernanceAgent",
    action: "enforce_approval_lock",
    inputSummary: "Draft workflow WF-01 activation request",
    outputSummary: "Locked in pending_approval; independent supervisor required",
    citations: ["Policy POL-NO-SELF-APPROVE"],
    governanceChecks: [{ rule: "ai_cannot_self_approve", passed: true }],
    latencyMs: 18,
    timestamp: "11:28:06",
  },
];

export const SEED_INCIDENTS: IncidentRecord[] = [
  {
    id: "INC-2041",
    title: "Press-12 sustained bearing vibration drift",
    assetId: "M-12",
    assetName: "Hydraulic Stamping Press 12",
    severity: "high",
    status: "open",
    detectedAt: "10:42 IST",
    assignedTo: "Karthik Subramanian",
    sapNotificationId: "SAP-NOTIF-88941",
    sapSyncStatus: "synced",
    triggerReason: "CUSUM drift 0.78 + RMS > 7.0 mm/s for 6m 20s",
    blastRadiusSummary: "Impacts 2 downstream Line A stations · 1 critical EV panel order at risk",
    ordersImpacted: 1,
    costPerHrInr: 185000,
    citedLessonId: "EXP-01",
  },
  {
    id: "INC-2042",
    title: "Reactor-19 jacket temperature excursion warning",
    assetId: "M-19",
    assetName: "Jacketed Synthesis Reactor 19",
    severity: "critical",
    status: "acknowledged",
    detectedAt: "11:05 IST",
    assignedTo: "Dr. Rohan Deshmukh",
    sapNotificationId: "SAP-NOTIF-88944",
    sapSyncStatus: "draft_queued",
    triggerReason: "EWMA thermal slope +2.4 °C/12h approaching 128 °C warning band",
    blastRadiusSummary: "Batch C Lot 441 at risk · INR 6.8M lot value exposure",
    ordersImpacted: 1,
    costPerHrInr: 290000,
    citedLessonId: "EXP-04",
    acknowledgedBy: "Meena Narayanan",
  },
  {
    id: "INC-2038",
    title: "CNC-07 brief spindle harmonic chatter",
    assetId: "M-07",
    assetName: "5-Axis CNC Machining Center 07",
    severity: "medium",
    status: "resolved",
    detectedAt: "08:15 IST",
    assignedTo: "Vikas Rao",
    sapNotificationId: "SAP-NOTIF-88912",
    sapSyncStatus: "synced",
    triggerReason: "Z-score 3.1 transient during heavy roughing pass",
    blastRadiusSummary: "Contained to Line B; zero order slip",
    ordersImpacted: 0,
    costPerHrInr: 140000,
    citedLessonId: "EXP-01",
    acknowledgedBy: "Vikas Rao",
    resolvedNote: "Replaced worn collet chuck and verified baseline at 2.9 mm/s.",
  },
];

export const SEED_HANDOVERS: HandoverRecord[] = [
  {
    id: "HND-301",
    shiftFrom: "Shift A — Morning",
    shiftTo: "Shift B — Afternoon",
    createdAt: "Today 13:52 IST",
    author: "Meena Narayanan",
    language: "ta-IN",
    summary:
      "Line A Press-12 shows sustained bearing vibration drift (RUL ~42h). Draft SAP notification SAP-NOTIF-88941 synced; spare bearing SP-BRG-6208 confirmed in Chennai Store (14 units). Reactor-19 thermal trend escalated to Process Safety.",
    openRisks: [
      "M-12 Press-12: Monitor vibration every 30 min; schedule bearing swap during planned window.",
      "M-19 Reactor-19: Verify chilled glycol loop delta-T before starting next dosing cycle.",
    ],
    actionsNextShift: [
      "Stage 2x SP-BRG-6208 and seal kit SP-SEAL-H12 at Line A bay.",
      "Obtain supervisor approval on WF-01 before Shift B close.",
    ],
    citations: ["INC-2041", "INC-2042", "EXP-01", "SAP-NOTIF-88941"],
    provider: "sarvam_mock",
  },
];

export const SEED_INVENTORY: SparePartRecord[] = [
  { id: "SP-BRG-6208", sku: "BRG-6208-2RS", name: "Spherical Drive Bearing 6208", category: "Bearings", warehouse: "Chennai Store A1", inStock: 14, minStock: 6, reorderQty: 12, unitCostInr: 6850, leadTimeDays: 3, sapMaterialId: "MAT-100208", sapSyncStatus: "synced", lastChecked: "4m ago", linkedAssetIds: ["M-12", "M-07", "M-24"], status: "optimal" },
  { id: "SP-SEAL-H12", sku: "SEAL-HYD-120", name: "Hydraulic High-Pressure Seal Kit", category: "Seals", warehouse: "Chennai Store A1", inStock: 3, minStock: 5, reorderQty: 10, unitCostInr: 14200, leadTimeDays: 5, sapMaterialId: "MAT-100412", sapSyncStatus: "synced", lastChecked: "4m ago", linkedAssetIds: ["M-12", "M-19"], status: "low" },
  { id: "SP-SRV-J4", sku: "HARN-ROB-J4", name: "6-Axis Wrist Servo Harness J4", category: "Electrical", warehouse: "Chennai Store B2", inStock: 2, minStock: 2, reorderQty: 4, unitCostInr: 48500, leadTimeDays: 12, sapMaterialId: "MAT-100774", sapSyncStatus: "synced", lastChecked: "18m ago", linkedAssetIds: ["M-14"], status: "low" },
  { id: "SP-VALVE-R19", sku: "VLV-GLY-DN50", name: "Cryo/Glycol Control Valve DN50", category: "Valves", warehouse: "Pune BioStore", inStock: 0, minStock: 2, reorderQty: 3, unitCostInr: 92000, leadTimeDays: 9, sapMaterialId: "MAT-200919", sapSyncStatus: "pending", lastChecked: "2m ago", linkedAssetIds: ["M-19"], status: "critical" },
  { id: "SP-BELT-T15", sku: "BLT-MOD-15M", name: "Modular Transfer Belt Segment", category: "Conveyor", warehouse: "Chennai Store A1", inStock: 9, minStock: 4, reorderQty: 6, unitCostInr: 11400, leadTimeDays: 4, sapMaterialId: "MAT-100515", sapSyncStatus: "synced", lastChecked: "1h ago", linkedAssetIds: ["M-15", "M-21"], status: "optimal" },
  { id: "SP-COL-07", sku: "COL-ER40-07", name: "Precision ER40 Collet Assembly", category: "Tooling", warehouse: "Chennai Store B2", inStock: 8, minStock: 4, reorderQty: 8, unitCostInr: 5400, leadTimeDays: 2, sapMaterialId: "MAT-100307", sapSyncStatus: "synced", lastChecked: "32m ago", linkedAssetIds: ["M-07"], status: "optimal" },
  { id: "SP-THRM-K23", sku: "THRM-TYPEK-9", name: "High-Temp Thermocouple Type-K", category: "Sensors", warehouse: "Jamshedpur Store", inStock: 5, minStock: 6, reorderQty: 10, unitCostInr: 7900, leadTimeDays: 6, sapMaterialId: "MAT-300223", sapSyncStatus: "draft_po", lastChecked: "11m ago", linkedAssetIds: ["M-23"], status: "ordered" },
  { id: "SP-NOZ-L28", sku: "NOZ-AIR-L28", name: "Air-Jet Main Relay Nozzle Pack", category: "Pneumatics", warehouse: "Coimbatore Store", inStock: 22, minStock: 10, reorderQty: 15, unitCostInr: 3100, leadTimeDays: 3, sapMaterialId: "MAT-400028", sapSyncStatus: "synced", lastChecked: "24m ago", linkedAssetIds: ["M-28"], status: "optimal" },
];

// --- Helper fetch with safe fallback ---

async function apiFetch<T>(path: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false }> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

function deriveStatus(health: number): MachineStatus {
  if (health < 55) return "critical";
  if (health < 72) return "warning";
  if (health < 84) return "watch";
  return "healthy";
}

function normalizeArchetype(value: unknown): EquipmentArchetype {
  const s = String(value ?? "press").toLowerCase();
  const allowed: EquipmentArchetype[] = ["press", "cnc", "robot", "conveyor", "reactor", "furnace", "turbine", "rack", "loom"];
  return allowed.includes(s as EquipmentArchetype) ? (s as EquipmentArchetype) : "press";
}

function normalizeMachine(raw: Record<string, unknown>, fallback?: MachineAsset, idx = 0): MachineAsset {
  const id = String(raw.id ?? raw.asset_id ?? fallback?.id ?? `M-LIVE-${idx + 1}`);
  const props = (raw.properties ?? raw.properties_json ?? {}) as Record<string, unknown>;
  const forecasts = Array.isArray(raw.forecasts) ? (raw.forecasts as Array<Record<string, unknown>>) : [];
  const worstFc = forecasts.length > 0
    ? [...forecasts].sort((a, b) => Number(a.rul_hours ?? 9999) - Number(b.rul_hours ?? 9999))[0]
    : undefined;

  const healthRaw = Number(
    raw.health_score ?? raw.healthScore ?? worstFc?.health_score ?? fallback?.healthScore ?? 88
  );
  const health = Number.isFinite(healthRaw) ? Math.round(healthRaw) : (fallback?.healthScore ?? 88);
  const rulRaw = Number(raw.rul_hours ?? raw.rulHours ?? worstFc?.rul_hours ?? fallback?.rulHours ?? 260);
  const rulLowRaw = Number(raw.rul_low_hours ?? raw.rulLowHours ?? worstFc?.rul_low_hours ?? fallback?.rulLowHours ?? Math.max(8, Math.round(rulRaw * 0.8)));
  const rulHighRaw = Number(raw.rul_high_hours ?? raw.rulHighHours ?? worstFc?.rul_high_hours ?? fallback?.rulHighHours ?? Math.round(rulRaw * 1.2));
  const driftRaw = Number(raw.drift_score ?? raw.driftScore ?? worstFc?.drift_score ?? fallback?.driftScore ?? 0.18);
  const severity = String(raw.status ?? worstFc?.severity ?? "").toLowerCase();
  const derivedStatus: MachineStatus =
    severity === "critical" || severity === "warning" || severity === "watch" || severity === "healthy" || severity === "offline"
      ? (severity as MachineStatus)
      : deriveStatus(health);

  const posX = Number(raw.pos_x ?? (raw.position as Record<string, unknown> | undefined)?.x ?? fallback?.position.x ?? ((idx % 4) * 5.2 - 7.8));
  const posZ = Number(raw.pos_z ?? (raw.position as Record<string, unknown> | undefined)?.z ?? fallback?.position.z ?? (Math.floor(idx / 4) * 5.2 - 3.8));
  const geometrySpec = (raw.geometry_spec ?? raw.geometrySpec ?? fallback?.geometrySpec ?? null) as GeometrySpec | null;
  const rawSignals = Array.isArray(raw.signals) ? raw.signals : null;

  const fallbackSignals: TelemetrySignal[] = fallback?.signals ?? (() => {
    const baseName = String(worstFc?.signal_name ?? "vibration_mm_s");
    const hist = makeHistory(4.2, 0.08, 0.2, 6.8, derivedStatus === "warning" || derivedStatus === "critical" ? 4 : 0);
    return [
      {
        name: baseName,
        label: baseName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        unit: baseName.includes("temp") ? "°C" : baseName.includes("press") ? "bar" : "mm/s",
        value: hist[hist.length - 1].value,
        warnLimit: baseName.includes("temp") ? 75 : baseName.includes("press") ? 8.5 : 6.8,
        critLimit: baseName.includes("temp") ? 90 : baseName.includes("press") ? 10 : 9.0,
        minExpected: 0,
        maxExpected: baseName.includes("temp") ? 100 : 12,
        trend: derivedStatus === "critical" || derivedStatus === "warning" ? "rising" : "stable",
        history: hist,
      },
    ];
  })();

  return {
    id,
    code: String(raw.code ?? raw.asset_code ?? fallback?.code ?? id.toUpperCase()),
    name: String(raw.name ?? raw.label ?? fallback?.name ?? id),
    site: String(raw.site ?? props.site ?? fallback?.site ?? "Chennai Plant 01"),
    department: String(raw.department ?? props.department ?? fallback?.department ?? "Production"),
    line: String(raw.line ?? props.line ?? fallback?.line ?? "Line A"),
    industry: (props.industry as IndustryId) ?? (raw.industry as IndustryId) ?? fallback?.industry ?? "automotive",
    archetype: normalizeArchetype(raw.archetype ?? props.archetype ?? fallback?.archetype),
    status: derivedStatus,
    healthScore: health,
    rulHours: Number.isFinite(rulRaw) ? Math.round(rulRaw) : 260,
    rulLowHours: Number.isFinite(rulLowRaw) ? Math.round(rulLowRaw) : 200,
    rulHighHours: Number.isFinite(rulHighRaw) ? Math.round(rulHighRaw) : 320,
    driftScore: Number.isFinite(driftRaw) ? Number(driftRaw.toFixed(2)) : 0.18,
    protocol: String(raw.protocol ?? props.protocol ?? fallback?.protocol ?? "Modbus TCP"),
    endpoint: String(raw.endpoint ?? props.endpoint ?? fallback?.endpoint ?? "127.0.0.1:5020"),
    connectorId: String(raw.connector_id ?? fallback?.connectorId ?? `conn-${id.toLowerCase()}`),
    lastSeen: String(raw.last_seen ?? raw.lastSeen ?? fallback?.lastSeen ?? "Live"),
    position: {
      x: Number.isFinite(posX) ? posX : 0,
      z: Number.isFinite(posZ) ? posZ : 0,
      rotation: fallback?.position.rotation,
    },
    downtimeCostPerHr: Number(raw.downtime_cost_per_hr ?? props.downtime_cost_per_hr ?? fallback?.downtimeCostPerHr ?? 150000),
    signals: rawSignals ? fallbackSignals : fallbackSignals,
    dependencies: Array.isArray(raw.dependencies)
      ? (raw.dependencies as string[])
      : fallback?.dependencies ?? [],
    sparePartIds: Array.isArray(raw.spare_parts)
      ? (raw.spare_parts as string[])
      : fallback?.sparePartIds ?? ["SP-BRG-6208"],
    lessonIds: Array.isArray(raw.lesson_ids)
      ? (raw.lesson_ids as string[])
      : fallback?.lessonIds ?? ["EXP-01"],
    activeFault: fallback?.activeFault ?? null,
    geometrySpec,
  };
}

export async function fetchMachines(): Promise<{ machines: MachineAsset[]; source: DataSourceMode }> {
  const res = await apiFetch<Record<string, unknown> | Array<Record<string, unknown>>>("/v1/enterprise/twins/machines");
  if (res.ok) {
    const rawList = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data.machines)
        ? (res.data.machines as Array<Record<string, unknown>>)
        : Array.isArray(res.data.items)
          ? (res.data.items as Array<Record<string, unknown>>)
          : [];
    if (rawList.length > 0) {
      const seedById = new Map(SEED_MACHINES.map((s) => [s.id.toLowerCase(), s]));
      // Keep ALL backend machines (including backend-only IDs and newly materialized synthesized twins!)
      const mapped = rawList.map((r, idx) => {
        const key = String(r.id ?? r.asset_id ?? "").toLowerCase();
        return normalizeMachine(r, seedById.get(key), idx);
      });
      return { machines: mapped, source: "LIVE" };
    }
  }
  return { machines: SEED_MACHINES, source: "DEMO FALLBACK" };
}

export function buildKnowledgeGraphFromSeed(machines: MachineAsset[] = SEED_MACHINES): KnowledgeGraphData {
  const nodes: KGNode[] = [];
  const edges: KGEdge[] = [];

  // Process layer (top row)
  SEED_PROCESS.orders.slice(0, 3).forEach((po, idx) => {
    nodes.push({
      id: po.id,
      kind: "process",
      label: po.id,
      subtitle: `${po.product} (${po.line})`,
      status: po.status === "at_risk" ? "warning" : "healthy",
      x: 120 + idx * 320,
      y: 30,
      meta: { value: `₹${(po.valueInr / 100000).toFixed(1)}L`, due: po.due },
    });
  });

  // Machine layer (middle row)
  machines.slice(0, 6).forEach((m, idx) => {
    nodes.push({
      id: m.id,
      kind: "machine",
      label: `${m.id} · ${m.code}`,
      subtitle: `${m.name.split(" ").slice(0, 3).join(" ")} · ${m.healthScore}%`,
      status: m.status,
      x: 40 + idx * 205,
      y: 195,
      meta: { rul: `${m.rulHours}h`, protocol: m.protocol },
    });
    m.dependencies.forEach((dep) => {
      if (machines.slice(0, 6).some((x) => x.id === dep)) {
        edges.push({ id: `dep-${m.id}-${dep}`, source: m.id, target: dep, relation: "feeds" });
      }
    });
  });

  SEED_PROCESS.orders.slice(0, 3).forEach((po) => {
    po.assetIds.forEach((aid) => {
      if (nodes.some((n) => n.id === aid)) {
        edges.push({ id: `ord-${po.id}-${aid}`, source: po.id, target: aid, relation: "executes_on" });
      }
    });
  });

  // Experience layer (bottom row)
  SEED_EXPERIENCE.forEach((exp, idx) => {
    nodes.push({
      id: exp.id,
      kind: "experience",
      label: exp.id,
      subtitle: exp.title.slice(0, 32),
      status: exp.status === "approved" ? "verified" : "pending",
      x: 90 + idx * 290,
      y: 370,
      meta: { code: exp.faultCode, lang: exp.language },
    });
    exp.assetIds.forEach((aid) => {
      if (nodes.some((n) => n.id === aid)) {
        edges.push({ id: `exp-${exp.id}-${aid}`, source: aid, target: exp.id, relation: "repaired_by" });
      }
    });
  });

  return { nodes, edges, source: "DEMO FALLBACK" };
}

export async function fetchKnowledgeGraph(machines: MachineAsset[] = SEED_MACHINES): Promise<KnowledgeGraphData> {
  const res = await apiFetch<{ nodes?: Array<Record<string, unknown>>; edges?: Array<Record<string, unknown>> }>("/v1/enterprise/graph");
  if (res.ok && Array.isArray(res.data.nodes) && res.data.nodes.length >= 3) {
    const nodes: KGNode[] = res.data.nodes.map((n, i) => {
      const rawKind = String(n.kind ?? n.node_type ?? "asset").toLowerCase();
      const kind: KGNode["kind"] =
        rawKind.includes("exp") || rawKind.includes("sop") || rawKind.includes("lesson") || rawKind.includes("doc")
          ? "experience"
          : rawKind.includes("proc") || rawKind.includes("order") || rawKind.includes("shift") || rawKind.includes("line") || rawKind.includes("dept")
            ? "process"
            : "machine";
      return {
        id: String(n.id ?? `n-${i}`),
        kind,
        label: String(n.label ?? n.name ?? n.id),
        subtitle: String(n.subtitle ?? n.description ?? rawKind),
        status: (n.status as KGNode["status"]) ?? "healthy",
        x: Number(n.x ?? n.pos_x ?? (i % 4) * 240 + 60),
        y: Number(n.y ?? n.pos_y ?? Math.floor(i / 4) * 165 + 40),
      };
    });
    const edges: KGEdge[] = (res.data.edges ?? []).map((e, i) => ({
      id: String(e.id ?? `e-${i}`),
      source: String(e.source ?? e.source_id),
      target: String(e.target ?? e.target_id),
      relation: String(e.relation ?? e.edge_type ?? "links"),
    }));
    return { nodes, edges, source: "LIVE" };
  }
  return buildKnowledgeGraphFromSeed(machines);
}

export function computeLocalBlastRadius(assetId: string, machines: MachineAsset[] = SEED_MACHINES): BlastRadiusReport {
  const root = machines.find((m) => m.id === assetId) ?? machines[0];
  const visited = new Set<string>([root.id]);
  const queue = [root.id];
  const downstream: BlastRadiusReport["downstreamAssets"] = [];
  while (queue.length) {
    const cur = queue.shift()!;
    const m = machines.find((x) => x.id === cur);
    if (!m) continue;
    for (const dep of m.dependencies) {
      if (!visited.has(dep)) {
        visited.add(dep);
        const dm = machines.find((x) => x.id === dep);
        if (dm) {
          downstream.push({
            id: dm.id,
            name: dm.name,
            line: dm.line,
            impactType: cur === root.id ? "Direct feed starvation" : "Cascading line halt",
          });
          queue.push(dep);
        }
      }
    }
  }

  const ordersAtRisk = SEED_PROCESS.orders
    .filter((o) => o.assetIds.some((id) => visited.has(id)))
    .map((o) => ({ id: o.id, product: o.product, qty: o.quantity, due: o.due, valueInr: o.valueInr }));

  const spareParts = root.sparePartIds.map((spId) => {
    const p = SEED_INVENTORY.find((x) => x.id === spId);
    const inStock = p?.inStock ?? 0;
    const req = 2;
    return {
      id: spId,
      sku: p?.sku ?? spId,
      name: p?.name ?? spId,
      required: req,
      inStock,
      readiness: (inStock >= req ? "ready" : inStock > 0 ? "low" : "missing") as "ready" | "low" | "missing",
    };
  });

  const lessons = SEED_EXPERIENCE.filter((e) => e.assetIds.includes(root.id)).map((e) => ({
    id: e.id,
    title: e.title,
    language: e.language,
    verified: e.status === "approved",
    confidence: e.status === "approved" ? 0.94 : 0.72,
  }));

  const estHours = root.status === "critical" ? 8 : root.status === "warning" ? 5 : 3;
  const totalExposure = estHours * root.downtimeCostPerHr + ordersAtRisk.reduce((a, b) => a + Math.round(b.valueInr * 0.08), 0);

  return {
    assetId: root.id,
    assetName: root.name,
    severity: root.healthScore < 55 ? "critical" : root.healthScore < 72 ? "high" : downstream.length >= 2 ? "medium" : "low",
    downstreamAssets: downstream,
    ordersAtRisk,
    downtimeCostPerHrInr: root.downtimeCostPerHr,
    estimatedStoppageHours: estHours,
    totalExposureInr: totalExposure,
    qualifiedTechnicians: [
      { id: "TECH-11", name: "Karthik Subramanian", shift: "Shift A", language: "ta-IN", available: true },
      { id: "TECH-24", name: "Vikas Rao", shift: "Shift B", language: "hi-IN", available: true },
      { id: "TECH-09", name: "Dr. Rohan Deshmukh", shift: "Shift C", language: "mr-IN", available: root.industry === "pharmaceutical" },
    ],
    spareParts,
    lessons,
    source: "DEMO FALLBACK",
  };
}

export async function fetchBlastRadius(assetId: string, machines: MachineAsset[] = SEED_MACHINES): Promise<BlastRadiusReport> {
  const res = await apiFetch<Record<string, unknown>>(`/v1/enterprise/graph/impact/${encodeURIComponent(assetId)}`);
  if (res.ok && res.data && (res.data.asset_id || res.data.assetId)) {
    const fb = computeLocalBlastRadius(assetId, machines);
    return {
      ...fb,
      severity: (res.data.severity as BlastRadiusReport["severity"]) ?? fb.severity,
      downtimeCostPerHrInr: Number(res.data.downtime_cost_per_hr ?? fb.downtimeCostPerHrInr),
      totalExposureInr: Number(res.data.total_exposure_inr ?? fb.totalExposureInr),
      source: "LIVE",
    };
  }
  return computeLocalBlastRadius(assetId, machines);
}

export async function sendSimulatorControl(payload: {
  action: "inject" | "clear" | "industry" | "start" | "stop";
  assetId?: string;
  fault?: FaultType;
  industry?: IndustryId;
}): Promise<{ ok: boolean; source: DataSourceMode; message: string }> {
  const res = await apiFetch<{ message?: string; status?: string }>("/v1/enterprise/simulator/control", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    return { ok: true, source: "LIVE", message: res.data.message ?? `Simulator ${payload.action} executed` };
  }
  return {
    ok: true,
    source: "DEMO FALLBACK",
    message:
      payload.action === "inject"
        ? `Injected ${payload.fault} on ${payload.assetId ?? "M-12"} (local twin state)`
        : payload.action === "industry"
          ? `Switched simulator preview to ${payload.industry}`
          : `Simulator ${payload.action} applied locally`,
  };
}

export async function fetchExperience(): Promise<{ records: ExperienceRecord[]; source: DataSourceMode }> {
  const res = await apiFetch<{ items?: ExperienceRecord[] } | ExperienceRecord[]>("/v1/enterprise/twins/experience");
  if (res.ok) {
    const items = Array.isArray(res.data) ? res.data : res.data.items;
    if (Array.isArray(items) && items.length > 0 && items[0].title) {
      return { records: items, source: "LIVE" };
    }
  }
  return { records: SEED_EXPERIENCE, source: "DEMO FALLBACK" };
}

export async function extractDocumentPreview(fileName: string, text: string): Promise<DocumentExtractionPreview> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/documents/extract", {
    method: "POST",
    body: JSON.stringify({ file_name: fileName, content: text }),
  });
  if (res.ok && Array.isArray(res.data.repair_steps)) {
    return {
      fileName,
      provider: (res.data.provider as DocumentExtractionPreview["provider"]) ?? "sarvam_mock",
      faultCodes: (res.data.fault_codes as string[]) ?? ["ERR-104"],
      repairSteps: res.data.repair_steps as string[],
      safetyWarnings: (res.data.safety_warnings as string[]) ?? [],
      spareParts: (res.data.spare_parts as string[]) ?? [],
      confidence: Number(res.data.confidence ?? 0.88),
      summary: String(res.data.summary ?? "Document extracted successfully."),
    };
  }
  const hasBear = /bearing|vib/i.test(text);
  return {
    fileName,
    provider: "demo_fallback",
    faultCodes: hasBear ? ["VIB-BRG-04", "ALM-207"] : ["THM-EX-09", "FLT-112"],
    repairSteps: [
      "Perform full LOTO electrical & pneumatic isolation before inspection.",
      hasBear ? "Measure tri-axial RMS signature on drive-end bearing housing." : "Inspect cooling jacket inlet valve and delta-T sensor loop.",
      "Verify spare kit availability in SAP S/4HANA before teardown.",
      "Document post-repair baseline run-in telemetry for 15 minutes.",
    ],
    safetyWarnings: ["AI-extracted draft — supervisor approval mandatory prior to shop-floor release."],
    spareParts: hasBear ? ["SP-BRG-6208", "SP-SEAL-H12"] : ["SP-VALVE-R19", "SP-THRM-K23"],
    confidence: 0.91,
    summary: `Extracted 2 fault codes, 4 repair steps, and 2 linked spare SKUs from ${fileName}.`,
  };
}

export async function translateExperience(
  record: ExperienceRecord,
  targetLanguage: string
): Promise<{ title: string; summary: string; steps: string[]; provider: string }> {
  const res = await apiFetch<Record<string, unknown>>(`/v1/enterprise/twins/experience/${encodeURIComponent(record.id)}/translate`, {
    method: "POST",
    body: JSON.stringify({ target_language: targetLanguage, text: record.summary }),
  });
  if (res.ok && res.data.translated_text) {
    return {
      title: String(res.data.translated_title ?? record.title),
      summary: String(res.data.translated_text),
      steps: Array.isArray(res.data.translated_steps) ? (res.data.translated_steps as string[]) : record.steps,
      provider: String(res.data.provider ?? "sarvam_mock"),
    };
  }
  const cached = record.translations?.[targetLanguage];
  if (cached) {
    return { ...cached, provider: "sarvam_mock" };
  }
  const langLabel = SUPPORTED_LANGUAGES.find((l) => l.code === targetLanguage)?.label ?? targetLanguage;
  return {
    title: `[${langLabel}] ${record.title}`,
    summary: `[Sarvam Translate · ${langLabel}] ${record.summary}`,
    steps: record.steps.map((s) => `[${targetLanguage}] ${s}`),
    provider: "sarvam_mock",
  };
}

export async function fetchProcessTwin(): Promise<ProcessTwinData> {
  const res = await apiFetch<Partial<ProcessTwinData>>("/v1/enterprise/twins/process");
  if (res.ok && Array.isArray(res.data.shifts) && res.data.shifts.length > 0) {
    return {
      shifts: res.data.shifts,
      orders: res.data.orders ?? SEED_PROCESS.orders,
      calendarNotes: res.data.calendarNotes ?? SEED_PROCESS.calendarNotes,
      responsibilities: res.data.responsibilities ?? SEED_PROCESS.responsibilities,
      source: "LIVE",
    };
  }
  return SEED_PROCESS;
}

export async function fetchWorkflows(): Promise<{ workflows: EnterpriseWorkflow[]; source: DataSourceMode }> {
  const res = await apiFetch<{ items?: EnterpriseWorkflow[] } | EnterpriseWorkflow[]>("/v1/enterprise/workflows");
  if (res.ok) {
    const items = Array.isArray(res.data) ? res.data : res.data.items;
    if (Array.isArray(items) && items.length > 0 && items[0].nodes) {
      return { workflows: items, source: "LIVE" };
    }
  }
  return { workflows: SEED_WORKFLOWS, source: "DEMO FALLBACK" };
}

export async function runVoiceCommand(prompt: string, language: string): Promise<VoiceCommandResult> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/voice/command", {
    method: "POST",
    body: JSON.stringify({ transcript: prompt, text: prompt, language }),
  });
  const localDraft = buildWorkflowFromPrompt(prompt, language);
  if (res.ok && (res.data.workflow || res.data.nodes)) {
    const wfRaw = (res.data.workflow ?? res.data) as Record<string, unknown>;
    const nodes = (Array.isArray(wfRaw.nodes) ? wfRaw.nodes : localDraft.nodes) as WorkflowNode[];
    const edges = (Array.isArray(wfRaw.edges) ? wfRaw.edges : localDraft.edges) as WorkflowEdge[];
    return {
      transcript: String(res.data.transcript ?? prompt),
      language,
      provider: (res.data.provider as VoiceCommandResult["provider"]) ?? "sarvam_mock",
      intent: String(res.data.intent ?? "create_workflow"),
      summary: String(res.data.summary ?? localDraft.description),
      audioBase64: (res.data.audio_base64 as string | null) ?? null,
      audioMime: String(res.data.audio_mime ?? "audio/wav"),
      workflowDraft: {
        ...localDraft,
        nodes,
        edges,
        status: "pending_approval",
      },
      traces: Array.isArray(res.data.traces) ? (res.data.traces as AgentTrace[]) : SEED_TRACES,
      source: "LIVE",
    };
  }
  return {
    transcript: prompt,
    language,
    provider: "demo_fallback",
    intent: "create_monitoring_workflow",
    summary: `Parsed ${language} instruction into a ${localDraft.nodes.length}-node multi-agent DAG targeting ${localDraft.assetId} (${localDraft.signal} > limit for ${localDraft.durationSeconds}s). Locked pending human approval.`,
    audioBase64: null,
    workflowDraft: localDraft,
    traces: SEED_TRACES,
    source: "DEMO FALLBACK",
  };
}

export async function runWorkflowSimulation(wf: EnterpriseWorkflow): Promise<SimulationVerdict[]> {
  const res = await apiFetch<{ results?: SimulationVerdict[]; verdicts?: SimulationVerdict[] }>(
    `/v1/enterprise/workflows/${encodeURIComponent(wf.id)}/simulate`,
    { method: "POST", body: JSON.stringify({ workflow: wf }) }
  );
  if (res.ok && (Array.isArray(res.data.results) || Array.isArray(res.data.verdicts))) {
    return (res.data.results ?? res.data.verdicts) as SimulationVerdict[];
  }
  return buildWorkflowFromPrompt(wf.instruction, wf.language).lastSimulation ?? [];
}

export async function fetchIncidents(): Promise<{ incidents: IncidentRecord[]; source: DataSourceMode }> {
  const res = await apiFetch<{ items?: IncidentRecord[] } | IncidentRecord[]>("/v1/enterprise/incidents");
  if (res.ok) {
    const items = Array.isArray(res.data) ? res.data : res.data.items;
    if (Array.isArray(items) && items.length > 0 && items[0].title) {
      return { incidents: items, source: "LIVE" };
    }
  }
  return { incidents: SEED_INCIDENTS, source: "DEMO FALLBACK" };
}

export async function fetchHandovers(): Promise<{ handovers: HandoverRecord[]; source: DataSourceMode }> {
  const res = await apiFetch<{ items?: HandoverRecord[] } | HandoverRecord[]>("/v1/enterprise/handovers");
  if (res.ok) {
    const items = Array.isArray(res.data) ? res.data : res.data.items;
    if (Array.isArray(items) && items.length > 0 && items[0].summary) {
      return { handovers: items, source: "LIVE" };
    }
  }
  return { handovers: SEED_HANDOVERS, source: "DEMO FALLBACK" };
}

export async function generateHandoverBrief(language: string, notes: string): Promise<HandoverRecord> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/handover/brief", {
    method: "POST",
    body: JSON.stringify({ language, notes }),
  });
  if (res.ok && res.data.summary) {
    return {
      id: `HND-${Math.floor(400 + Math.random() * 500)}`,
      shiftFrom: "Shift A — Morning",
      shiftTo: "Shift B — Afternoon",
      createdAt: "Just now",
      author: "Token Factory + Bulbul TTS",
      language,
      summary: String(res.data.summary),
      openRisks: (res.data.open_risks as string[]) ?? SEED_HANDOVERS[0].openRisks,
      actionsNextShift: (res.data.actions_next_shift as string[]) ?? SEED_HANDOVERS[0].actionsNextShift,
      citations: (res.data.citations as string[]) ?? ["INC-2041", "INC-2042"],
      provider: (res.data.provider as HandoverRecord["provider"]) ?? "sarvam_mock",
      audioBase64: (res.data.audio_base64 as string | null) ?? null,
      audioMime: String(res.data.audio_mime ?? "audio/wav"),
    };
  }
  const langLabel = SUPPORTED_LANGUAGES.find((l) => l.code === language)?.label ?? language;
  return {
    id: `HND-${Math.floor(400 + Math.random() * 500)}`,
    shiftFrom: "Shift A — Morning",
    shiftTo: "Shift B — Afternoon",
    createdAt: "Just now",
    author: "Token Factory (Fallback Preview)",
    language,
    summary: `[${langLabel}] Grounded shift brief: Press-12 (M-12) bearing drift escalated under SAP-NOTIF-88941 (RUL 42h). Reactor-19 (M-19) under Process Safety thermal watch. ${notes ? `Operator note: ${notes}` : ""}`.trim(),
    openRisks: SEED_HANDOVERS[0].openRisks,
    actionsNextShift: SEED_HANDOVERS[0].actionsNextShift,
    citations: ["INC-2041", "INC-2042", "EXP-01", "SP-BRG-6208"],
    provider: "demo_fallback",
  };
}

export async function fetchInventory(): Promise<{ parts: SparePartRecord[]; source: DataSourceMode }> {
  const res = await apiFetch<{ items?: SparePartRecord[] } | SparePartRecord[]>("/v1/enterprise/inventory");
  if (res.ok) {
    const items = Array.isArray(res.data) ? res.data : res.data.items;
    if (Array.isArray(items) && items.length > 0 && items[0].sku) {
      return { parts: items, source: "LIVE" };
    }
  }
  return { parts: SEED_INVENTORY, source: "DEMO FALLBACK" };
}

export function buildPredictionsFromMachines(machines: MachineAsset[] = SEED_MACHINES): PredictionRecord[] {
  return [...machines]
    .sort((a, b) => a.rulHours - b.rulHours)
    .map((m) => ({
      assetId: m.id,
      assetName: m.name,
      line: m.line,
      healthScore: m.healthScore,
      rulHours: m.rulHours,
      rulLowHours: m.rulLowHours,
      rulHighHours: m.rulHighHours,
      driftScore: m.driftScore,
      primarySignal: m.signals[0]?.label ?? "Primary Signal",
      anomalyMethod: m.driftScore > 0.7 ? "CUSUM" : m.driftScore > 0.35 ? "EWMA" : "Z-Score",
      rootCauseHypothesis:
        m.id === "M-12" || m.id === "m-press-12"
          ? "Progressive inner-race bearing fatigue on main drive shaft (high-frequency RMS ramp)."
          : m.id === "M-19" || m.id.includes("reactor")
            ? "Cooling jacket glycol flow restriction causing exothermic thermal drift."
            : m.id === "M-07" || m.id.includes("cnc")
              ? "Mild spindle runout / collet wear under peak cutting load."
              : "Operating smoothly within calibrated baseline envelope.",
      confidence: m.driftScore > 0.7 ? 0.92 : m.driftScore > 0.35 ? 0.81 : 0.96,
      recommendedAction:
        m.id === "M-12" || m.id === "m-press-12"
          ? "Stage SP-BRG-6208 & execute EXP-01 replacement within 30 operating hours."
          : m.id === "M-19" || m.id.includes("reactor")
            ? "Escalate to Process Safety Lead; verify valve SP-VALVE-R19 procurement."
            : m.id === "M-07" || m.id.includes("cnc")
              ? "Re-check collet torque at next planned changeover."
              : "Continue deterministic monitoring; no intervention required.",
      sapDraftId: m.status === "warning" ? "SAP-NOTIF-88941" : m.status === "critical" ? "SAP-NOTIF-88944" : undefined,
      evidenceCitations: m.lessonIds.map((l) => `${l} · ${m.protocol}`),
      status: m.status,
    }));
}

export async function fetchPredictions(machines: MachineAsset[] = SEED_MACHINES): Promise<{ predictions: PredictionRecord[]; source: DataSourceMode }> {
  const res = await apiFetch<{ items?: Array<Record<string, unknown>>; predictions?: Array<Record<string, unknown>> }>("/v1/enterprise/intelligence/predictions");
  if (res.ok) {
    const items = res.data.predictions ?? res.data.items;
    if (Array.isArray(items) && items.length > 0) {
      const mById = new Map(machines.map((m) => [m.id.toLowerCase(), m]));
      const mapped: PredictionRecord[] = items.map((r) => {
        const assetId = String(r.assetId ?? r.asset_id ?? "M-12");
        const m = mById.get(assetId.toLowerCase());
        const health = Math.round(Number(r.healthScore ?? r.health_score ?? m?.healthScore ?? 85));
        const rul = Math.round(Number(r.rulHours ?? r.rul_hours ?? m?.rulHours ?? 200));
        const rulLow = Math.round(Number(r.rulLowHours ?? r.rul_low_hours ?? Math.max(4, rul * 0.8)));
        const rulHigh = Math.round(Number(r.rulHighHours ?? r.rul_high_hours ?? rul * 1.2));
        const drift = Number(Number(r.driftScore ?? r.drift_score ?? m?.driftScore ?? 0.2).toFixed(2));
        const sevRaw = String(r.status ?? r.severity ?? "").toLowerCase();
        const status: MachineStatus =
          sevRaw === "critical" || sevRaw === "warning" || sevRaw === "watch" || sevRaw === "healthy" || sevRaw === "offline"
            ? (sevRaw as MachineStatus)
            : deriveStatus(health);
        const cusum = Number(r.cusum_pos ?? 0);
        const ewma = Number(r.ewma_value ?? 0);
        const method: PredictionRecord["anomalyMethod"] =
          r.anomalyMethod === "CUSUM" || r.anomalyMethod === "EWMA" || r.anomalyMethod === "Z-Score"
            ? r.anomalyMethod
            : cusum > 1 ? "CUSUM" : ewma > 0 ? "EWMA" : "Z-Score";
        return {
          assetId,
          assetName: String(r.assetName ?? m?.name ?? assetId),
          line: String(r.line ?? m?.line ?? "Line A"),
          healthScore: health,
          rulHours: rul,
          rulLowHours: rulLow,
          rulHighHours: rulHigh,
          driftScore: drift,
          primarySignal: String(r.primarySignal ?? r.signal_name ?? m?.signals[0]?.label ?? "vibration_mm_s"),
          anomalyMethod: method,
          rootCauseHypothesis: String(
            r.rootCauseHypothesis ??
              r.excursion_state ??
              (status === "critical" || status === "warning"
                ? "Sustained upward drift detected across deterministic EWMA/CUSUM monitors."
                : "Operating smoothly within calibrated baseline envelope.")
          ),
          confidence: Number(r.confidence ?? 0.86),
          recommendedAction: String(r.recommendedAction ?? r.recommended_action ?? "Continue monitoring; review maintenance schedule."),
          sapDraftId: (r.sapDraftId ?? r.draft_sap_notification_id ?? undefined) as string | undefined,
          evidenceCitations: Array.isArray(r.evidenceCitations)
            ? (r.evidenceCitations as string[])
            : [String(r.estimator ?? "deterministic-rul"), String(r.signal_name ?? "telemetry")],
          status,
        };
      });
      return { predictions: mapped, source: "LIVE" };
    }
  }
  return { predictions: buildPredictionsFromMachines(machines), source: "DEMO FALLBACK" };
}

export async function generateAdaptationProposal(industry: IndustryId, description: string): Promise<AdaptationProposal> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/ai/adapt/propose", {
    method: "POST",
    body: JSON.stringify({ industry, description }),
  });
  if (res.ok && Array.isArray(res.data.proposed_twins)) {
    return {
      industry,
      facilitySummary: String(res.data.facility_summary ?? description),
      status: "pending_engineer_approval",
      provider: (res.data.provider as AdaptationProposal["provider"]) ?? "sarvam_mock",
      proposedTwins: res.data.proposed_twins as AdaptationProposal["proposedTwins"],
      signalMappings: (res.data.signal_mappings as AdaptationProposal["signalMappings"]) ?? [],
      draftPipelines: (res.data.draft_pipelines as AdaptationProposal["draftPipelines"]) ?? [],
      governanceNote: "All proposed schemas & limits require human engineer approval prior to activation.",
    };
  }
  const map: Record<IndustryId, { twins: AdaptationProposal["proposedTwins"]; tags: AdaptationProposal["signalMappings"] }> = {
    automotive: {
      twins: [
        { archetype: "press", assetName: "Servo Stamping Press", signals: ["vibration_rms", "tonnage", "bearing_temp"], protocol: "Modbus TCP" },
        { archetype: "robot", assetName: "Spot Welding Cell", signals: ["servo_torque", "weld_current"], protocol: "OPC UA" },
      ],
      tags: [
        { rawTag: "DB12.DBD40", canonicalSignal: "vibration_rms", unit: "mm/s", requiresLimitApproval: true },
        { rawTag: "ns=2;s=Press.BearTemp", canonicalSignal: "bearing_temp", unit: "°C", requiresLimitApproval: true },
      ],
    },
    pharmaceutical: {
      twins: [
        { archetype: "reactor", assetName: "Jacketed API Reactor", signals: ["jacket_temp", "vessel_pressure", "ph"], protocol: "Siemens S7" },
        { archetype: "conveyor", assetName: "Cleanroom Blister Line", signals: ["belt_speed", "seal_temp"], protocol: "OPC UA" },
      ],
      tags: [
        { rawTag: "S7:102/DB4.REAL0", canonicalSignal: "jacket_temp", unit: "°C", requiresLimitApproval: true },
        { rawTag: "S7:102/DB4.REAL4", canonicalSignal: "vessel_pressure", unit: "bar", requiresLimitApproval: true },
      ],
    },
    textile: {
      twins: [
        { archetype: "loom", assetName: "Air-Jet Weaving Loom", signals: ["air_pressure", "warp_tension", "picks_per_min"], protocol: "Modbus RTU" },
        { archetype: "conveyor", assetName: "Fabric Inspection Roll", signals: ["belt_speed", "motor_current"], protocol: "MQTT" },
      ],
      tags: [
        { rawTag: "RTU:28/HR40012", canonicalSignal: "air_pressure", unit: "bar", requiresLimitApproval: true },
      ],
    },
    food_processing: {
      twins: [
        { archetype: "reactor", assetName: "Pasteurization Vat", signals: ["pasteur_temp", "flow_rate"], protocol: "OPC UA" },
        { archetype: "conveyor", assetName: "Bottling Conveyor", signals: ["belt_speed", "fill_level"], protocol: "MQTT" },
      ],
      tags: [{ rawTag: "opc://Line/Temp", canonicalSignal: "pasteur_temp", unit: "°C", requiresLimitApproval: true }],
    },
    electronics: {
      twins: [
        { archetype: "cnc", assetName: "PCB Micro-Drill Mill", signals: ["spindle_vibration", "axis_error"], protocol: "MTConnect" },
        { archetype: "robot", assetName: "SMT Pick-and-Place", signals: ["vacuum_kpa", "cycle_ms"], protocol: "OPC UA" },
      ],
      tags: [{ rawTag: "mtc:drill:vib", canonicalSignal: "spindle_vibration", unit: "mm/s", requiresLimitApproval: true }],
    },
    steel: {
      twins: [
        { archetype: "furnace", assetName: "Induction Melt Furnace", signals: ["zone_temp", "coil_current"], protocol: "SCADA OPC UA" },
        { archetype: "turbine", assetName: "Waste-Heat Turbine", signals: ["rotor_rpm", "bearing_temp"], protocol: "IoT Gateway" },
      ],
      tags: [{ rawTag: "scada.frn.zone2", canonicalSignal: "zone_temp", unit: "°C", requiresLimitApproval: true }],
    },
    energy: {
      twins: [
        { archetype: "turbine", assetName: "Steam Recovery Turbine", signals: ["rotor_rpm", "exhaust_temp", "vib_x"], protocol: "IoT Gateway" },
      ],
      tags: [{ rawTag: "iot/trb/rpm", canonicalSignal: "rotor_rpm", unit: "RPM", requiresLimitApproval: true }],
    },
    warehousing: {
      twins: [
        { archetype: "rack", assetName: "AS/RS High-Bay Rack", signals: ["shuttle_cycles", "hoist_current"], protocol: "REST / SQL" },
        { archetype: "conveyor", assetName: "Parcel Sortation Belt", signals: ["belt_speed", "jam_count"], protocol: "MQTT" },
      ],
      tags: [{ rawTag: "wms.rack.cycles", canonicalSignal: "shuttle_cycles", unit: "c/h", requiresLimitApproval: true }],
    },
  };
  const chosen = map[industry] ?? map.automotive;
  return {
    industry,
    facilitySummary: description || `${industry} multi-line manufacturing facility`,
    status: "pending_engineer_approval",
    provider: "demo_fallback",
    proposedTwins: chosen.twins,
    signalMappings: chosen.tags,
    draftPipelines: [
      { name: "Sustained Drift Draft Pipeline", trigger: "EWMA > calibrated baseline for 300s", actions: ["Cite SOP", "Check SAP stock", "Draft notification"] },
      { name: "Shift Handover Digest", trigger: "Shift end -10 min", actions: ["Token Factory summary", "Bulbul TTS audio"] },
    ],
    governanceNote: "AI NEVER invents operating limits or activates pipelines. All items require independent engineer sign-off.",
  };
}

export function formatInr(amount: number): string {
  if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)} Cr`;
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(2)} L`;
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function synthesizeToneWavDataUrl(durationSec = 0.6): string {
  // Subtle clean confirmation chime encoded as PCM WAV data URI for instant local playback demo
  const sampleRate = 8000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const freq = t < 0.25 ? 523.25 : 659.25;
    const env = Math.sin((Math.PI * Math.min(t, durationSec)) / durationSec);
    const sample = Math.sin(2 * Math.PI * freq * t) * 0.16 * env;
    view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

// --- AI 3D Digital Twin Synthesis (Sarvam Vision + 105B) ---

function buildFallbackPressSpec(): GeometrySpec {
  return {
    bounding_box: [3.6, 5.2, 2.8],
    primitives: [
      { id: "plinth", name: "Anchor Plinth", shape: "box", dimensions: [3.5, 0.28, 2.6], position: [0, 0.14, 0], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
      { id: "bolster", name: "Die Bolster Bed", shape: "box", dimensions: [2.4, 0.55, 1.8], position: [0, 0.56, 0], rotation: [0, 0, 0], material: "steel_brushed", animation: "none" },
      { id: "col_l", name: "Left Frame Column", shape: "box", dimensions: [0.46, 3.6, 0.9], position: [-1.2, 2.08, 0], rotation: [0, 0, 0], material: "enamel_industrial", animation: "none" },
      { id: "col_r", name: "Right Frame Column", shape: "box", dimensions: [0.46, 3.6, 0.9], position: [1.2, 2.08, 0], rotation: [0, 0, 0], material: "enamel_industrial", animation: "none" },
      { id: "crown", name: "Upper Press Crown", shape: "box", dimensions: [3.2, 0.88, 1.9], position: [0, 4.05, 0], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
      { id: "ram", name: "Hydraulic Ram Slide", shape: "box", dimensions: [1.9, 0.62, 1.4], position: [0, 2.15, 0], rotation: [0, 0, 0], material: "safety_accent", animation: "reciprocate_y" },
      { id: "cyl", name: "Main Hydraulic Cylinder", shape: "cylinder", dimensions: [0.44, 0.44, 1.05], position: [0, 4.92, 0], rotation: [0, 0, 0], material: "steel_brushed", animation: "none" },
      { id: "coil", name: "Servo Valve Manifold", shape: "cylinder", dimensions: [0.24, 0.24, 0.72], position: [1.15, 4.65, 0.55], rotation: [0, 0, Math.PI / 2], material: "copper_coil", animation: "none" },
      { id: "guard", name: "Safety Light Guard", shape: "box", dimensions: [2.0, 1.5, 0.08], position: [0, 1.65, 1.02], rotation: [0, 0, 0], material: "glass", animation: "none" },
      { id: "beacon", name: "Status Stack Beacon", shape: "sphere", dimensions: [0.2], position: [1.45, 4.75, 0.85], rotation: [0, 0, 0], material: "emissive_beacon", animation: "pulse_emissive" },
    ],
    sensor_pins: [
      { signal_name: "vibration_rms", unit: "mm/s", label: "Drive Bearing Vibration", position: [-1.1, 3.6, 0.55] },
      { signal_name: "bearing_temp", unit: "°C", label: "Upper Ram Temp", position: [0.2, 4.55, 0.65] },
      { signal_name: "hydraulic_pressure", unit: "bar", label: "Cylinder Pressure", position: [0.95, 4.85, 0.2] },
    ],
  };
}

function buildFallbackCncSpec(): GeometrySpec {
  return {
    bounding_box: [3.2, 3.6, 2.4],
    primitives: [
      { id: "base", name: "Cast Machine Base", shape: "box", dimensions: [3.1, 0.35, 2.2], position: [0, 0.17, 0], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
      { id: "housing", name: "Enclosure Cabinet", shape: "box", dimensions: [2.8, 2.35, 1.9], position: [0, 1.52, -0.05], rotation: [0, 0, 0], material: "enamel_industrial", animation: "none" },
      { id: "window", name: "Viewing Window", shape: "box", dimensions: [1.45, 1.1, 0.08], position: [-0.25, 1.72, 0.92], rotation: [0, 0, 0], material: "glass", animation: "none" },
      { id: "console", name: "CNC Operator Panel", shape: "box", dimensions: [0.62, 1.28, 0.34], position: [1.05, 1.66, 0.96], rotation: [0, -0.18, 0], material: "cast_iron", animation: "none" },
      { id: "spindle", name: "5-Axis Spindle Rotor", shape: "cylinder", dimensions: [0.24, 0.18, 0.85], position: [-0.25, 2.95, 0], rotation: [0, 0, 0], material: "steel_brushed", animation: "rotate_y" },
      { id: "turret", name: "Tool Changer Carousel", shape: "torus", dimensions: [0.46, 0.09], position: [-0.95, 2.65, 0.25], rotation: [Math.PI / 2, 0, 0], material: "safety_accent", animation: "rotate_y" },
      { id: "coolant", name: "Chip Conveyor Belt", shape: "box", dimensions: [1.4, 0.22, 0.65], position: [-1.55, 0.52, 0.2], rotation: [0, 0, 0.18], material: "rubber_conveyor", animation: "conveyor_scroll" },
      { id: "beacon", name: "Telemetry Beacon", shape: "sphere", dimensions: [0.18], position: [1.22, 3.05, 0.72], rotation: [0, 0, 0], material: "emissive_beacon", animation: "pulse_emissive" },
    ],
    sensor_pins: [
      { signal_name: "spindle_vibration", unit: "mm/s", label: "Spindle RMS", position: [-0.25, 3.25, 0.2] },
      { signal_name: "coolant_temp", unit: "°C", label: "Coolant Loop Temp", position: [-1.2, 1.0, 0.4] },
    ],
  };
}

function buildFallbackReactorSpec(): GeometrySpec {
  return {
    bounding_box: [3.2, 4.9, 2.8],
    primitives: [
      { id: "skid", name: "Stainless Skid Base", shape: "box", dimensions: [3.0, 0.24, 2.5], position: [0, 0.12, 0], rotation: [0, 0, 0], material: "steel_brushed", animation: "none" },
      { id: "leg1", name: "Support Leg A", shape: "cylinder", dimensions: [0.09, 0.11, 0.95], position: [0.78, 0.68, 0.45], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
      { id: "leg2", name: "Support Leg B", shape: "cylinder", dimensions: [0.09, 0.11, 0.95], position: [-0.78, 0.68, 0.45], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
      { id: "leg3", name: "Support Leg C", shape: "cylinder", dimensions: [0.09, 0.11, 0.95], position: [0, 0.68, -0.82], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
      { id: "vessel", name: "Reaction Vessel", shape: "cylinder", dimensions: [0.95, 0.95, 2.55], position: [0, 2.2, 0], rotation: [0, 0, 0], material: "steel_brushed", animation: "none" },
      { id: "jacket", name: "Glycol Cooling Jacket", shape: "cylinder", dimensions: [1.04, 1.04, 1.35], position: [0, 2.05, 0], rotation: [0, 0, 0], material: "safety_accent", animation: "none" },
      { id: "coil", name: "Heat Exchange Coil", shape: "torus", dimensions: [1.08, 0.08], position: [0, 2.65, 0], rotation: [Math.PI / 2, 0, 0], material: "copper_coil", animation: "none" },
      { id: "sight", name: "Borosilicate Sight Glass", shape: "cylinder", dimensions: [0.34, 0.34, 0.62], position: [0, 3.05, 0.78], rotation: [Math.PI / 2, 0, 0], material: "glass", animation: "none" },
      { id: "dome", name: "Upper Pressure Dome", shape: "sphere", dimensions: [0.95], position: [0, 3.45, 0], rotation: [0, 0, 0], material: "steel_brushed", animation: "none" },
      { id: "agitator", name: "Agitator Drive Motor", shape: "cylinder", dimensions: [0.3, 0.3, 0.7], position: [0, 4.55, 0], rotation: [0, 0, 0], material: "cast_iron", animation: "rotate_y" },
      { id: "beacon", name: "Safety Beacon", shape: "sphere", dimensions: [0.18], position: [1.15, 4.0, 0.65], rotation: [0, 0, 0], material: "emissive_beacon", animation: "pulse_emissive" },
    ],
    sensor_pins: [
      { signal_name: "jacket_temp", unit: "°C", label: "Jacket Temp", position: [1.08, 2.25, 0.25] },
      { signal_name: "vessel_pressure", unit: "bar", label: "Dome Pressure", position: [0.45, 4.0, 0.55] },
    ],
  };
}

export async function synthesizeTwin(req: SynthesizeTwinRequest): Promise<SynthesizeTwinResponse> {
  const res = await apiFetch<Record<string, unknown>>("/v1/enterprise/twins/synthesize", {
    method: "POST",
    body: JSON.stringify(req),
  });
  if (res.ok && Array.isArray(res.data.machines) && res.data.machines.length > 0) {
    return {
      provider: (res.data.provider as SynthesizeTwinResponse["provider"]) ?? "sarvam_mock",
      source: "LIVE",
      limits_pending_engineer_approval: true,
      summary: String(res.data.summary ?? "Synthesized 3D Digital Twin assembly from multimodal input."),
      machines: res.data.machines as SynthesizedMachine[],
    };
  }

  const text = `${req.description ?? ""} ${req.image_filename ?? ""}`.toLowerCase();
  const isPharma = /pharma|reactor|bio|vessel|api|jacket/.test(text) || req.industry === "pharmaceutical";
  const isCnc = /cnc|mill|loader|spindle|5-axis|axis/.test(text);
  const randSuffix = Math.floor(40 + Math.random() * 55);

  const machines: SynthesizedMachine[] = isPharma
    ? [
        {
          asset_code: `RCT-${randSuffix}`,
          name: "Synthesized Pharma Bioreactor",
          industry: "pharmaceutical",
          archetype: "reactor",
          floor_position: [10.5, -0.5],
          geometry_spec: buildFallbackReactorSpec(),
          recommended_signals: [
            { name: "jacket_temp", unit: "°C", normal_range: [95, 122], proposed_limit: 128, limit_status: "pending_engineer_approval" },
            { name: "vessel_pressure", unit: "bar", normal_range: [3.2, 5.4], proposed_limit: 6.0, limit_status: "pending_engineer_approval" },
          ],
          connector_hint: {
            protocol: "Siemens S7",
            endpoint_hint: "s7://10.8.2.45:102/rack0/slot1",
            register_or_node_map: { jacket_temp: "DB4.REAL0", vessel_pressure: "DB4.REAL4" },
          },
          kg_links: { dependencies: ["M-21"], spare_parts: ["SP-VALVE-R19", "SP-SEAL-H12"], matched_lessons: ["EXP-04"] },
        },
      ]
    : isCnc
      ? [
          {
            asset_code: `CNC-${randSuffix}`,
            name: "Synthesized 5-Axis CNC Cell",
            industry: req.industry ?? "automotive",
            archetype: "cnc",
            floor_position: [-12.5, 4.5],
            geometry_spec: buildFallbackCncSpec(),
            recommended_signals: [
              { name: "spindle_vibration", unit: "mm/s", normal_range: [1.2, 4.5], proposed_limit: 5.5, limit_status: "pending_engineer_approval" },
              { name: "coolant_temp", unit: "°C", normal_range: [32, 58], proposed_limit: 65, limit_status: "pending_engineer_approval" },
            ],
            connector_hint: {
              protocol: "MTConnect",
              endpoint_hint: "http://10.4.14.88:5000/current",
              register_or_node_map: { spindle_vibration: "mtc:spindle:vib", coolant_temp: "mtc:coolant:temp" },
            },
            kg_links: { dependencies: ["M-15"], spare_parts: ["SP-COL-07", "SP-BRG-6208"], matched_lessons: ["EXP-01"] },
          },
          {
            asset_code: `CNV-${randSuffix + 1}`,
            name: "Part Loader Transfer Belt",
            industry: req.industry ?? "automotive",
            archetype: "conveyor",
            floor_position: [-8.2, 5.8],
            geometry_spec: {
              bounding_box: [3.4, 1.8, 1.4],
              primitives: [
                { id: "belt", name: "Transfer Belt", shape: "box", dimensions: [3.2, 0.24, 1.1], position: [0, 1.05, 0], rotation: [0, 0, 0], material: "rubber_conveyor", animation: "conveyor_scroll" },
                { id: "leg_l", name: "Left Support", shape: "box", dimensions: [0.16, 0.95, 1.0], position: [-1.2, 0.48, 0], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
                { id: "leg_r", name: "Right Support", shape: "box", dimensions: [0.16, 0.95, 1.0], position: [1.2, 0.48, 0], rotation: [0, 0, 0], material: "cast_iron", animation: "none" },
                { id: "rail_f", name: "Guide Rail F", shape: "box", dimensions: [3.2, 0.14, 0.08], position: [0, 1.24, 0.56], rotation: [0, 0, 0], material: "steel_brushed", animation: "none" },
                { id: "rail_b", name: "Guide Rail B", shape: "box", dimensions: [3.2, 0.14, 0.08], position: [0, 1.24, -0.56], rotation: [0, 0, 0], material: "steel_brushed", animation: "none" },
                { id: "drive", name: "Servo Drive Drum", shape: "cylinder", dimensions: [0.22, 0.22, 1.18], position: [1.55, 1.05, 0], rotation: [Math.PI / 2, 0, 0], material: "safety_accent", animation: "rotate_z" },
              ],
              sensor_pins: [{ signal_name: "belt_speed", unit: "m/s", label: "Belt Velocity", position: [0, 1.2, 0.5] }],
            },
            recommended_signals: [
              { name: "belt_speed", unit: "m/s", normal_range: [1.1, 1.6], proposed_limit: 1.8, limit_status: "pending_engineer_approval" },
            ],
            connector_hint: {
              protocol: "MQTT",
              endpoint_hint: "mqtt://edge-chn-01:1883/loader",
              register_or_node_map: { belt_speed: "line/loader/speed" },
            },
            kg_links: { dependencies: ["M-15"], spare_parts: ["SP-BELT-T15"], matched_lessons: ["EXP-03"] },
          },
        ]
      : [
          {
            asset_code: `PRS-${randSuffix}`,
            name: "Synthesized Hydraulic Stamping Press",
            industry: req.industry ?? "automotive",
            archetype: "press",
            floor_position: [10.0, -7.8],
            geometry_spec: buildFallbackPressSpec(),
            recommended_signals: [
              { name: "vibration_rms", unit: "mm/s", normal_range: [2.0, 5.8], proposed_limit: 7.0, limit_status: "pending_engineer_approval" },
              { name: "bearing_temp", unit: "°C", normal_range: [42, 68], proposed_limit: 74, limit_status: "pending_engineer_approval" },
              { name: "hydraulic_pressure", unit: "bar", normal_range: [160, 195], proposed_limit: 205, limit_status: "pending_engineer_approval" },
            ],
            connector_hint: {
              protocol: "Modbus TCP",
              endpoint_hint: "127.0.0.1:5020",
              register_or_node_map: { vibration_rms: "HR40001", bearing_temp: "HR40003", hydraulic_pressure: "HR40005" },
            },
            kg_links: { dependencies: ["M-14"], spare_parts: ["SP-BRG-6208", "SP-SEAL-H12"], matched_lessons: ["EXP-01"] },
          },
        ];

  return {
    provider: "demo_fallback",
    source: "DEMO FALLBACK",
    limits_pending_engineer_approval: true,
    summary: `Generated ${machines.length} parametric 3D Digital Twin assembly(ies)${req.image_filename ? ` from "${req.image_filename}"` : ""} with sensor pins, connector hints, and KG links. All proposed limits require engineer approval.`,
    machines,
  };
}

export function synthesizedToMachineAsset(sm: SynthesizedMachine): MachineAsset {
  const sigs: TelemetrySignal[] = sm.recommended_signals.map((s) => {
    const low = Array.isArray(s.normal_range) ? s.normal_range[0] : s.proposed_limit * 0.5;
    const high = Array.isArray(s.normal_range) ? s.normal_range[1] : s.proposed_limit * 0.85;
    const mid = (low + high) / 2;
    const hist = makeHistory(mid, 0.02, Math.max(0.1, (high - low) * 0.08), s.proposed_limit, 0);
    return {
      name: s.name,
      label: s.name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      unit: s.unit,
      value: hist[hist.length - 1].value,
      warnLimit: s.proposed_limit,
      critLimit: Number((s.proposed_limit * 1.2).toFixed(1)),
      minExpected: low,
      maxExpected: Number((s.proposed_limit * 1.25).toFixed(1)),
      trend: "stable",
      history: hist,
    };
  });

  return {
    id: sm.asset_code,
    code: sm.asset_code,
    name: sm.name,
    site: INDUSTRIES.find((i) => i.id === sm.industry)?.site ?? "Chennai Plant 01",
    department: "AI Synthesized",
    line: "Line New",
    industry: sm.industry,
    archetype: sm.archetype,
    status: "healthy",
    healthScore: 95,
    rulHours: 520,
    rulLowHours: 460,
    rulHighHours: 590,
    driftScore: 0.08,
    protocol: sm.connector_hint.protocol,
    endpoint: sm.connector_hint.endpoint_hint,
    connectorId: `conn-${sm.asset_code.toLowerCase()}`,
    lastSeen: "Just materialized",
    position: { x: sm.floor_position[0], z: sm.floor_position[1] },
    downtimeCostPerHr: 145000,
    dependencies: sm.kg_links.dependencies,
    sparePartIds: sm.kg_links.spare_parts,
    lessonIds: sm.kg_links.matched_lessons,
    signals: sigs,
    geometrySpec: sm.geometry_spec,
  };
}

export async function materializeTwins(
  machines: SynthesizedMachine[],
  approveLimits = false
): Promise<{ created: MachineAsset[]; source: DataSourceMode; message: string }> {
  const res = await apiFetch<{ message?: string }>("/v1/enterprise/twins/materialize", {
    method: "POST",
    body: JSON.stringify({ machines, approve_limits: approveLimits }),
  });
  const created = machines.map(synthesizedToMachineAsset);
  if (res.ok) {
    return {
      created,
      source: "LIVE",
      message: res.data.message ?? `Materialized ${created.length} twin(s) into Core API & Knowledge Graph.`,
    };
  }
  return {
    created,
    source: "DEMO FALLBACK",
    message: `Materialized ${created.length} twin(s) onto the live 3D Factory Floor & Knowledge Graph (local session).`,
  };
}
