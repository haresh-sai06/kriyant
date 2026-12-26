import { API_BASE_URL } from "./api";

/** Demo subjects accepted by Authorization: Bearer or X-Demo-User. */
export const PERSONAS = [
  { subject: "meena", label: "Meena", role: "operator", site: "Site 1" },
  { subject: "ravi", label: "Ravi", role: "technician", site: "Site 1" },
  { subject: "shift-lead-a", label: "Shift Lead A", role: "supervisor", site: "Site 1" },
  { subject: "shift-lead-b", label: "Shift Lead B", role: "supervisor", site: "Site 1", incoming: true },
  { subject: "site2-user", label: "Site 2 User", role: "supervisor", site: "Site 2" },
] as const;

export type PersonaSubject = (typeof PERSONAS)[number]["subject"];
export type Persona = (typeof PERSONAS)[number];

export const PERSONA_STORAGE_KEY = "kriyant-demo-user";

export function personaBySubject(subject: string | null | undefined): Persona {
  return PERSONAS.find((item) => item.subject === subject) ?? PERSONAS[0];
}

let accountSubject: string | undefined;
export function bindAccountSubject(subject?: string) {
  accountSubject = subject;
}

export function readStoredPersona(): Persona {
  if (accountSubject) return personaBySubject(accountSubject);
  if (typeof window === "undefined") return PERSONAS[0];
  try {
    return personaBySubject(localStorage.getItem(PERSONA_STORAGE_KEY));
  } catch {
    return PERSONAS[0];
  }
}

export function storePersona(subject: PersonaSubject) {
  try {
    localStorage.setItem(PERSONA_STORAGE_KEY, subject);
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new CustomEvent("kriyant-persona", { detail: subject }));
}

export type SourceStatus = "unavailable" | "ok" | string;

export interface InventoryEvidence {
  source: string;
  status: SourceStatus;
  badge?: string | null;
  label?: string;
  records?: unknown;
}

export interface LessonEvidence {
  lessonId: string;
  status: string;
  revision: number;
  body: string;
}

export interface RepairEvidence {
  repairId?: string;
  assetCode?: string;
  summary?: string;
  performedAt?: string;
  [key: string]: unknown;
}

export interface EvidenceBundle {
  lessons: LessonEvidence[];
  repairs: RepairEvidence[];
  inventory: InventoryEvidence;
  unavailable: string[];
}

export interface ObservedFact {
  sampleId?: string;
  signalId?: string;
  signalCode?: string | null;
  metric?: string | null;
  unit?: string | null;
  observedAt?: string;
  value?: string;
  quality?: string;
  threshold?: string | null;
  excursionSeconds?: number | null;
  gap?: string | null;
}

export interface AlertView {
  alertId: string;
  queueId?: string | null;
  deliveredAt?: string | null;
  ackBy?: string | null;
  ackAt?: string | null;
  summary: { en: string; ta: string };
}

export interface Acknowledgement {
  acknowledged: boolean;
  ackBy: string | null;
  ackAt: string | null;
  receiptOnly: boolean;
  closesIncident: boolean;
}

export interface IncidentSummary {
  incidentId: string;
  assetId: string;
  signalId: string;
  runId: string | null;
  alertId: string | null;
  queueId: string | null;
  ownerId: string | null;
  owner: { userId: string; displayName: string | null; subject: string | null } | null;
  unowned: boolean;
  ticketId: string | null;
  ticketState: string;
  ticketStatus: string;
  state: string;
  status: string;
  openedAt: string;
  ackAt: string | null;
  acknowledgement: Acknowledgement;
  observedFacts: ObservedFact[];
  evidence: EvidenceBundle;
  alerts: AlertView[];
  assetCode?: string;
  signalCode?: string;
}

export interface IncidentDetail extends IncidentSummary {
  sections: {
    observedFacts: ObservedFact[];
    historicalEvidence: EvidenceBundle;
    technicianFindings: {
      findings: string | null;
      rootCause: string | null;
      resolution: string | null;
      closedBy: string | null;
      closedAt: string | null;
    };
    alerts: AlertView[];
    erpTicket: {
      ticketId: string | null;
      externalId: string | null;
      state: string | null;
      statusLabel: string;
      pending: boolean;
    };
  };
}

