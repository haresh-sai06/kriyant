/* ═══════════════════════════════════════════════════════════════════════════
   KRIYANT ENTERPRISE API CLIENT (/v1/enterprise/*)
   Typed fetch wrapper with Local Dev role/org headers & clean fallback state.
   ═══════════════════════════════════════════════════════════════════════════ */

const configuredOrigin = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim().replace(/\/$/, "");
export const ENTERPRISE_API_BASE =
  configuredOrigin === "same-origin" ? "" : configuredOrigin || "http://127.0.0.1:8000";

export function getTerminalWsUrl(orgId: string, role: string): string {
  if (typeof window === "undefined") return "ws://127.0.0.1:8000/v1/enterprise/terminal/ws";
  const base =
    configuredOrigin && configuredOrigin !== "same-origin"
      ? configuredOrigin
      : `${window.location.protocol}//${window.location.hostname}:8000`;
  const wsProto = base.startsWith("https") ? "wss" : "ws";
  const host = base.replace(/^https?:\/\//, "");
  const params = new URLSearchParams({ org_id: orgId, role });
  return `${wsProto}://${host}/v1/enterprise/terminal/ws?${params.toString()}`;
}

export const SUPPORTED_LANGUAGES = [
  { code: "en-IN", label: "English", native: "English" },
  { code: "ta-IN", label: "Tamil", native: "தமிழ்" },
  { code: "hi-IN", label: "Hindi", native: "हिन्दी" },
  { code: "kn-IN", label: "Kannada", native: "ಕನ್ನಡ" },
  { code: "te-IN", label: "Telugu", native: "తెలుగు" },
  { code: "ml-IN", label: "Malayalam", native: "മലയാളം" },
  { code: "mr-IN", label: "Marathi", native: "मराठी" },
  { code: "bn-IN", label: "Bengali", native: "বাংলা" },
  { code: "gu-IN", label: "Gujarati", native: "ગુજરાતી" },
  { code: "pa-IN", label: "Punjabi", native: "ਪੰਜਾਬੀ" },
  { code: "or-IN", label: "Odia", native: "ଓଡ଼ିଆ" },
] as const;

export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number]["code"];

export const DEV_ROLES = [
  { id: "org_admin", label: "Org Admin", scope: "Full governance & onboarding" },
  { id: "engineer", label: "Engineer", scope: "Twins, limits & connector specs" },
  { id: "supervisor", label: "Supervisor", scope: "Approvals, shifts & handovers" },
  { id: "technician", label: "Technician", scope: "Incidents, repairs & spares" },
  { id: "operator", label: "Operator", scope: "Monitoring & voice alerts" },
] as const;

export type DevRoleId = (typeof DEV_ROLES)[number]["id"];

export interface ApiResult<T> {
  data: T;
  source: "live" | "demo";
  error?: string;
}

export interface SessionInfo {
  mode: "local_dev" | "enterprise";
  user_id: string;
  display_name: string;
  role: string;
  org_id: string;
  permissions: string[];
  safety_invariants: {
    ai_cannot_self_approve: true;
    ai_cannot_invent_limits: true;
    plc_write_forbidden: true;
  };
  auth_provider?: string;
  services?: {
    core_api: "ok" | "offline";
    edge_gateway: "ok" | "warn" | "offline";
    agent_service: "ok" | "warn" | "offline";
    sap_odata: "ok" | "warn" | "offline";
    simulator: "ok" | "warn" | "offline";
  };
}

export interface OrganisationRecord {
  id: string;
  name: string;
  industry: string;
  plant_count: number;
  asset_count: number;
  timezone: string;
  mode: string;
  default_language: string;
}

export interface HierarchyNode {
  id: string;
  org_id: string;
  parent_id: string | null;
  node_type: "org" | "factory" | "department" | "line" | "workstation" | "warehouse" | "asset";
  name: string;
  code: string;
  industry?: string;
  status?: "ok" | "warn" | "crit" | "idle";
  metadata?: Record<string, unknown>;
  children?: HierarchyNode[];
}

export interface RoleRecord {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  is_system?: boolean;
}

export interface ApprovalPolicy {
  id: string;
  name: string;
  resource: string;
  required_roles: string[];
  min_approvers: number;
  no_self_approval: boolean;
  enabled: boolean;
  description: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  org_id: string;
  action: string;
  resource: string;
  outcome: "allowed" | "blocked" | "pending";
  details: string;
}

export interface EdgeGateway {
  id: string;
  name: string;
  site: string;
  status: "online" | "buffered" | "degraded" | "offline";
  ip_address: string;
  firmware: string;
  uptime_pct: number;
  connectors_active: number;
  last_sync_at: string;
  buffer: {
    engine: string;
    buffered_rows: number;
    max_rows: number;
    disk_mb: number;
    outage_simulated: boolean;
  };
}

export interface UniversalConnector {
  id: string;
  gateway_id: string;
  name: string;
  protocol:
    | "opc_ua"
    | "s7"
    | "mtconnect"
    | "modbus_rtu"
    | "modbus_tcp"
    | "mqtt"
    | "scada_opcua"
    | "iot_gateway"
    | "csv_sql_rest"
    | "sap_api";
  endpoint: string;
  status: "connected" | "simulated" | "degraded" | "disconnected";
  poll_interval_ms: number;
  signals_mapped: number;
  mode: "live" | "simulated";
  last_poll_at: string;
}

export interface MachineSummary {
  id: string;
  code: string;
  name: string;
  archetype: string;
  site: string;
  line: string;
  status: "healthy" | "warning" | "critical";
  health_score: number;
  rul_hours: number;
  rul_confidence_low?: number;
  rul_confidence_high?: number;
  primary_signal: string;
  primary_value: number;
  primary_unit: string;
  connector_protocol: string;
}

export interface PredictionAlert {
  id: string;
  asset_id: string;
  asset_name: string;
  signal: string;
  detector: "EWMA" | "CUSUM" | "Z-SCORE" | "EXCURSION";
  severity: "info" | "warn" | "crit";
  health_score: number;
  rul_hours: number;
  summary: string;
  sap_draft_id?: string;
  detected_at: string;
}

export interface IncidentSummary {
  id: string;
  asset_id: string;
  title: string;
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "acknowledged" | "resolved";
  sap_notification_id?: string;
  owner?: string;
  created_at: string;
}

export interface HandoverBrief {
  id: string;
  from_shift: string;
  to_shift: string;
  language: string;
  summary: string;
  unresolved_count: number;
  created_at: string;
}

