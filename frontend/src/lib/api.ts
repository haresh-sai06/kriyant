const configuredOrigin = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");
export const API_BASE_URL = configuredOrigin === "same-origin"
  ? ""
  : configuredOrigin || "http://localhost:8000";

export interface ApprovedLimitSpec {
  min: number;
  max: number;
  default_approved: number;
  unit: string;
  label?: string;
}

export interface MachineTwin {
  id: string;
  name: string;
  line: string;
  status: string;
  approved_limits: Record<string, ApprovedLimitSpec>;
  allowed_actions: string[];
}

export interface SensorReading {
  id: number;
  metric: string;
  value: number;
  recorded_at: string;
  source: string;
}

export interface ExperienceRecord {
  id: string;
  title: string;
  summary: string;
  author_name: string;
  language_code: string;
  record_type: string;
  consent_granted: boolean;
  reviewed_by: string | null;
  tags: string[];
}

export interface ReplayScenarioResult {
  name: string;
  triggered: boolean;
  expected_trigger: boolean;
  passed: boolean;
  sustained_seconds: number;
  gap_resets: number;
  peak_value: number;
  explanation: string;
}

export interface MonitoringRule {
  id: number;
  rule_code: string;
  version: number;
  machine_id: string;
  author_name: string;
  author_role: string;
  language_code: string;
  raw_transcript: string;
  corrected_transcript: string;
  metric: string | null;
  operator: string;
  threshold: number | null;
  unit: string | null;
  duration_seconds: number | null;
  max_gap_seconds: number;
  actions_json: string[];
  status: string;
  validation_errors_json: string[];
  readback_text: string;
  draft_provider: string;
  replay_passed: boolean;
  replay_summary_json: {
    scenario: string;
    passed: boolean;
    results: ReplayScenarioResult[];
  } | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
}

export interface Citation {
  record_id: string;
  title: string;
  summary: string;
  author_name: string;
  record_type: string;
  reviewed_by: string | null;
  language_code: string;
}

export interface Incident {
  id: number;
  incident_key: string;
  rule_id: number;
  status: string;
  metric: string;
  peak_value: number;
  sustained_seconds: number;
  window_start: string;
  window_end: string;
  evidence_citations: Citation[];
  ticket?: string;
  alert_message: string;
  assigned_shift: string;
  owner_name: string;
  acknowledged_by: string | null;
  created_at: string;
}

export interface DemoTicket {
  id: number;
  ticket_key: string;
  ticket_number: string;
  incident_id: number;
  priority: string;
  title: string;
  description: string;
  evidence: Citation[];
  status: string;
  external_system: string;
  created_at: string;
}

export interface ShiftHandover {
  id: number;
  machine_id: string;
  from_shift: string;
  to_shift: string;
  outgoing_owner: string;
  incoming_owner: string;
  language_code: string;
  unresolved_incident_ids_json: number[];
  grounded_summary: string;
  summary_provider: string;
  summary_model: string;
  spoken_text: string;
  audio_base64: string | null;
  audio_provider: string;
  citations_json: Citation[];
  created_at: string;
}

export interface DurableJob {
  id: number;
  job_type: string;
  status: string;
  attempts: number;
  locked_by: string | null;
  last_error: string | null;
  result: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor: string;
  role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface WorkspacePayload {
  sarvam_mode: string;
  machine: MachineTwin;
  rules: MonitoringRule[];
  readings: SensorReading[];
  experience_records: ExperienceRecord[];
  incidents: Incident[];
  tickets: DemoTicket[];
  handovers: ShiftHandover[];
  jobs: DurableJob[];
  audit_logs: AuditLog[];
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/api/auth/")) {
      window.dispatchEvent(new Event("session-ended"));
    }
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.detail) {
        detail = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail);
      }
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }

  return response.json() as Promise<T>;
}