export interface RunTrace {
  runId: string;
  versionId: string | null;
  incidentId: string | null;
  state: string;
  status: string;
  steps: string[];
  evidenceRefs: unknown[];
  stepDetails: { name: string; attempt: number; outcome: string | null; finishedAt: string | null }[];
  expectedSteps: string[];
  lease: {
    outboxId: string;
    state: string;
    attempts: number;
    dueAt: string | null;
    leaseUntil: string | null;
    leasedBy: string | null;
  } | null;
}

export interface HandoverIncident {
  incidentId: string;
  ownerId: string | null;
  unowned: boolean;
  assetId: string;
  queueId: string | null;
  state: string;
}

export interface HandoverGroup {
  ownerId: string | null;
  unowned: boolean;
  incidentIds: string[];
}

export interface HandoverSnapshot {
  handoverId?: string;
  shiftEnd: string | null;
  incidentIds: string[];
  groups: HandoverGroup[];
  openIncidents: HandoverIncident[];
  unownedFirst: boolean;
  acceptedBy?: string | null;
  acceptedAt?: string | null;
}

export interface HandoverList {
  items: HandoverSnapshot[];
  nextCursor: string | null;
  live: HandoverSnapshot;
}

export interface QueueItem {
  queueId: string;
  lineId: string;
  name: string;
}