export interface VoiceCommandResponse {
  intent: string;
  provider: string;
  language: string;
  transcript: string;
  readback: string;
  workflow_id?: string;
  requires_approval?: boolean;
  safety_checks?: string[];
}

export const ALL_PERMISSIONS = [
  "org.manage",
  "hierarchy.write",
  "connectors.manage",
  "twins.read",
  "twins.limits.approve",
  "workflows.draft",
  "workflows.approve",
  "incidents.ack",
  "incidents.resolve",
  "handovers.publish",
  "inventory.sap_draft",
  "audit.read",
  "terminal.ops_cli",
] as const;

export const PROTOCOL_CATALOG = [
  { id: "opc_ua", name: "OPC UA", category: "Industrial PLC", defaultPort: "4840" },
  { id: "s7", name: "Siemens S7", category: "Industrial PLC", defaultPort: "102" },
  { id: "mtconnect", name: "MTConnect", category: "CNC / Machining", defaultPort: "5000" },
  { id: "modbus_rtu", name: "Modbus RTU", category: "Serial Fieldbus", defaultPort: "RS-485" },
  { id: "modbus_tcp", name: "Modbus TCP", category: "Ethernet Fieldbus", defaultPort: "5020" },
  { id: "mqtt", name: "MQTT Broker", category: "IIoT Pub/Sub", defaultPort: "1883" },
  { id: "scada_opcua", name: "SCADA OPC UA", category: "Supervisory", defaultPort: "4841" },
  { id: "iot_gateway", name: "IoT Gateway", category: "Edge Aggregator", defaultPort: "8443" },
  { id: "csv_sql_rest", name: "CSV / SQL / REST", category: "Historian & Data", defaultPort: "HTTPS" },
  { id: "sap_api", name: "SAP S/4HANA API", category: "ERP OData", defaultPort: "8010" },
] as const;

// ── Realistic Demo Fallback Seed (used ONLY when API is unreachable) ─────────
export const DEMO_ORGS: OrganisationRecord[] = [
  {
    id: "org-chennai-auto",
    name: "Kriyant Automotive India",
    industry: "automotive",
    plant_count: 2,
    asset_count: 9,
    timezone: "Asia/Kolkata",
    mode: "local_dev",
    default_language: "ta-IN",
  },
  {
    id: "org-pune-pharma",
    name: "Sahyadri Bio & Electronics",
    industry: "pharmaceutical",
    plant_count: 1,
    asset_count: 5,
    timezone: "Asia/Kolkata",
    mode: "local_dev",
    default_language: "mr-IN",
  },
];

