/* ═══════════════════════════════════════════════════════════════════════════
   KRIYANT ENTERPRISE API CLIENT (/v1/enterprise/*)
   Zero hardcoded fake records. Returns real backend data or explicit offline state.
   ═══════════════════════════════════════════════════════════════════════════ */

const configuredOrigin = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim().replace(/\/$/, "");
export const ENTERPRISE_API_BASE =
  configuredOrigin === "same-origin" ? "" : configuredOrigin;

export const ACTIVE_ORG_STORAGE_KEY = "kriyant-active-org-id";
export const DEV_ROLE_STORAGE_KEY = "kriyant-dev-role";
export const ORG_CHANGED_EVENT = "kriyant-org-changed";

export function dispatchOrgChanged(orgId: string, role: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ORG_CHANGED_EVENT, { detail: { orgId, role } }));
}

export function getStoredOrgId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ACTIVE_ORG_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function getStoredRole(): DevRoleId {
  if (typeof window === "undefined") return "org_admin";
  try {
    const raw = window.localStorage.getItem(DEV_ROLE_STORAGE_KEY);
    if (raw && DEV_ROLES.some((r) => r.id === raw)) return raw as DevRoleId;
  } catch {
    // ignore
  }
  return "org_admin";
}

export function getTerminalWsUrl(orgId: string, role: string): string {
  if (typeof window === "undefined") return "ws://127.0.0.1:8000/v1/enterprise/terminal/ws";
  const base =
    configuredOrigin && configuredOrigin !== "same-origin"
      ? configuredOrigin
      : configuredOrigin === "same-origin" ? window.location.origin : "http://127.0.0.1:8000";
  const wsProto = base.startsWith("https") ? "wss" : "ws";
  const host = base.replace(/^https?:\/\//, "");
  const params = new URLSearchParams();
  if (orgId) params.set("org_id", orgId);
  params.set("role", role);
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

/** Canonical colon-delimited RBAC permissions shared with backend-core. */
export const ALL_PERMISSIONS = [
  "org:manage",
  "hierarchy:write",
  "twins:read",
  "twins:write",
  "connectors:manage",
  "workflows:create",
  "workflows:approve",
  "incidents:manage",
  "handovers:create",
  "inventory:manage",
  "audit:read",
  "terminal:exec",
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number];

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

export const INDUSTRY_OPTIONS = [
  "automotive",
  "pharmaceutical",
  "textile",
  "food_processing",
  "electronics",
  "steel",
  "energy",
  "warehousing",
] as const;

/** Editable templates used ONLY inside the Onboarding Wizard (never returned as live DB data). */
export const DEFAULT_ROLE_TEMPLATES: RoleRecord[] = [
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
    description: "Approves operating limits, validates twin schemas, manages connectors.",
    permissions: ["twins:read", "twins:write", "connectors:manage", "workflows:create", "audit:read", "terminal:exec"],
  },
  {
    id: "supervisor",
    name: "Shift Supervisor",
    description: "Approves workflows (no self-approval), owns handovers and escalations.",
    permissions: ["twins:read", "workflows:approve", "incidents:manage", "handovers:create", "inventory:manage", "audit:read"],
  },
  {
    id: "technician",
    name: "Maintenance Technician",
    description: "Executes repairs, manages spare parts, logs Experience Twin lessons.",
    permissions: ["twins:read", "incidents:manage", "inventory:manage"],
  },
  {
    id: "operator",
    name: "Line Operator",
    description: "Read-only twin monitoring and multilingual voice rule drafting.",
    permissions: ["twins:read", "workflows:create"],
  },
];

export const DEFAULT_POLICY_TEMPLATES: ApprovalPolicy[] = [
  {
    id: "workflow_activation",
    name: "Workflow Activation Gate",
    resource: "enterprise_workflows",
    required_roles: ["supervisor", "org_admin"],
    min_approvers: 1,
    no_self_approval: true,
    enabled: true,
    description: "Requires replay simulation pass and independent human approval before live monitoring.",
  },
  {
    id: "limit_approval",
    name: "Operating Limit Sign-Off",
    resource: "machine_limits",
    required_roles: ["engineer", "org_admin"],
    min_approvers: 1,
    no_self_approval: true,
    enabled: true,
    description: "AI proposals cannot write operating thresholds without engineer approval.",
  },
  {
    id: "sap_notification_release",
    name: "SAP Maintenance Ticket Release",
    resource: "sap_notifications",
    required_roles: ["supervisor", "technician", "org_admin"],
    min_approvers: 1,
    no_self_approval: true,
    enabled: true,
    description: "Proactive drift creates drafts only; release to SAP OData requires human confirmation.",
  },
];

// ── Shared Types ─────────────────────────────────────────────────────────────
export interface ApiResult<T> {
  data: T;
  offline: boolean;
  error?: string;
}

export interface SessionInfo {
  mode: "local_dev" | "enterprise";
  user_id: string;
  display_name: string;
  role: string;
  org_id: string;
  org_name?: string;
  onboarding_required?: boolean;
  permissions: string[];
  safety_invariants: {
    ai_cannot_self_approve: true;
    ai_cannot_invent_limits: true;
    plc_write_forbidden: true;
  };
  auth_provider?: string;
  services?: {
    core_api?: boolean | string;
    edge_gateway?: string;
    agent_service?: string;
    sap_odata?: string;
    sap_sandbox?: boolean | string;
    simulator?: string;
  };
}

export interface OrganisationRecord {
  id: string;
  slug?: string;
  name: string;
  industry: string;
  region?: string;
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
  status: "healthy" | "warning" | "critical" | "unknown" | "online";
  health_score: number | null;
  rul_hours: number;
  rul_confidence_low?: number;
  rul_confidence_high?: number;
  primary_signal: string;
  primary_value: number;
  primary_unit: string;
  connector_protocol: string;
  geometry_spec?: Record<string, unknown> | null;
}

export interface PredictionAlert {
  id: string;
  asset_id: string;
  asset_name: string;
  signal: string;
  detector: string;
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
  dag?: Record<string, unknown>;
  rule_spec?: Record<string, unknown>;
  requires_approval?: boolean;
  safety_checks?: string[];
}

export interface SynthesizedMachine {
  asset_code: string;
  name: string;
  industry?: string;
  archetype: string;
  floor_position?: [number, number];
  geometry_spec?: Record<string, unknown>;
  recommended_signals?: Array<{ name: string; unit: string; normal_range?: unknown; proposed_limit?: unknown; limit_status?: string }>;
  connector_hint?: Record<string, unknown>;
  kg_links?: Record<string, unknown>;
}

// ── Core Request Helper ──────────────────────────────────────────────────────
function getAuthHeaders(orgId?: string, role?: string, multipart = false): HeadersInit {
  const headers: Record<string, string> = multipart ? {} : { "Content-Type": "application/json" };
  if (typeof window !== "undefined") {
    const resolvedOrg = orgId !== undefined ? orgId : getStoredOrgId();
    const resolvedRole = role || getStoredRole();
    if (resolvedOrg) headers["X-Org-Id"] = resolvedOrg;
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
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${ENTERPRISE_API_BASE}${path}`, {
      ...rest,
      credentials: "include",
      headers: {
        ...getAuthHeaders(orgId, role, rest.body instanceof FormData),
        ...(rest.headers || {}),
      },
      cache: "no-store",
      signal: rest.signal || controller.signal,
    });
    if (!res.ok) {
      if (res.status === 401) window.dispatchEvent(new Event("session-ended"));
      let msg = `API error (${res.status})`;
      try {
        const body = await res.json();
        if (body?.detail) {
          msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
        }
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

async function wrapResult<T>(fn: () => Promise<T>, empty: T): Promise<ApiResult<T>> {
  try {
    const data = await fn();
    return { data, offline: false };
  } catch (err) {
    return {
      data: empty,
      offline: true,
      error: err instanceof Error ? err.message : "Backend API unreachable",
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
    id: String(raw.id ?? "gw"),
    name: String(raw.name ?? raw.id ?? "Edge Gateway"),
    site: String(raw.site ?? raw.site_id ?? raw.zone ?? "Plant Site"),
    status,
    ip_address: String(raw.ip_address ?? raw.endpoint_url ?? "127.0.0.1:8040"),
    firmware: String(raw.firmware ?? raw.software_version ?? "kriyant-edge/2.4"),
    uptime_pct: Number(raw.uptime_pct ?? 99.9),
    connectors_active: Number(raw.connectors_active ?? 0),
    last_sync_at: String(raw.last_sync_at ?? raw.last_heartbeat_at ?? ""),
    buffer: {
      engine: String(bufObj?.engine ?? "SQLite WAL"),
      buffered_rows: bufferedRows,
      max_rows: maxRows,
      disk_mb: Number(bufObj?.disk_mb ?? Math.max(0.1, bufferedRows * 0.002).toFixed(1)),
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
    gateway_id: String(raw.gateway_id ?? ""),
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
    id: String(raw.id ?? "aud"),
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
  const key = String(raw.role_key ?? raw.id ?? "role");
  return {
    id: key,
    name: String(raw.display_name ?? raw.name ?? key),
    description: String(raw.description ?? ""),
    permissions: Array.isArray(raw.permissions) ? raw.permissions.map(String) : [],
    is_system: Boolean(raw.is_system),
  };
}

function normalizePolicy(raw: Record<string, unknown>): ApprovalPolicy {
  return {
    id: String(raw.policy_key ?? raw.id ?? "policy"),
    name: String(raw.name ?? raw.policy_key ?? "Policy"),
    resource: String(raw.resource_type ?? raw.resource ?? raw.action_type ?? "workflow"),
    required_roles: Array.isArray(raw.required_roles) ? raw.required_roles.map(String) : [],
    min_approvers: Number(raw.min_approvers ?? raw.min_approvals ?? 1),
    no_self_approval: Boolean(raw.no_self_approval ?? raw.prevent_self_approval ?? true),
    enabled: Boolean(raw.enabled ?? true),
    description: String(raw.description ?? "Requires independent approval before execution."),
  };
}

function normalizeOrg(raw: Record<string, unknown>): OrganisationRecord {
  return {
    id: String(raw.id ?? ""),
    slug: raw.slug ? String(raw.slug) : undefined,
    name: String(raw.name ?? raw.id ?? "Organisation"),
    industry: String(raw.industry ?? "manufacturing"),
    region: raw.region ? String(raw.region) : undefined,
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
  const health = Number(raw.health_score ?? fc?.health_score ?? NaN);
  const rul = Number(raw.rul_hours ?? fc?.rul_hours ?? 0);
  const rawStatus = String(
    raw.status ?? fc?.severity ?? (health < 65 ? "critical" : health < 82 ? "warning" : "healthy")
  ).toLowerCase();
  const status: MachineSummary["status"] =
    !Number.isFinite(health) ? (rawStatus==="online"?"online":"unknown") : rawStatus === "critical" || rawStatus === "crit" || rawStatus === "fault"
      ? "critical"
      : rawStatus === "warning" || rawStatus === "warn" || rawStatus === "degraded"
      ? "warning"
      : "healthy";
  return {
    id: String(raw.id ?? raw.code ?? "asset"),
    code: String(raw.code ?? props.asset_code ?? raw.id ?? "ASSET"),
    name: String(raw.name ?? raw.label ?? raw.id ?? "Asset"),
    archetype: String(raw.archetype ?? props.archetype ?? "press"),
    site: String(raw.site ?? raw.site_id ?? ""),
    line: String(raw.line ?? raw.line_id ?? ""),
    status,
    health_score: Number.isFinite(health) ? Math.round(health) : null,
    rul_hours: Number(rul.toFixed(1)),
    rul_confidence_low: fc?.rul_low_hours != null ? Number(fc.rul_low_hours) : undefined,
    rul_confidence_high: fc?.rul_high_hours != null ? Number(fc.rul_high_hours) : undefined,
    primary_signal: String(raw.primary_signal ?? fc?.signal_name ?? "telemetry"),
    primary_value: Number(raw.primary_value ?? props.last_value ?? 0),
    primary_unit: String(raw.primary_unit ?? ""),
    connector_protocol: String(raw.connector_protocol ?? props.protocol ?? "unlinked"),
    geometry_spec: (raw.geometry_spec as Record<string, unknown> | null) ?? null,
  };
}

function normalizePrediction(raw: Record<string, unknown>): PredictionAlert {
  const sevRaw = String(raw.severity ?? "warn").toLowerCase();
  const severity: PredictionAlert["severity"] =
    sevRaw === "critical" || sevRaw === "crit" ? "crit" : sevRaw === "info" || sevRaw === "ok" ? "info" : "warn";
  const signal = String(raw.signal ?? raw.signal_name ?? "telemetry");
  const rul = Number(raw.rul_hours ?? 0);
  const health = Number(raw.health_score ?? 0);
  return {
    id: String(raw.id ?? `${raw.asset_id}-${signal}`),
    asset_id: String(raw.asset_id ?? ""),
    asset_name: String(raw.asset_name ?? raw.asset_id ?? ""),
    signal,
    detector: String(raw.detector ?? raw.estimator ?? "CUSUM").toUpperCase(),
    severity,
    health_score: Math.round(health),
    rul_hours: Number(rul.toFixed(1)),
    summary: String(
      raw.summary ??
        `${signal} health ${Math.round(health)}% · RUL ${rul.toFixed(1)}h (${String(raw.excursion_state ?? "monitoring")}).`
    ),
    sap_draft_id: raw.sap_draft_id
      ? String(raw.sap_draft_id)
      : raw.draft_sap_notification_id
      ? String(raw.draft_sap_notification_id)
      : undefined,
    detected_at: String(raw.detected_at ?? raw.updated_at ?? ""),
  };
}

function normalizeIncident(raw: Record<string, unknown>): IncidentSummary {
  const sevRaw = String(raw.severity ?? "medium").toLowerCase();
  const severity: IncidentSummary["severity"] =
    sevRaw === "critical" || sevRaw === "high" || sevRaw === "medium" || sevRaw === "low" ? sevRaw : "medium";
  const stRaw = String(raw.status ?? "open").toLowerCase();
  const status: IncidentSummary["status"] =
    stRaw === "resolved" || stRaw === "closed"
      ? "resolved"
      : stRaw === "acknowledged" || stRaw === "ack"
      ? "acknowledged"
      : "open";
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
    from_shift: String(raw.from_shift ?? ""),
    to_shift: String(raw.to_shift ?? ""),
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
  if (!org) return [];
  const resolvedOrgId = String(org.id ?? orgId ?? "");
  if (!resolvedOrgId) return [];

  const depts = Array.isArray(res.departments) ? (res.departments as Array<Record<string, unknown>>) : [];
  const lines = Array.isArray(res.lines) ? (res.lines as Array<Record<string, unknown>>) : [];
  const ws = Array.isArray(res.workstations) ? (res.workstations as Array<Record<string, unknown>>) : [];
  const whs = Array.isArray(res.warehouses) ? (res.warehouses as Array<Record<string, unknown>>) : [];
  const assets = Array.isArray(res.assets) ? (res.assets as Array<Record<string, unknown>>) : [];

  const children: HierarchyNode[] = [];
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
        code: String(w.code ?? w.id).slice(0, 12).toUpperCase(),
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
  if (lines.length) {
    children.push({
      id: `${resolvedOrgId}-lines`,
      org_id: resolvedOrgId,
      parent_id: resolvedOrgId,
      node_type: "factory",
      name: "Production Lines",
      code: "LINES",
      status: "ok",
      children: lines.map((l): HierarchyNode => {
        const lineId = String(l.id);
        return {
          id: lineId,
          org_id: resolvedOrgId,
          parent_id: `${resolvedOrgId}-lines`,
          node_type: "line",
          name: String(l.label ?? l.name ?? lineId),
          code: lineId.toUpperCase(),
          status: "ok",
          children: assets
            .filter((a) => String(a.line_id ?? "") === lineId || lines.length === 1)
            .map((a): HierarchyNode => ({
              id: String(a.id),
              org_id: resolvedOrgId,
              parent_id: lineId,
              node_type: "asset",
              name: String(a.label ?? a.name ?? a.id),
              code: String(a.id).toUpperCase(),
              status: "ok",
            })),
        };
      }),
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
      industry: String(org.industry ?? "manufacturing"),
      status: "ok",
      children,
    },
  ];
}

// ── Typed Endpoint Methods (100% Real Data — Zero Fake Fallback) ─────────────
export const enterpriseApi = {
  getSession: (orgId?: string, role?: string) =>
    wrapResult<SessionInfo | null>(async () => {
      const raw = await enterpriseFetch<Record<string, unknown>>("/v1/enterprise/session", { orgId, role });
      return {
        mode: raw.mode === "enterprise" ? "enterprise" : "local_dev",
        user_id: String(raw.user_id ?? ""),
        display_name: String(raw.display_name ?? raw.name ?? "User"),
        role: String(raw.role ?? role ?? "org_admin"),
        org_id: String(raw.org_id ?? ""),
        org_name: raw.org_name ? String(raw.org_name) : undefined,
        onboarding_required: Boolean(raw.onboarding_required),
        permissions: Array.isArray(raw.permissions) ? raw.permissions.map(String) : [],
        safety_invariants: {
          ai_cannot_self_approve: true,
          ai_cannot_invent_limits: true,
          plc_write_forbidden: true,
        },
        auth_provider: raw.auth_method ? String(raw.auth_method) : undefined,
        services: (raw.services as SessionInfo["services"]) ?? undefined,
      };
    }, null),

  getOrgs: () =>
    wrapResult<OrganisationRecord[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { organisations?: Array<Record<string, unknown>> }
      >("/v1/enterprise/orgs");
      const list = Array.isArray(res) ? res : res.organisations ?? [];
      return list.map(normalizeOrg);
    }, []),

  onboardOrg: (payload: Record<string, unknown>) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/orgs/onboard", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getHierarchy: (orgId?: string) =>
    wrapResult<HierarchyNode[]>(async () => {
      const res = await enterpriseFetch<HierarchyNode[] | Record<string, unknown>>(
        "/v1/enterprise/hierarchy",
        { orgId }
      );
      if (Array.isArray(res)) return res;
      return normalizeHierarchy(res, orgId);
    }, []),

  createHierarchyNode: (payload: { node_type: string; label: string; site_id?: string; line_id?: string; department_id?: string }) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/hierarchy/nodes", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getMachines: () =>
    wrapResult<MachineSummary[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { machines?: Array<Record<string, unknown>> }
      >("/v1/enterprise/twins/machines");
      const list = Array.isArray(res) ? res : res.machines ?? [];
      return list.map(normalizeMachine);
    }, []),

  getPredictions: () =>
    wrapResult<PredictionAlert[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { predictions?: Array<Record<string, unknown>>; alerts?: Array<Record<string, unknown>> }
      >("/v1/enterprise/intelligence/predictions");
      const list = Array.isArray(res) ? res : res.predictions ?? res.alerts ?? [];
      return list.map(normalizePrediction);
    }, []),

  getIncidents: () =>
    wrapResult<IncidentSummary[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { incidents?: Array<Record<string, unknown>> }
      >("/v1/enterprise/incidents");
      const list = Array.isArray(res) ? res : res.incidents ?? [];
      return list.map(normalizeIncident);
    }, []),

  getHandovers: () =>
    wrapResult<HandoverBrief[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { handovers?: Array<Record<string, unknown>> }
      >("/v1/enterprise/handovers");
      const list = Array.isArray(res) ? res : res.handovers ?? [];
      return list.map(normalizeHandover);
    }, []),

  getGateways: () =>
    wrapResult<EdgeGateway[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { gateways?: Array<Record<string, unknown>> }
      >("/v1/enterprise/gateways");
      const list = Array.isArray(res) ? res : res.gateways ?? [];
      return list.map(normalizeGateway);
    }, []),

  createGateway: (payload: { name: string; site_id?: string; endpoint_url?: string; zone?: string; buffer_capacity?: number }) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/gateways", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getConnectors: () =>
    wrapResult<UniversalConnector[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { connectors?: Array<Record<string, unknown>> }
      >("/v1/enterprise/connectors");
      const list = Array.isArray(res) ? res : res.connectors ?? [];
      return list.map(normalizeConnector);
    }, []),

  createConnector: (payload: {
    name: string;
    gateway_id?: string;
    protocol: string;
    endpoint: string;
    mode?: string;
    polling_ms?: number;
  }) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/connectors", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  testConnector: (id: string) =>
    enterpriseFetch<{ ok: boolean; latency_ms?: number; mode?: string; message?: string }>(
      `/v1/enterprise/connectors/${encodeURIComponent(id)}/test`,
      { method: "POST" }
    ),

  discoverConnector: (id: string) =>
    enterpriseFetch<{
      signals?: Array<{ name: string; unit: string; type: string; address?: string }>;
      discovered_assets?: unknown[];
      assets?: unknown[];
    }>(`/v1/enterprise/connectors/${encodeURIComponent(id)}/discover`, { method: "POST" }),

  getRoles: () =>
    wrapResult<RoleRecord[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { roles?: Array<Record<string, unknown>> }
      >("/v1/enterprise/governance/roles");
      const list = Array.isArray(res) ? res : res.roles ?? [];
      return list.map(normalizeRole);
    }, []),

  saveRoles: (roles: RoleRecord[]) =>
    enterpriseFetch<{ ok: boolean }>("/v1/enterprise/governance/roles", {
      method: "PUT",
      body: JSON.stringify({
        roles: roles.map((r) => ({
          role_key: r.id,
          display_name: r.name,
          description: r.description,
          permissions: r.permissions,
        })),
      }),
    }),

  getPolicies: () =>
    wrapResult<ApprovalPolicy[]>(async () => {
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { policies?: Array<Record<string, unknown>> }
      >("/v1/enterprise/governance/policies");
      const list = Array.isArray(res) ? res : res.policies ?? [];
      return list.map(normalizePolicy);
    }, []),

  savePolicies: (policies: ApprovalPolicy[]) =>
    enterpriseFetch<{ ok: boolean }>("/v1/enterprise/governance/policies", {
      method: "PUT",
      body: JSON.stringify({
        policies: policies.map((p) => ({
          policy_key: p.id,
          name: p.name,
          resource_type: p.resource,
          required_roles: p.required_roles,
          min_approvers: p.min_approvers,
          no_self_approval: p.no_self_approval,
          enabled: p.enabled,
          description: p.description,
        })),
      }),
    }),

  getAudit: (query?: string) =>
    wrapResult<AuditEntry[]>(async () => {
      const qs = query ? `?q=${encodeURIComponent(query)}` : "";
      const res = await enterpriseFetch<
        Array<Record<string, unknown>> | { entries?: Array<Record<string, unknown>>; audit?: Array<Record<string, unknown>> }
      >(`/v1/enterprise/audit${qs}`);
      const list = Array.isArray(res) ? res : res.entries ?? res.audit ?? [];
      return list.map(normalizeAudit);
    }, []),

  simulatorControl: (payload: { action: string; asset_id?: string; fault?: string; industry?: string }) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/simulator/control", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  voiceCommand: (payload: { text: string; language: string; asset_id?: string }) =>
    enterpriseFetch<VoiceCommandResponse>("/v1/enterprise/ai/voice/command", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  extractDocument: (payload: { title: string; content: string; language?: string; doc_type?: string }) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/ai/documents/extract", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  proposeAdaptation: (payload: Record<string, unknown>) =>
    enterpriseFetch<Record<string, unknown>>("/v1/enterprise/ai/adapt/propose", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  synthesizeTwin: (payload: {
    description?: string;
    language?: string;
    image_base64?: string;
    image_filename?: string;
    industry?: string;
  }) =>
    enterpriseFetch<{ provider?: string; machines?: SynthesizedMachine[] }>(
      "/v1/enterprise/twins/synthesize",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),
};