export interface AssignmentItem {
  lineId: string;
  ownerId: string;
  queueId: string;
  startsAt: string;
  endsAt: string;
  assignmentId?: string;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export type DataOrigin = "live" | "mock";

export interface OriginNotice {
  origin: DataOrigin;
  message: string | null;
}

type Listener = (notice: OriginNotice) => void;
const listeners = new Set<Listener>();
let notice: OriginNotice = { origin: "live", message: null };

export function currentOrigin(): OriginNotice {
  return notice;
}

export function subscribeOrigin(listener: Listener): () => void {
  listeners.add(listener);
  listener(notice);
  return () => listeners.delete(listener);
}

function setOrigin(next: OriginNotice) {
  notice = next;
  listeners.forEach((listener) => listener(notice));
}

export function mocksForced(): boolean {
  return process.env.NEXT_PUBLIC_USE_MOCKS === "true";
}

const OWNERS: Record<string, { userId: string; displayName: string; subject: string }> = {
  meena: { userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001", displayName: "Meena", subject: "meena" },
  ravi: { userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002", displayName: "Ravi", subject: "ravi" },
  "shift-lead-a": { userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003", displayName: "Shift Lead A", subject: "shift-lead-a" },
  "shift-lead-b": { userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0004", displayName: "Shift Lead B", subject: "shift-lead-b" },
  "site2-user": { userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0005", displayName: "Site 2 User", subject: "site2-user" },
};

const SITE1 = new Set(["meena", "ravi", "shift-lead-a", "shift-lead-b"]);

function ownerOf(subjectOrId: string | null) {
  if (!subjectOrId) return null;
  const bySubject = OWNERS[subjectOrId];
  if (bySubject) return bySubject;
  return Object.values(OWNERS).find((item) => item.userId === subjectOrId) ?? null;
}

const UNAVAILABLE_INVENTORY: InventoryEvidence = {
  source: "inventory",
  status: "unavailable",
  badge: "unavailable",
  label: "Spare-part inventory is unavailable. The source is unavailable and must not be read as zero stock.",
};

interface MockIncident extends IncidentDetail {
  site: "site-1" | "site-2";
  findingsDraft: string | null;
  closedBy: string | null;
}

interface MockState {
  incidents: MockIncident[];
  handovers: HandoverSnapshot[];
  runs: Record<string, RunTrace>;
}

function fact(partial: ObservedFact): ObservedFact {
  return partial;
}

function buildMock(): MockState {
  const en = "Asset M12 stayed above its approved vibration limit. Spare-part inventory is unavailable. Approved lessons and repair references are attached.";
  const ta = "சொத்து M12 அங்கீகரிக்கப்பட்ட அதிர்வு வரம்பைத் தொடர்ந்து மீறியது. உதிரி பாக இருப்பு கிடைக்கவில்லை. அங்கீகரிக்கப்பட்ட பாடங்களும் பழுதுபார்ப்பு குறிப்புகளும் இணைக்கப்பட்டுள்ளன.";
  const evidence: EvidenceBundle = {
    lessons: [{
      lessonId: "lesson-m12",
      status: "approved",
      revision: 1,
      body: "Sustained vibration above the saved limit on M12 was previously traced to a loose drive-end bearing locknut. Re-torque and re-grease before the shaft scores.",
    }],
    repairs: [{
      repairId: "REP-M12-BEARING",
      assetCode: "M12",
      summary: "Drive-end bearing locknut re-torqued and re-greased after sustained vibration.",
      performedAt: "2025-10-15T09:30:00Z",
    }],
    inventory: { ...UNAVAILABLE_INVENTORY },
    unavailable: ["inventory"],
  };
  const observed: ObservedFact[] = [
    fact({ sampleId: "s1", signalCode: "S12_VIB", metric: "vibration", unit: "mm/s", observedAt: "2026-01-01T09:00:00Z", value: "3.2", quality: "good", threshold: "7.5 mm/s", gap: null }),
    fact({ sampleId: "s2", signalCode: "S12_VIB", metric: "vibration", unit: "mm/s", observedAt: "2026-01-01T09:00:10Z", value: "8.1", quality: "good", threshold: "7.5 mm/s", excursionSeconds: 40, gap: null }),
    fact({ sampleId: "s3", signalCode: "S12_VIB", metric: "vibration", unit: "mm/s", observedAt: "2026-01-01T09:00:40Z", value: "8.6", quality: "gap", threshold: "7.5 mm/s", excursionSeconds: 40, gap: "12 s sample gap before recovery" }),
  ];
  const unownedObserved: ObservedFact[] = [
    fact({ sampleId: "u1", signalCode: "S13_VIB", metric: "vibration", unit: "mm/s", observedAt: "2026-01-01T11:00:00Z", value: "9.4", quality: "good", threshold: "7.5 mm/s", excursionSeconds: 25, gap: null }),
  ];
  const ownedAlert: AlertView = {
    alertId: "23232323-2323-4123-8123-232323230001",
    queueId: "supervisor",
    deliveredAt: "2026-01-01T10:00:00Z",
    ackBy: null,
    ackAt: null,
    summary: { en, ta },
  };
  const unownedAlert: AlertView = {
    alertId: "23232323-2323-4123-8123-232323230002",
    queueId: "supervisor",
    deliveredAt: "2026-01-01T11:00:00Z",
    ackBy: null,
    ackAt: null,
    summary: {
      en: "Asset M13 stayed above its approved vibration limit. Spare-part inventory is unavailable.",
      ta: "சொத்து M13 அங்கீகரிக்கப்பட்ட அதிர்வு வரம்பை மீறியது. உதிரி பாக இருப்பு கிடைக்கவில்லை.",
    },
  };
  const lead = OWNERS["shift-lead-a"];
  const owned = packIncident({
    incidentId: "21212121-2121-4121-8121-212121210001",
    assetId: "M12",
    assetCode: "M12",
    signalId: "S12_VIB",
    signalCode: "S12_VIB",
    runId: "24242424-2424-4124-8124-242424240001",
    alertId: ownedAlert.alertId,
    queueId: "SUP-S1",
    ownerId: lead.userId,
    owner: lead,
    state: "open",
    openedAt: "2026-01-01T10:00:00Z",
    observed: observed,
    evidence,
    alerts: [ownedAlert],
    site: "site-1",
  });
  const unowned = packIncident({
    incidentId: "21212121-2121-4121-8121-212121210002",
    assetId: "M13",
    assetCode: "M13",
    signalId: "S13_VIB",
    signalCode: "S13_VIB",
    runId: null,
    alertId: unownedAlert.alertId,
    queueId: "SUP-S1",
    ownerId: null,
    owner: null,
    state: "open",
    openedAt: "2026-01-01T11:00:00Z",
    observed: unownedObserved,
    evidence: { ...evidence, lessons: [], repairs: [] },
    alerts: [unownedAlert],
    site: "site-1",
  });
  return {
    incidents: [unowned, owned],
    handovers: [],
    runs: {
      "24242424-2424-4124-8124-242424240001": {
        runId: "24242424-2424-4124-8124-242424240001",
        versionId: "version-active",
        incidentId: owned.incidentId,
        state: "Ticket pending",
        status: "Ticket pending",
        steps: ["evidence_collected", "alert_delivered", "erp_ticket_delivered"],
        evidenceRefs: [],
        stepDetails: [
          { name: "evidence_collected", attempt: 1, outcome: "committed", finishedAt: "2026-01-01T10:00:05Z" },
          { name: "alert_delivered", attempt: 1, outcome: "committed", finishedAt: "2026-01-01T10:00:06Z" },
          { name: "erp_ticket_delivered", attempt: 1, outcome: null, finishedAt: null },
        ],
        expectedSteps: ["evidence_collected", "alert_delivered", "erp_ticket_delivered"],
        lease: { outboxId: "outbox-1", state: "pending", attempts: 1, dueAt: "2026-01-01T10:00:00Z", leaseUntil: null, leasedBy: null },
      },
    },
  };
}

function packIncident(input: {
  incidentId: string;
  assetId: string;
  assetCode: string;
  signalId: string;
  signalCode: string;
  runId: string | null;
  alertId: string;
  queueId: string;
  ownerId: string | null;
  owner: MockIncident["owner"];
  state: string;
  openedAt: string;
  observed: ObservedFact[];
  evidence: EvidenceBundle;
  alerts: AlertView[];
  site: "site-1" | "site-2";
}): MockIncident {
  const ack = ackFrom(input.alerts);
  const detail: MockIncident = {
    incidentId: input.incidentId,
    assetId: input.assetId,
    assetCode: input.assetCode,
    signalId: input.signalId,
    signalCode: input.signalCode,
    runId: input.runId,
    alertId: input.alertId,
    queueId: input.queueId,
    ownerId: input.ownerId,
    owner: input.owner,
    unowned: input.ownerId === null && input.state !== "closed",
    ticketId: null,
    ticketState: "pending",
    ticketStatus: "Ticket pending",
    state: input.state,
    status: input.state,
    openedAt: input.openedAt,
    ackAt: ack.ackAt,
    acknowledgement: ack,
    observedFacts: input.observed,
    evidence: input.evidence,
    alerts: input.alerts,
    site: input.site,
    findingsDraft: null,
    closedBy: null,
    sections: {
      observedFacts: input.observed,
      historicalEvidence: input.evidence,
      technicianFindings: { findings: null, rootCause: null, resolution: null, closedBy: null, closedAt: null },
      alerts: input.alerts,
      erpTicket: { ticketId: null, externalId: null, state: null, statusLabel: "Ticket pending", pending: true },
    },
  };
  return detail;
}

function ackFrom(alerts: AlertView[]): Acknowledgement {
  const acked = alerts.filter((row) => row.ackAt);
  const latest = acked[acked.length - 1];
  return {
    acknowledged: Boolean(latest),
    ackBy: latest?.ackBy ?? null,
    ackAt: latest?.ackAt ?? null,
    receiptOnly: true,
    closesIncident: false,
  };
}

function refreshAck(row: MockIncident) {
  row.acknowledgement = ackFrom(row.alerts);
  row.ackAt = row.acknowledgement.ackAt;
  row.unowned = row.ownerId === null && row.state !== "closed";
  row.sections.alerts = row.alerts;
  row.sections.technicianFindings.closedAt = row.state === "closed" ? row.sections.technicianFindings.closedAt : null;
}

let mockState: MockState | null = null;
function state(): MockState {
  if (!mockState) mockState = buildMock();
  return mockState;
}

function siteFor(subject: string): "site-1" | "site-2" {
  return SITE1.has(subject) ? "site-1" : "site-2";
}

export interface IncidentQuery {
  status?: string;
  ownerId?: string;
  unownedOnly?: boolean;
  assetId?: string;
}

function listMock(subject: string, query: IncidentQuery): Page<IncidentSummary> {
  const site = siteFor(subject);
  let rows = state().incidents.filter((row) => row.site === site);
  if (query.status) rows = rows.filter((row) => row.state === query.status);
  if (query.ownerId) {
    const owner = ownerOf(query.ownerId);
    rows = rows.filter((row) => row.ownerId === query.ownerId || (owner && row.ownerId === owner.userId));
  }
  if (query.unownedOnly) rows = rows.filter((row) => row.ownerId === null);
  if (query.assetId) rows = rows.filter((row) => row.assetId === query.assetId || row.assetCode === query.assetId);
  rows.sort((a, b) => Number(b.unowned) - Number(a.unowned) || b.openedAt.localeCompare(a.openedAt));
  return { items: rows.map(stripDetail), nextCursor: null };
}

function stripDetail(row: MockIncident): IncidentSummary {
  const { sections: _sections, findingsDraft: _draft, closedBy: _closed, site: _site, ...summary } = row;
  return summary;
}

function liveSnapshot(subject: string): HandoverSnapshot {
  const open = state().incidents.filter((row) => row.site === siteFor(subject) && row.state !== "closed");
  open.sort((a, b) => Number(b.unowned) - Number(a.unowned) || a.openedAt.localeCompare(b.openedAt) || a.incidentId.localeCompare(b.incidentId));
  const groups = new Map<string | null, string[]>();
  const order: (string | null)[] = [];
  for (const row of open) {
    if (!groups.has(row.ownerId)) {
      groups.set(row.ownerId, []);
      order.push(row.ownerId);
    }
    groups.get(row.ownerId)!.push(row.incidentId);
  }
  order.sort((a, b) => Number(a !== null) - Number(b !== null) || (a || "").localeCompare(b || ""));
  return {
    shiftEnd: null,
    incidentIds: open.map((row) => row.incidentId),
    openIncidents: open.map((row) => ({
      incidentId: row.incidentId,
      ownerId: row.ownerId,
      unowned: row.ownerId === null,
      assetId: row.assetId,
      queueId: row.queueId,
      state: row.state,
    })),
    groups: order.map((key) => ({ ownerId: key, unowned: key === null, incidentIds: groups.get(key) || [] })),
    unownedFirst: true,
  };
}

function mockDispatch(subject: string, method: string, path: string, body: unknown): unknown {
  const site = siteFor(subject);
  const actor = ownerOf(subject);
  if (method === "GET" && path.startsWith("/v1/incidents?")) {
    const params = new URLSearchParams(path.split("?")[1] || "");
    return listMock(subject, {
      status: params.get("status") || undefined,
      ownerId: params.get("ownerId") || params.get("owner_id") || undefined,
      unownedOnly: params.get("unownedOnly") === "true" || params.get("unowned_only") === "true",
      assetId: params.get("assetId") || params.get("asset_id") || undefined,
    });
  }
  if (method === "GET" && path === "/v1/incidents") return listMock(subject, {});
  const incidentMatch = path.match(/^\/v1\/incidents\/([^/]+)(?:\/(ack|assign|close))?$/);
  if (incidentMatch) {
    const row = state().incidents.find((item) => item.incidentId === incidentMatch[1] && item.site === site);
    if (!row) throw new Error("Incident was not found for this site.");
    if (method === "GET") return row;
    const payload = (body || {}) as Record<string, string>;
    if (incidentMatch[2] === "ack") {
      const alert = row.alerts.find((item) => item.alertId === payload.alertId) || row.alerts[0];
      if (alert && !alert.ackAt) {
        alert.ackAt = new Date().toISOString();
        alert.ackBy = actor?.userId ?? subject;
        if (row.state === "open") row.state = "acknowledged";
        row.status = row.state;
      }
      refreshAck(row);
      return { ackAt: alert?.ackAt, ackBy: alert?.ackBy, incidentId: row.incidentId, state: row.state, closedAt: null };
    }
    if (incidentMatch[2] === "assign") {
      if (personaBySubject(subject).role !== "supervisor") throw new Error("Action is not permitted.");
      const next = ownerOf(payload.ownerId);
      row.ownerId = next?.userId ?? payload.ownerId ?? null;
      row.owner = next;
      refreshAck(row);
      return { state: row.state, ownerId: row.ownerId, queueId: row.queueId };
    }
    if (incidentMatch[2] === "close") {
      const role = personaBySubject(subject).role;
      if (role !== "technician" && role !== "supervisor") throw new Error("Action is not permitted.");
      const findings = String(payload.findings || "").trim();
      if (!findings) throw new Error("Findings are required.");
      const notes = [findings, payload.rootCause ? `Root cause: ${payload.rootCause}` : "", payload.resolution ? `Resolution: ${payload.resolution}` : ""].filter(Boolean).join("\n");
      row.state = "closed";
      row.status = "closed";
      row.closedBy = actor?.userId ?? subject;
      row.sections.technicianFindings = {
        findings: notes,
        rootCause: payload.rootCause || null,
        resolution: payload.resolution || null,
        closedBy: row.closedBy,
        closedAt: new Date().toISOString(),
      };
      refreshAck(row);
      return { state: "closed", closedAt: row.sections.technicianFindings.closedAt, closedBy: row.closedBy, findings: notes };
    }
  }
  const runMatch = path.match(/^\/v1\/runs\/([^/]+)$/);
  if (method === "GET" && runMatch) {
    const run = state().runs[runMatch[1]];
    const visible = run && state().incidents.some((row) => row.runId === run.runId && row.site === site);
    if (!run || !visible) throw new Error("Run was not found for this site.");
    return run;
  }
  if (path === "/v1/handovers" && method === "GET") {
    return { items: state().handovers.filter((row) => row.handoverId?.endsWith(site)), nextCursor: null, live: liveSnapshot(subject) };
  }
  if (path === "/v1/handovers" && method === "POST") {
    if (personaBySubject(subject).role !== "supervisor") throw new Error("Action is not permitted.");
    const snap = liveSnapshot(subject);
    const frozen: HandoverSnapshot = {
      ...snap,
      handoverId: `handover-${state().handovers.length + 1}-${site}`,
      shiftEnd: String((body as { shiftEnd?: string })?.shiftEnd || new Date().toISOString()),
      acceptedBy: null,
      acceptedAt: null,
    };
    state().handovers.unshift(frozen);
    return frozen;
  }
  const acceptMatch = path.match(/^\/v1\/handovers\/([^/]+)\/accept$/);
  if (acceptMatch && method === "POST") {
    if (personaBySubject(subject).role !== "supervisor") throw new Error("Action is not permitted.");
    const row = state().handovers.find((item) => item.handoverId === acceptMatch[1]);
    if (!row) throw new Error("Handover was not found for this site.");
    if (!row.acceptedAt) {
      row.acceptedBy = actor?.userId ?? subject;
      row.acceptedAt = new Date().toISOString();
    }
    return { acceptedAt: row.acceptedAt, acceptedBy: row.acceptedBy, handoverId: row.handoverId };
  }
  if (method === "GET" && path.startsWith("/v1/queues")) {
    if (site === "site-2") return { items: [{ queueId: "SUP-S2", lineId: "L2", name: "Site 2 Supervisor Queue" }], nextCursor: null };
    return { items: [{ queueId: "SUP-S1", lineId: "L1", name: "Site 1 Supervisor Queue" }, { queueId: "MAINT-L1", lineId: "L1", name: "Line L1 Maintenance" }], nextCursor: null };
  }
  if (method === "GET" && path.startsWith("/v1/assignments")) {
    const owner = site === "site-2" ? OWNERS["site2-user"] : OWNERS["shift-lead-a"];
    return {
      items: [{ assignmentId: `assign-${site}`, lineId: site === "site-2" ? "L2" : "L1", ownerId: owner.userId, queueId: site === "site-2" ? "SUP-S2" : "SUP-S1", startsAt: "2026-01-01T00:00:00Z", endsAt: "2026-01-02T00:00:00Z" }],
      nextCursor: null,
    };
  }
  throw new Error(`No mock for ${method} ${path}`);
}

export class V1Error extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function v1Request<T>(path: string, init: { method?: string; body?: unknown; persona?: Persona } = {}): Promise<T> {
  const persona = init.persona ?? readStoredPersona();
  const method = init.method ?? "GET";
  if (mocksForced()) {
    setOrigin({ origin: "mock", message: "Demo data is on because NEXT_PUBLIC_USE_MOCKS=true." });
    return mockDispatch(persona.subject, method, path, init.body) as T;
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${persona.subject}`,
    "X-Demo-User": persona.subject,
    Accept: "application/json",
  };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["Idempotency-Key"] = newIdempotencyKey();
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: "include",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    if (!response.ok) {
      let detail = `Request failed (${response.status})`;
      try {
        const errBody = await response.json();
        const raw = errBody?.detail ?? errBody?.message;
        if (raw) detail = typeof raw === "string" ? raw : JSON.stringify(raw);
      } catch {
        /* non-json */
      }
      throw new V1Error(response.status, detail);
    }
    setOrigin({ origin: "live", message: null });
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof V1Error) throw error;
    if (!mocksForced()) throw new V1Error(503, "Cannot reach operations. No changes were saved.");
    setOrigin({
      origin: "mock",
      message: "Backend is unreachable. Showing the offline demo queue. Actions stay on this browser until the API returns.",
    });
    return mockDispatch(persona.subject, method, path, init.body) as T;
  }
}

export function listIncidents(query: IncidentQuery = {}, persona?: Persona) {
  const params = new URLSearchParams();
  if (query.status) params.set("status", query.status);
  if (query.ownerId) params.set("ownerId", query.ownerId);
  if (query.unownedOnly) params.set("unownedOnly", "true");
  if (query.assetId) params.set("assetId", query.assetId);
  const suffix = params.size ? `?${params.toString()}` : "";
  return v1Request<Page<IncidentSummary>>(`/v1/incidents${suffix}`, { persona });
}

export function getIncident(id: string, persona?: Persona) {
  return v1Request<IncidentDetail>(`/v1/incidents/${encodeURIComponent(id)}`, { persona });
}

export function acknowledgeIncident(id: string, alertId: string, persona?: Persona) {
  return v1Request<{ ackAt: string; ackBy: string; incidentId: string; state: string; closedAt: null }>(
    `/v1/incidents/${encodeURIComponent(id)}/ack`,
    { method: "POST", body: { alertId }, persona },
  );
}

export function assignIncident(id: string, ownerId: string, persona?: Persona) {
  return v1Request<{ state: string; ownerId: string | null; queueId: string | null }>(
    `/v1/incidents/${encodeURIComponent(id)}/assign`,
    { method: "POST", body: { ownerId }, persona },
  );
}

export function closeIncident(id: string, body: { findings: string; rootCause?: string; resolution?: string }, persona?: Persona) {
  return v1Request<{ state: string; closedAt: string; closedBy: string; findings: string }>(
    `/v1/incidents/${encodeURIComponent(id)}/close`,
    { method: "POST", body, persona },
  );
}

export function getRun(id: string, persona?: Persona) {
  return v1Request<RunTrace>(`/v1/runs/${encodeURIComponent(id)}`, { persona });
}

export function listHandovers(persona?: Persona) {
  return v1Request<HandoverList>("/v1/handovers", { persona });
}

export function freezeHandover(shiftEnd: string, persona?: Persona) {
  return v1Request<HandoverSnapshot>("/v1/handovers", { method: "POST", body: { shiftEnd }, persona });
}

export function acceptHandover(id: string, persona?: Persona) {
  return v1Request<{ acceptedAt: string; acceptedBy: string; handoverId: string }>(
    `/v1/handovers/${encodeURIComponent(id)}/accept`,
    { method: "POST", body: { confirmed: true }, persona },
  );
}

export function listQueues(persona?: Persona) {
  return v1Request<Page<QueueItem>>("/v1/queues", { persona });
}

export function listAssignments(persona?: Persona) {
  return v1Request<Page<AssignmentItem>>("/v1/assignments", { persona });
}

export function ownerLabel(incident: { owner: IncidentSummary["owner"]; ownerId: string | null; unowned?: boolean }) {
  if (incident.owner?.displayName) return incident.owner.displayName;
  const known = ownerOf(incident.ownerId);
  if (known) return known.displayName;
  if (!incident.ownerId) return "Unowned -> Supervisor Queue";
  return incident.ownerId;
}

export async function speakAlert(text: string, languageCode: string) {
  if (!mocksForced()) {
    try {
      const response = await fetch(`${API_BASE_URL}/api/voice/speak`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text, language_code: languageCode }),
      });
      if (response.ok) {
        const payload = (await response.json()) as { audio_base64?: string | null };
        if (payload.audio_base64 && typeof Audio !== "undefined") {
          const audio = new Audio(`data:audio/wav;base64,${payload.audio_base64}`);
          await audio.play();
          return "server" as const;
        }
      }
    } catch {
      /* fall through to the browser voice */
    }
  }
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = languageCode;
    window.speechSynthesis.speak(utterance);
    return "browser" as const;
  }
  return "unavailable" as const;
}

export function stopSpeech() {
  if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel();
}