export const DEMO_HIERARCHY: HierarchyNode[] = [
  {
    id: "org-chennai-auto",
    org_id: "org-chennai-auto",
    parent_id: null,
    node_type: "org",
    name: "Kriyant Automotive India",
    code: "KAI-IND",
    industry: "automotive",
    status: "ok",
    children: [
      {
        id: "fac-chennai",
        org_id: "org-chennai-auto",
        parent_id: "org-chennai-auto",
        node_type: "factory",
        name: "Chennai Stamping & Assembly Plant",
        code: "CHN-01",
        status: "warn",
        children: [
          {
            id: "dept-stamping",
            org_id: "org-chennai-auto",
            parent_id: "fac-chennai",
            node_type: "department",
            name: "Press & Stamping",
            code: "DEPT-STP",
            status: "warn",
            children: [
              {
                id: "line-b",
                org_id: "org-chennai-auto",
                parent_id: "dept-stamping",
                node_type: "line",
                name: "Line B — Body Panels",
                code: "LINE-B",
                status: "warn",
                children: [
                  {
                    id: "ws-b1",
                    org_id: "org-chennai-auto",
                    parent_id: "line-b",
                    node_type: "workstation",
                    name: "Stamping Bay B1",
                    code: "WS-B1",
                    status: "crit",
                    children: [
                      {
                        id: "M-12",
                        org_id: "org-chennai-auto",
                        parent_id: "ws-b1",
                        node_type: "asset",
                        name: "Hydraulic Spindle Press M-12",
                        code: "M-12",
                        status: "crit",
                      },
                    ],
                  },
                  {
                    id: "ws-b2",
                    org_id: "org-chennai-auto",
                    parent_id: "line-b",
                    node_type: "workstation",
                    name: "Machining Cell B2",
                    code: "WS-B2",
                    status: "ok",
                    children: [
                      {
                        id: "CNC-04",
                        org_id: "org-chennai-auto",
                        parent_id: "ws-b2",
                        node_type: "asset",
                        name: "5-Axis CNC Mill CNC-04",
                        code: "CNC-04",
                        status: "ok",
                      },
                    ],
                  },
                  {
                    id: "ws-b3",
                    org_id: "org-chennai-auto",
                    parent_id: "line-b",
                    node_type: "workstation",
                    name: "Weld & Transfer Cell",
                    code: "WS-B3",
                    status: "warn",
                    children: [
                      {
                        id: "ROB-07",
                        org_id: "org-chennai-auto",
                        parent_id: "ws-b3",
                        node_type: "asset",
                        name: "6-Axis Weld Robot ROB-07",
                        code: "ROB-07",
                        status: "warn",
                      },
                      {
                        id: "CONV-02",
                        org_id: "org-chennai-auto",
                        parent_id: "ws-b3",
                        node_type: "asset",
                        name: "Main Transfer Conveyor CONV-02",
                        code: "CONV-02",
                        status: "ok",
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            id: "wh-spares",
            org_id: "org-chennai-auto",
            parent_id: "fac-chennai",
            node_type: "warehouse",
            name: "Central MRO Spares Store",
            code: "WH-MRO-01",
            status: "ok",
          },
        ],
      },
      {
        id: "fac-pune",
        org_id: "org-chennai-auto",
        parent_id: "org-chennai-auto",
        node_type: "factory",
        name: "Pune Thermal & Process Facility",
        code: "PNQ-02",
        status: "ok",
        children: [
          {
            id: "dept-heat",
            org_id: "org-chennai-auto",
            parent_id: "fac-pune",
            node_type: "department",
            name: "Heat Treatment & Utilities",
            code: "DEPT-HT",
            status: "ok",
            children: [
              {
                id: "FUR-01",
                org_id: "org-chennai-auto",
                parent_id: "dept-heat",
                node_type: "asset",
                name: "Annealing Furnace FUR-01",
                code: "FUR-01",
                status: "ok",
              },
              {
                id: "TRB-03",
                org_id: "org-chennai-auto",
                parent_id: "dept-heat",
                node_type: "asset",
                name: "Power Recovery Turbine TRB-03",
                code: "TRB-03",
                status: "ok",
              },
            ],
          },
        ],
      },
    ],
  },
];

export const DEMO_MACHINES: MachineSummary[] = [
  {
    id: "M-12",
    code: "M-12",
    name: "Hydraulic Spindle Press",
    archetype: "press",
    site: "Chennai",
    line: "Line B",
    status: "critical",
    health_score: 54,
    rul_hours: 18.4,
    rul_confidence_low: 14,
    rul_confidence_high: 23,
    primary_signal: "spindle_vibration",
    primary_value: 8.72,
    primary_unit: "mm/s",
    connector_protocol: "modbus_tcp",
  },
  {
    id: "ROB-07",
    code: "ROB-07",
    name: "6-Axis Weld Robot",
    archetype: "robot",
    site: "Chennai",
    line: "Line B",
    status: "warning",
    health_score: 71,
    rul_hours: 62.0,
    rul_confidence_low: 48,
    rul_confidence_high: 76,
    primary_signal: "joint_torque",
    primary_value: 146.5,
    primary_unit: "Nm",
    connector_protocol: "opc_ua",
  },
  {
    id: "CNC-04",
    code: "CNC-04",
    name: "5-Axis CNC Mill",
    archetype: "cnc",
    site: "Chennai",
    line: "Line B",
    status: "healthy",
    health_score: 92,
    rul_hours: 410.0,
    primary_signal: "spindle_temp",
    primary_value: 46.2,
    primary_unit: "°C",
    connector_protocol: "mtconnect",
  },
  {
    id: "CONV-02",
    code: "CONV-02",
    name: "Main Transfer Conveyor",
    archetype: "conveyor",
    site: "Chennai",
    line: "Line B",
    status: "healthy",
    health_score: 88,
    rul_hours: 295.0,
    primary_signal: "belt_current",
    primary_value: 14.8,
    primary_unit: "A",
    connector_protocol: "s7",
  },
  {
    id: "RX-09",
    code: "RX-09",
    name: "Jacketed Batch Reactor",
    archetype: "reactor",
    site: "Pune",
    line: "Line P1",
    status: "healthy",
    health_score: 94,
    rul_hours: 520.0,
    primary_signal: "vessel_pressure",
    primary_value: 2.38,
    primary_unit: "bar",
    connector_protocol: "scada_opcua",
  },
  {
    id: "FUR-01",
    code: "FUR-01",
    name: "Annealing Furnace",
    archetype: "furnace",
    site: "Pune",
    line: "Heat Treat",
    status: "warning",
    health_score: 76,
    rul_hours: 112.0,
    primary_signal: "core_temp",
    primary_value: 842.0,
    primary_unit: "°C",
    connector_protocol: "mqtt",
  },
  {
    id: "TRB-03",
    code: "TRB-03",
    name: "Recovery Turbine",
    archetype: "turbine",
    site: "Pune",
    line: "Utilities",
    status: "healthy",
    health_score: 91,
    rul_hours: 388.0,
    primary_signal: "rpm",
    primary_value: 2998,
    primary_unit: "rpm",
    connector_protocol: "iot_gateway",
  },
  {
    id: "LOOM-11",
    code: "LOOM-11",
    name: "Air-Jet Loom Unit",
    archetype: "loom",
    site: "Chennai",
    line: "Trim Cell",
    status: "healthy",
    health_score: 86,
    rul_hours: 240.0,
    primary_signal: "tension_kn",
    primary_value: 4.1,
    primary_unit: "kN",
    connector_protocol: "modbus_rtu",
  },
];

export const DEMO_PREDICTIONS: PredictionAlert[] = [
  {
    id: "pred-01",
    asset_id: "M-12",
    asset_name: "Hydraulic Spindle Press M-12",
    signal: "spindle_vibration",
    detector: "CUSUM",
    severity: "crit",
    health_score: 54,
    rul_hours: 18.4,
    summary: "Sustained bearing drift (+3.8σ over baseline). Proactive draft SAP ticket prepared.",
    sap_draft_id: "QM-DRAFT-8041",
    detected_at: "2026-12-27T05:48:00.000Z",
  },
  {
    id: "pred-02",
    asset_id: "ROB-07",
    asset_name: "6-Axis Weld Robot ROB-07",
    signal: "joint_torque",
    detector: "EWMA",
    severity: "warn",
    health_score: 71,
    rul_hours: 62.0,
    summary: "Axis-3 harmonic drive torque trending up 9% across last 4 shifts.",
    detected_at: "2026-12-27T05:12:00.000Z",
  },
  {
    id: "pred-03",
    asset_id: "FUR-01",
    asset_name: "Annealing Furnace FUR-01",
    signal: "core_temp",
    detector: "Z-SCORE",
    severity: "warn",
    health_score: 76,
    rul_hours: 112.0,
    summary: "Minor thermocouple oscillation in zone 2 during ramp-down.",
    detected_at: "2026-12-27T04:25:00.000Z",
  },
];

export const DEMO_INCIDENTS: IncidentSummary[] = [
  {
    id: "INC-2041",
    asset_id: "M-12",
    title: "M-12 spindle vibration breached 7.5 mm/s for 300s",
    severity: "critical",
    status: "open",
    sap_notification_id: "QM-DRAFT-8041",
    owner: "Ravi Kumar",
    created_at: "2026-12-27T05:46:00.000Z",
  },
  {
    id: "INC-2039",
    asset_id: "ROB-07",
    title: "Axis-3 torque drift approaching upper control band",
    severity: "medium",
    status: "acknowledged",
    sap_notification_id: "QM-8038",
    owner: "Meena S.",
    created_at: "2026-12-27T03:00:00.000Z",
  },
];

export const DEMO_GATEWAYS: EdgeGateway[] = [
  {
    id: "gw-chn-01",
    name: "Chennai Line-B Edge Box",
    site: "Chennai Stamping Plant",
    status: "online",
    ip_address: "10.24.12.14",
    firmware: "kriyant-edge/2.4.1",
    uptime_pct: 99.94,
    connectors_active: 6,
    last_sync_at: "2026-12-27T05:59:52.000Z",
    buffer: {
      engine: "SQLite WAL",
      buffered_rows: 14,
      max_rows: 250000,
      disk_mb: 18.2,
      outage_simulated: false,
    },
  },
  {
    id: "gw-pnq-01",
    name: "Pune Process Edge Box",
    site: "Pune Thermal Facility",
    status: "buffered",
    ip_address: "10.31.8.22",
    firmware: "kriyant-edge/2.4.1",
    uptime_pct: 99.71,
    connectors_active: 4,
    last_sync_at: "2026-12-27T05:59:18.000Z",
    buffer: {
      engine: "SQLite WAL",
      buffered_rows: 342,
      max_rows: 250000,
      disk_mb: 24.8,
      outage_simulated: false,
    },
  },
];

export const DEMO_CONNECTORS: UniversalConnector[] = [
  { id: "conn-01", gateway_id: "gw-chn-01", name: "Line-B Press PLC (Sim)", protocol: "modbus_tcp", endpoint: "tcp://127.0.0.1:5020", status: "connected", poll_interval_ms: 1000, signals_mapped: 18, mode: "live", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-02", gateway_id: "gw-chn-01", name: "Weld Cell OPC UA", protocol: "opc_ua", endpoint: "opc.tcp://10.24.12.41:4840", status: "simulated", poll_interval_ms: 1500, signals_mapped: 24, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-03", gateway_id: "gw-chn-01", name: "CNC-04 MTConnect Agent", protocol: "mtconnect", endpoint: "http://10.24.12.52:5000", status: "simulated", poll_interval_ms: 2000, signals_mapped: 12, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-04", gateway_id: "gw-chn-01", name: "Conveyor S7-1500", protocol: "s7", endpoint: "s7://10.24.12.60:102/rack0/slot1", status: "simulated", poll_interval_ms: 1000, signals_mapped: 9, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-05", gateway_id: "gw-chn-01", name: "Loom RS-485 Fieldbus", protocol: "modbus_rtu", endpoint: "serial:///dev/ttyUSB0@9600", status: "simulated", poll_interval_ms: 2500, signals_mapped: 6, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-06", gateway_id: "gw-pnq-01", name: "Plant MQTT Broker", protocol: "mqtt", endpoint: "mqtt://10.31.8.10:1883/kriyant/#", status: "connected", poll_interval_ms: 500, signals_mapped: 31, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-07", gateway_id: "gw-pnq-01", name: "Ignition SCADA Feed", protocol: "scada_opcua", endpoint: "opc.tcp://10.31.8.15:4841", status: "simulated", poll_interval_ms: 2000, signals_mapped: 40, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-08", gateway_id: "gw-pnq-01", name: "Turbine IoT Gateway", protocol: "iot_gateway", endpoint: "https://edge-hub.local:8443/v1", status: "simulated", poll_interval_ms: 3000, signals_mapped: 14, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-09", gateway_id: "gw-chn-01", name: "Historian SQL / REST", protocol: "csv_sql_rest", endpoint: "https://historian.internal/api/tags", status: "simulated", poll_interval_ms: 10000, signals_mapped: 22, mode: "simulated", last_poll_at: "2026-12-27T05:59:55.000Z" },
  { id: "conn-10", gateway_id: "gw-chn-01", name: "SAP S/4HANA OData", protocol: "sap_api", endpoint: "http://127.0.0.1:8010/sap/opu/odata/sap", status: "connected", poll_interval_ms: 15000, signals_mapped: 11, mode: "live", last_poll_at: "2026-12-27T05:59:55.000Z" },
];

export const DEMO_ROLES: RoleRecord[] = [
  {
    id: "org_admin",
    name: "Organisation Admin",
    description: "Tenant onboarding, role matrix, approval policies, and audit visibility.",
    permissions: [...ALL_PERMISSIONS],
    is_system: true,
  },
  {
    id: "engineer",
    name: "Reliability Engineer",
    description: "Approves operating limits, validates Industry Adaptation schemas, manages connectors.",
    permissions: ["connectors.manage", "twins.read", "twins.limits.approve", "workflows.draft", "audit.read", "terminal.ops_cli"],
  },
  {
    id: "supervisor",
    name: "Shift Supervisor",
    description: "Approves workflows (no self-approval), owns handovers and escalations.",
    permissions: ["twins.read", "workflows.approve", "incidents.ack", "incidents.resolve", "handovers.publish", "inventory.sap_draft", "audit.read"],
  },
  {
    id: "technician",
    name: "Maintenance Technician",
    description: "Executes repairs, checks SAP spare stock, logs Experience Twin lessons.",
    permissions: ["twins.read", "incidents.ack", "incidents.resolve", "inventory.sap_draft"],
  },
  {
    id: "operator",
    name: "Line Operator",
    description: "Read-only twin monitoring and multilingual voice rule drafting.",
    permissions: ["twins.read", "workflows.draft", "incidents.ack"],
  },
];

export const DEMO_POLICIES: ApprovalPolicy[] = [
  {
    id: "pol-wf-activate",
    name: "Workflow Activation Gate",
    resource: "enterprise_workflows",
    required_roles: ["supervisor", "org_admin"],
    min_approvers: 1,
    no_self_approval: true,
    enabled: true,
    description: "Requires replay pass and independent human approval before live monitoring.",
  },
  {
    id: "pol-limit-change",
    name: "Operating Limit Sign-Off",
    resource: "machine_limits",
    required_roles: ["engineer"],
    min_approvers: 1,
    no_self_approval: true,
    enabled: true,
    description: "AI proposals cannot write operating thresholds without engineer signature.",
  },
  {
    id: "pol-sap-release",
    name: "SAP Maintenance Ticket Release",
    resource: "sap_notifications",
    required_roles: ["supervisor", "technician"],
    min_approvers: 1,
    no_self_approval: false,
    enabled: true,
    description: "Proactive drift creates drafts only; release to SAP OData requires confirmation.",
  },
];

export const DEMO_AUDIT: AuditEntry[] = [
  { id: "aud-101", timestamp: "2026-12-27T05:56:00.000Z", actor: "governance-agent", role: "system", org_id: "org-chennai-auto", action: "policy.block_plc_write", resource: "M-12/spindle", outcome: "blocked", details: "Blocked write attempt; safety invariant plc_write_forbidden enforced." },
  { id: "aud-102", timestamp: "2026-12-27T05:48:00.000Z", actor: "predictive-engine", role: "system", org_id: "org-chennai-auto", action: "sap.draft_created", resource: "QM-DRAFT-8041", outcome: "pending", details: "High-confidence CUSUM bearing drift on M-12 (RUL 18.4h)." },
  { id: "aud-103", timestamp: "2026-12-27T05:24:00.000Z", actor: "shift-lead-a", role: "supervisor", org_id: "org-chennai-auto", action: "workflow.approve", resource: "wf-m12-vib-v3", outcome: "allowed", details: "Approved after 3/3 replay simulation scenarios passed." },
  { id: "aud-104", timestamp: "2026-12-27T04:30:00.000Z", actor: "ananya.eng", role: "engineer", org_id: "org-chennai-auto", action: "limits.approve", resource: "M-12/spindle_vibration", outcome: "allowed", details: "Signed off 7.5 mm/s sustained threshold (300s window)." },
  { id: "aud-105", timestamp: "2026-12-27T03:20:00.000Z", actor: "ravi.tech", role: "technician", org_id: "org-chennai-auto", action: "workflow.self_approve_attempt", resource: "wf-rob07-torque-v1", outcome: "blocked", details: "Denied by ai_cannot_self_approve / no_self_approval policy." },
];

// ── Core Request Helper ──────────────────────────────────────────────────────
function getAuthHeaders(orgId?: string, role?: string): HeadersInit {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (typeof window !== "undefined") {
    const resolvedOrg = orgId || window.localStorage.getItem("kriyant-org-id") || "org-chennai-auto";
    const resolvedRole = role || window.localStorage.getItem("kriyant-dev-role") || "org_admin";
    headers["X-Org-Id"] = resolvedOrg;
    headers["X-Dev-Role"] = resolvedRole;
  }
  return headers;
}

export async function enterpriseFetch<T>(
  path: string,
  init?: RequestInit & { orgId?: string; role?: string }
): Promise<T> {
  const { orgId, role, ...rest } = init || {};
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${ENTERPRISE_API_BASE}${path}`, {
      ...rest,
      credentials: "include",
      headers: {
        ...getAuthHeaders(orgId, role),
        ...(rest.headers || {}),
      },
      cache: "no-store",
      signal: rest.signal || controller.signal,
    });
    if (!res.ok) {
      let msg = `API error (${res.status})`;
      try {
        const body = await res.json();
        if (body?.detail) msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
      } catch {
        // ignore parse failure
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

async function withFallback<T>(
  fn: () => Promise<T>,
  fallback: T
): Promise<ApiResult<T>> {
  try {
    const data = await fn();
    return { data, source: "live" };
  } catch (err) {
    return {
      data: fallback,
      source: "demo",
      error: err instanceof Error ? err.message : "Backend unreachable",
    };
  }
}

// ── Live API Response Normalizers ───────────────────────────────────────────
function safeString(v: unknown, fallback = ""): string {
  if (typeof v === "string") return v;
  if (v == null) return fallback;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

function normalizeGateway(raw: Record<string, unknown>): EdgeGateway {
  const bufObj = (raw.buffer && typeof raw.buffer === "object" ? raw.buffer : null) as Record<string, unknown> | null;
  const bufferedRows = Number(bufObj?.buffered_rows ?? raw.buffer_depth ?? 0) || 0;
  const maxRows = Number(bufObj?.max_rows ?? raw.buffer_capacity ?? 50000) || 50000;
  const outage = Boolean(bufObj?.outage_simulated ?? raw.outage_simulated ?? false);
  const rawStatus = String(raw.status ?? "online").toLowerCase();
  const status: EdgeGateway["status"] =
    rawStatus === "buffered" || rawStatus === "degraded" || rawStatus === "offline"
      ? rawStatus
      : outage || bufferedRows > 0
      ? "buffered"
      : "online";
  return {
    id: String(raw.id ?? "gw-unknown"),
    name: String(raw.name ?? raw.id ?? "Edge Gateway"),
    site: String(raw.site ?? raw.site_id ?? raw.zone ?? "Plant Site"),
    status,
    ip_address: String(raw.ip_address ?? raw.endpoint_url ?? "127.0.0.1:8040"),
    firmware: String(raw.firmware ?? raw.software_version ?? "kriyant-edge/2.4"),
    uptime_pct: Number(raw.uptime_pct ?? 99.9),
    connectors_active: Number(raw.connectors_active ?? 1),
    last_sync_at: String(raw.last_sync_at ?? raw.last_heartbeat_at ?? ""),
    buffer: {
      engine: String(bufObj?.engine ?? "SQLite WAL"),
      buffered_rows: bufferedRows,
      max_rows: maxRows,
      disk_mb: Number(bufObj?.disk_mb ?? Math.max(0.5, bufferedRows * 0.002).toFixed(1)),
      outage_simulated: outage,
    },
  };
}

function normalizeConnector(raw: Record<string, unknown>): UniversalConnector {
  const signalMap = raw.signal_map;
  const mappedCount =
    typeof raw.signals_mapped === "number"
      ? raw.signals_mapped
      : Array.isArray(signalMap)
      ? signalMap.length
      : signalMap && typeof signalMap === "object"
      ? Object.keys(signalMap).length
      : 0;
  const proto = String(raw.protocol ?? "modbus_tcp") as UniversalConnector["protocol"];
  const rawStatus = String(raw.status ?? "simulated").toLowerCase();
  const status: UniversalConnector["status"] =
    rawStatus === "connected" || rawStatus === "simulated" || rawStatus === "degraded" || rawStatus === "disconnected"
      ? rawStatus
      : rawStatus === "online" || rawStatus === "active"
      ? "connected"
      : "simulated";
  return {
    id: String(raw.id ?? "conn"),
    gateway_id: String(raw.gateway_id ?? "gw-01"),
    name: String(raw.name ?? raw.id ?? "Connector"),
    protocol: proto,
    endpoint: String(raw.endpoint ?? ""),
    status,
    poll_interval_ms: Number(raw.poll_interval_ms ?? raw.polling_ms ?? 1000),
    signals_mapped: mappedCount,
    mode: raw.mode === "live" ? "live" : "simulated",
    last_poll_at: String(raw.last_poll_at ?? raw.last_tested_at ?? ""),
  };
}

function normalizeAudit(raw: Record<string, unknown>): AuditEntry {
  const rawOutcome = String(raw.outcome ?? "allowed").toLowerCase();
  const outcome: AuditEntry["outcome"] =
    rawOutcome === "blocked" || rawOutcome === "denied"
      ? "blocked"
      : rawOutcome === "pending"
      ? "pending"
      : "allowed";
  const resType = raw.resource_type ? String(raw.resource_type) : "";
  const resId = raw.resource_id ? String(raw.resource_id) : "";
  const resource = raw.resource ? String(raw.resource) : [resType, resId].filter(Boolean).join("/") || "system";
  return {
    id: String(raw.id ?? `aud-${Math.random().toString(36).slice(2, 8)}`),
    timestamp: String(raw.timestamp ?? raw.created_at ?? ""),
    actor: String(raw.actor ?? "system"),
    role: String(raw.role ?? "system"),
    org_id: String(raw.org_id ?? ""),
    action: String(raw.action ?? "event"),
    resource,
    outcome,
    details: safeString(raw.details, ""),
  };
}

function normalizeRole(raw: Record<string, unknown>): RoleRecord {
  return {
    id: String(raw.id ?? raw.role_key ?? "role"),
    name: String(raw.name ?? raw.display_name ?? raw.role_key ?? "Role"),
    description: String(raw.description ?? ""),
    permissions: Array.isArray(raw.permissions) ? raw.permissions.map(String) : [],
    is_system: Boolean(raw.is_system),
  };
}

function normalizePolicy(raw: Record<string, unknown>): ApprovalPolicy {
  return {
    id: String(raw.id ?? raw.policy_key ?? "policy"),
    name: String(raw.name ?? raw.policy_key ?? "Policy"),
    resource: String(raw.resource ?? raw.resource_type ?? "workflow"),
    required_roles: Array.isArray(raw.required_roles) ? raw.required_roles.map(String) : [],
    min_approvers: Number(raw.min_approvers ?? 1),
    no_self_approval: Boolean(raw.no_self_approval ?? raw.prevent_self_approval ?? true),
    enabled: Boolean(raw.enabled ?? true),
    description: String(raw.description ?? "Requires policy approval before activation."),
  };
}

function normalizeOrg(raw: Record<string, unknown>): OrganisationRecord {
  return {
    id: String(raw.id ?? "org-default"),
    name: String(raw.name ?? raw.id ?? "Organisation"),
    industry: String(raw.industry ?? "automotive"),
    plant_count: Number(raw.plant_count ?? 1),
    asset_count: Number(raw.asset_count ?? 0),
    timezone: String(raw.timezone ?? "Asia/Kolkata"),
    mode: String(raw.mode ?? raw.operating_mode ?? "local_dev"),
    default_language: String(raw.default_language ?? "en-IN"),
  };
}

function normalizeMachine(raw: Record<string, unknown>): MachineSummary {
  const forecasts = Array.isArray(raw.forecasts) ? (raw.forecasts as Array<Record<string, unknown>>) : [];
  const fc = forecasts[0];
  const props = (raw.properties && typeof raw.properties === "object" ? raw.properties : {}) as Record<string, unknown>;
  const health = Number(raw.health_score ?? fc?.health_score ?? 88);
  const rul = Number(raw.rul_hours ?? fc?.rul_hours ?? 240);
  const rawStatus = String(raw.status ?? fc?.severity ?? (health < 65 ? "critical" : health < 82 ? "warning" : "healthy")).toLowerCase();
  const status: MachineSummary["status"] =
    rawStatus === "critical" || rawStatus === "crit" || rawStatus === "fault"
      ? "critical"
      : rawStatus === "warning" || rawStatus === "warn" || rawStatus === "degraded"
      ? "warning"
      : "healthy";
  return {
    id: String(raw.id ?? raw.code ?? "asset"),
    code: String(raw.code ?? props.asset_code ?? raw.id ?? "ASSET"),
    name: String(raw.name ?? raw.label ?? raw.id ?? "Asset"),
    archetype: String(raw.archetype ?? props.archetype ?? "press"),
    site: String(raw.site ?? raw.site_id ?? "Site 1"),
    line: String(raw.line ?? raw.line_id ?? "Line A"),
    status,
    health_score: Math.round(health),
    rul_hours: Number(rul.toFixed(1)),
    rul_confidence_low: fc?.rul_low_hours != null ? Number(fc.rul_low_hours) : undefined,
    rul_confidence_high: fc?.rul_high_hours != null ? Number(fc.rul_high_hours) : undefined,
    primary_signal: String(raw.primary_signal ?? fc?.signal_name ?? "vibration"),
    primary_value: Number(raw.primary_value ?? props.last_value ?? 0),
    primary_unit: String(raw.primary_unit ?? ""),
    connector_protocol: String(raw.connector_protocol ?? props.protocol ?? "modbus_tcp"),
  };
}

function normalizePrediction(raw: Record<string, unknown>): PredictionAlert {
  const sevRaw = String(raw.severity ?? "warn").toLowerCase();
  const severity: PredictionAlert["severity"] =
    sevRaw === "critical" || sevRaw === "crit" ? "crit" : sevRaw === "info" || sevRaw === "ok" ? "info" : "warn";
  const signal = String(raw.signal ?? raw.signal_name ?? "telemetry");
  const rul = Number(raw.rul_hours ?? 0);
  const health = Number(raw.health_score ?? 80);
  return {
    id: String(raw.id ?? `${raw.asset_id}-${signal}`),
    asset_id: String(raw.asset_id ?? "asset"),
    asset_name: String(raw.asset_name ?? raw.asset_id ?? "Asset"),
    signal,
    detector: String(raw.detector ?? raw.estimator ?? "CUSUM").toUpperCase() as PredictionAlert["detector"],
    severity,
    health_score: Math.round(health),
    rul_hours: Number(rul.toFixed(1)),
    summary: String(
      raw.summary ??
        `${signal} health ${Math.round(health)}% · estimated RUL ${rul.toFixed(1)}h (${String(raw.excursion_state ?? "monitoring")}).`
    ),
    sap_draft_id: raw.sap_draft_id ? String(raw.sap_draft_id) : raw.draft_sap_notification_id ? String(raw.draft_sap_notification_id) : undefined,
    detected_at: String(raw.detected_at ?? raw.updated_at ?? ""),
  };
}

function normalizeIncident(raw: Record<string, unknown>): IncidentSummary {
  const sevRaw = String(raw.severity ?? "medium").toLowerCase();
  const severity: IncidentSummary["severity"] =
    sevRaw === "critical" || sevRaw === "high" || sevRaw === "medium" || sevRaw === "low" ? sevRaw : "medium";
  const stRaw = String(raw.status ?? "open").toLowerCase();
  const status: IncidentSummary["status"] =
    stRaw === "resolved" || stRaw === "closed" ? "resolved" : stRaw === "acknowledged" || stRaw === "ack" ? "acknowledged" : "open";
  return {
    id: String(raw.id ?? "INC"),
    asset_id: String(raw.asset_id ?? ""),
    title: String(raw.title ?? raw.description ?? "Incident"),
    severity,
    status,
    sap_notification_id: raw.sap_notification_id ? String(raw.sap_notification_id) : undefined,
    owner: raw.owner ? String(raw.owner) : raw.assigned_to ? String(raw.assigned_to) : undefined,
    created_at: String(raw.created_at ?? ""),
  };
}

function normalizeHandover(raw: Record<string, unknown>): HandoverBrief {
  const incIds = Array.isArray(raw.incident_ids) ? raw.incident_ids : [];
  return {
    id: String(raw.id ?? "HO"),
    from_shift: String(raw.from_shift ?? "Shift A"),
    to_shift: String(raw.to_shift ?? "Shift B"),
    language: String(raw.language ?? raw.language_code ?? "en-IN"),
    summary: String(raw.summary ?? ""),
    unresolved_count: typeof raw.unresolved_count === "number" ? raw.unresolved_count : incIds.length,
    created_at: String(raw.created_at ?? ""),
  };
}

function normalizeHierarchy(res: Record<string, unknown>, orgId?: string): HierarchyNode[] {
  if (Array.isArray(res.tree) && res.tree.length > 0) return res.tree as HierarchyNode[];
  if (Array.isArray(res.nodes) && res.nodes.length > 0) return res.nodes as HierarchyNode[];
  const org = (res.organisation && typeof res.organisation === "object" ? res.organisation : null) as Record<string, unknown> | null;
  if (!org) return DEMO_HIERARCHY;
  const resolvedOrgId = String(org.id ?? orgId ?? "org");
  const depts = Array.isArray(res.departments) ? (res.departments as Array<Record<string, unknown>>) : [];
  const lines = Array.isArray(res.lines) ? (res.lines as Array<Record<string, unknown>>) : [];
  const ws = Array.isArray(res.workstations) ? (res.workstations as Array<Record<string, unknown>>) : [];
  const whs = Array.isArray(res.warehouses) ? (res.warehouses as Array<Record<string, unknown>>) : [];
  const assets = Array.isArray(res.assets) ? (res.assets as Array<Record<string, unknown>>) : [];

  const children: HierarchyNode[] = [];
  if (depts.length) {
    for (const d of depts) {
      const deptId = String(d.id ?? "dept");
      const deptWs = ws
        .filter((w) => !w.department_id || String(w.department_id) === deptId)
        .map((w): HierarchyNode => ({
          id: String(w.id),
          org_id: resolvedOrgId,
          parent_id: deptId,
          node_type: "workstation",
          name: String(w.name ?? w.id),
          code: String(w.id).slice(0, 10).toUpperCase(),
          status: "ok",
        }));
      children.push({
        id: deptId,
        org_id: resolvedOrgId,
        parent_id: resolvedOrgId,
        node_type: "department",
        name: String(d.name ?? deptId),
        code: String(d.code ?? deptId).toUpperCase(),
        status: "ok",
        children: deptWs,
      });
    }
  }
  if (lines.length) {
    children.push({
      id: `${resolvedOrgId}-lines`,
      org_id: resolvedOrgId,
      parent_id: resolvedOrgId,
      node_type: "factory",
      name: "Production Lines",
      code: "LINES",
      status: "ok",
      children: lines.map((l): HierarchyNode => ({
        id: String(l.id),
        org_id: resolvedOrgId,
        parent_id: `${resolvedOrgId}-lines`,
        node_type: "line",
        name: String(l.label ?? l.name ?? l.id),
        code: String(l.id).toUpperCase(),
        status: "ok",
        children: assets
          .filter((a) => String(a.line_id ?? "") === String(l.id) || lines.length === 1)
          .map((a): HierarchyNode => ({
            id: String(a.id),
            org_id: resolvedOrgId,
            parent_id: String(l.id),
            node_type: "asset",
            name: String(a.label ?? a.name ?? a.id),
            code: String(a.id).toUpperCase(),
            status: "ok",
          })),
      })),
    });
  }
  for (const h of whs) {
    children.push({
      id: String(h.id),
      org_id: resolvedOrgId,
      parent_id: resolvedOrgId,
      node_type: "warehouse",
      name: String(h.name ?? h.id),
      code: String(h.code ?? h.sap_plant_code ?? "WH").toUpperCase(),
      status: "ok",
    });
  }
  if (!lines.length && assets.length) {
    for (const a of assets) {
      children.push({
        id: String(a.id),
        org_id: resolvedOrgId,
        parent_id: resolvedOrgId,
        node_type: "asset",
        name: String(a.label ?? a.name ?? a.id),
        code: String(a.id).toUpperCase(),
        status: "ok",
      });
    }
  }
  return [
    {
      id: resolvedOrgId,
      org_id: resolvedOrgId,
      parent_id: null,
      node_type: "org",
      name: String(org.name ?? resolvedOrgId),
      code: resolvedOrgId.toUpperCase(),
      industry: String(org.industry ?? "automotive"),
      status: "ok",
      children,
    },
  ];
}

// ── Typed Endpoint Methods ───────────────────────────────────────────────────
export const enterpriseApi = {
  getSession: (orgId?: string, role?: string) =>
    withFallback<SessionInfo>(
      () => enterpriseFetch<SessionInfo>("/v1/enterprise/session", { orgId, role }),
      {
        mode: "local_dev",
        user_id: "local-dev-user",
        display_name: "Local Workspace",
        role: role || "org_admin",
        org_id: orgId || "org-chennai-auto",
        permissions: [...ALL_PERMISSIONS],
        safety_invariants: {
          ai_cannot_self_approve: true,
          ai_cannot_invent_limits: true,
          plc_write_forbidden: true,
        },
        auth_provider: "local_open",
        services: {
          core_api: "offline",
          edge_gateway: "warn",
          agent_service: "warn",
          sap_odata: "warn",
          simulator: "warn",
        },
      }
    ),

  getOrgs: () =>
    withFallback<OrganisationRecord[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { organisations?: Array<Record<string, unknown>> }>("/v1/enterprise/orgs");
        const list = Array.isArray(res) ? res : res.organisations ?? [];
        return list.length ? list.map(normalizeOrg) : DEMO_ORGS;
      },
      DEMO_ORGS
    ),

  onboardOrg: (payload: Record<string, unknown>) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/orgs/onboard", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getHierarchy: (orgId?: string) =>
    withFallback<HierarchyNode[]>(
      async () => {
        const res = await enterpriseFetch<HierarchyNode[] | Record<string, unknown>>(
          "/v1/enterprise/hierarchy",
          { orgId }
        );
        if (Array.isArray(res)) return res;
        return normalizeHierarchy(res, orgId);
      },
      DEMO_HIERARCHY
    ),

  createHierarchyNode: (payload: Partial<HierarchyNode>) =>
    enterpriseFetch<HierarchyNode>("/v1/enterprise/hierarchy/nodes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getMachines: () =>
    withFallback<MachineSummary[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { machines?: Array<Record<string, unknown>> }>("/v1/enterprise/twins/machines");
        const list = Array.isArray(res) ? res : res.machines ?? [];
        return list.length ? list.map(normalizeMachine) : DEMO_MACHINES;
      },
      DEMO_MACHINES
    ),

  getPredictions: () =>
    withFallback<PredictionAlert[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { predictions?: Array<Record<string, unknown>>; alerts?: Array<Record<string, unknown>> }>(
          "/v1/enterprise/intelligence/predictions"
        );
        const list = Array.isArray(res) ? res : res.predictions ?? res.alerts ?? [];
        return list.length ? list.map(normalizePrediction) : DEMO_PREDICTIONS;
      },
      DEMO_PREDICTIONS
    ),

  getIncidents: () =>
    withFallback<IncidentSummary[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { incidents?: Array<Record<string, unknown>> }>("/v1/enterprise/incidents");
        const list = Array.isArray(res) ? res : res.incidents ?? [];
        return list.length ? list.map(normalizeIncident) : DEMO_INCIDENTS;
      },
      DEMO_INCIDENTS
    ),

  getHandovers: () =>
    withFallback<HandoverBrief[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { handovers?: Array<Record<string, unknown>> }>("/v1/enterprise/handovers");
        const list = Array.isArray(res) ? res : res.handovers ?? [];
        return list.map(normalizeHandover);
      },
      [
        {
          id: "HO-142",
          from_shift: "Shift A (06:00–14:00)",
          to_shift: "Shift B (14:00–22:00)",
          language: "ta-IN",
          summary: "M-12 bearing drift escalated (RUL 18.4h). Draft QM-DRAFT-8041 awaits supervisor release. ROB-07 torque monitored.",
          unresolved_count: 2,
          created_at: "2026-12-27T05:20:00.000Z",
        },
      ]
    ),

  getGateways: () =>
    withFallback<EdgeGateway[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { gateways?: Array<Record<string, unknown>> }>("/v1/enterprise/gateways");
        const list = Array.isArray(res) ? res : res.gateways ?? [];
        return list.length ? list.map(normalizeGateway) : DEMO_GATEWAYS;
      },
      DEMO_GATEWAYS
    ),

  getConnectors: () =>
    withFallback<UniversalConnector[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { connectors?: Array<Record<string, unknown>> }>("/v1/enterprise/connectors");
        const list = Array.isArray(res) ? res : res.connectors ?? [];
        return list.length ? list.map(normalizeConnector) : DEMO_CONNECTORS;
      },
      DEMO_CONNECTORS
    ),

  createConnector: (payload: Partial<UniversalConnector>) =>
    enterpriseFetch<UniversalConnector>("/v1/enterprise/connectors", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  testConnector: (id: string) =>
    enterpriseFetch<{ ok: boolean; latency_ms?: number; mode?: string; message?: string }>(
      `/v1/enterprise/connectors/${encodeURIComponent(id)}/test`,
      { method: "POST" }
    ),

  discoverConnector: (id: string) =>
    enterpriseFetch<{ signals?: Array<{ name: string; unit: string; type: string; address?: string }>; discovered_assets?: unknown[]; assets?: unknown[] }>(
      `/v1/enterprise/connectors/${encodeURIComponent(id)}/discover`,
      { method: "POST" }
    ),

  getRoles: () =>
    withFallback<RoleRecord[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { roles?: Array<Record<string, unknown>> }>("/v1/enterprise/governance/roles");
        const list = Array.isArray(res) ? res : res.roles ?? [];
        return list.length ? list.map(normalizeRole) : DEMO_ROLES;
      },
      DEMO_ROLES
    ),

  saveRoles: (roles: RoleRecord[]) =>
    enterpriseFetch<{ ok: boolean }>("/v1/enterprise/governance/roles", {
      method: "PUT",
      body: JSON.stringify({ roles }),
    }),

  getPolicies: () =>
    withFallback<ApprovalPolicy[]>(
      async () => {
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { policies?: Array<Record<string, unknown>> }>("/v1/enterprise/governance/policies");
        const list = Array.isArray(res) ? res : res.policies ?? [];
        return list.length ? list.map(normalizePolicy) : DEMO_POLICIES;
      },
      DEMO_POLICIES
    ),

  savePolicies: (policies: ApprovalPolicy[]) =>
    enterpriseFetch<{ ok: boolean }>("/v1/enterprise/governance/policies", {
      method: "PUT",
      body: JSON.stringify({ policies }),
    }),

  getAudit: (query?: string) =>
    withFallback<AuditEntry[]>(
      async () => {
        const qs = query ? `?q=${encodeURIComponent(query)}` : "";
        const res = await enterpriseFetch<Array<Record<string, unknown>> | { entries?: Array<Record<string, unknown>>; audit?: Array<Record<string, unknown>> }>(
          `/v1/enterprise/audit${qs}`
        );
        const list = Array.isArray(res) ? res : res.entries ?? res.audit ?? [];
        return list.length ? list.map(normalizeAudit) : DEMO_AUDIT;
      },
      DEMO_AUDIT
    ),

  simulatorControl: (payload: { action: string; asset_id?: string; fault?: string; industry?: string }) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/simulator/control", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  voiceCommand: (payload: { text: string; language: string; asset_id?: string }) =>
    withFallback<VoiceCommandResponse>(
      () =>
        enterpriseFetch<VoiceCommandResponse>("/v1/enterprise/ai/voice/command", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      {
        intent: "create_monitoring_workflow",
        provider: "demo_fallback",
        language: payload.language,
        transcript: payload.text,
        readback:
          "Compiled draft rule for M-12 (sustained 5m excursion check). Pending replay simulation and independent supervisor approval — AI cannot self-approve or invent operating limits.",
        workflow_id: "wf-draft-m12",
        requires_approval: true,
        safety_checks: ["ai_cannot_self_approve", "ai_cannot_invent_limits", "plc_write_forbidden"],
      }
    ),
};
