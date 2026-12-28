/**
 * Queue, handover comparison, and live incident calls.
 * Demo fixtures stay in this module and never share ids with a live response.
 */

import type { IncidentDetail, IncidentSummary, Persona, RunTrace } from "../v1Api";

export const STATUS_UNKNOWN = "Status unknown";

export type QueueFilters = {
  line: string;
  machine: string;
  owner: string;
  status: string;
  age: "" | "1h" | "8h" | "24h" | "older";
  mine: boolean;
  unassigned: boolean;
};

export const EMPTY_FILTERS: QueueFilters = {
  line: "",
  machine: "",
  owner: "",
  status: "",
  age: "",
  mine: false,
  unassigned: false,
};

export type PermittedActions = {
  acknowledge: boolean;
  assign: boolean;
  close: boolean;
};

const AGE_MS: Record<Exclude<QueueFilters["age"], "">, number> = {
  "1h": 60 * 60 * 1000,
  "8h": 8 * 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  older: 24 * 60 * 60 * 1000,
};

export function parseFilters(params: URLSearchParams): QueueFilters {
  const age = params.get("age") || "";
  return {
    line: params.get("line") || "",
    machine: params.get("machine") || "",
    owner: params.get("owner") || "",
    status: params.get("status") || "",
    age: age === "1h" || age === "8h" || age === "24h" || age === "older" ? age : "",
    mine: params.get("mine") === "1",
    unassigned: params.get("unassigned") === "1",
  };
}

export function filtersToQuery(filters: QueueFilters): string {
  const params = new URLSearchParams();
  if (filters.line) params.set("line", filters.line);
  if (filters.machine) params.set("machine", filters.machine);
  if (filters.owner) params.set("owner", filters.owner);
  if (filters.status) params.set("status", filters.status);
  if (filters.age) params.set("age", filters.age);
  if (filters.mine) params.set("mine", "1");
  if (filters.unassigned) params.set("unassigned", "1");
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function incidentHref(id: string, filters: QueueFilters): string {
  return `/incidents/${encodeURIComponent(id)}${filtersToQuery(filters)}`;
}

export function queueHref(filters: QueueFilters): string {
  return `/incidents${filtersToQuery(filters)}`;
}

export function elapsedLabel(openedAt: string, nowMs: number): string {
  const opened = Date.parse(openedAt);
  if (!Number.isFinite(opened)) return "Age unknown";
  const seconds = Math.max(0, Math.round((nowMs - opened) / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} d`;
}

export function filterIncidents(
  items: IncidentSummary[],
  filters: QueueFilters,
  nowMs: number,
  subject: string,
  userId: string | null,
  lines: Record<string, string>,
): IncidentSummary[] {
  return items.filter((item) => {
    if (filters.status && item.state !== filters.status) return false;
    if (filters.unassigned && !item.unowned) return false;
    if (filters.mine) {
      const mine = item.ownerId === userId || item.ownerId === subject || item.owner?.subject === subject;
      if (!mine) return false;
    }
    if (filters.owner && item.ownerId !== filters.owner && item.owner?.subject !== filters.owner) return false;
    if (filters.machine) {
      const needle = filters.machine.toLowerCase();
      const hay = `${item.assetCode || ""} ${item.assetId}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    if (filters.line) {
      const line = lines[item.assetId];
      if (line !== filters.line) return false;
    }
    if (filters.age) {
      const opened = Date.parse(item.openedAt);
      if (!Number.isFinite(opened)) return false;
      const age = nowMs - opened;
      const limit = AGE_MS[filters.age];
      if (filters.age === "older" ? age < limit : age > limit) return false;
    }
    return true;
  });
}

/** Client hints only. The server still rejects a hidden action. */
export function permittedActions(role: string, state: string, hasAlert: boolean): PermittedActions {
  const open = state !== "closed";
  return {
    acknowledge: open && hasAlert && ["operator", "technician", "supervisor", "admin"].includes(role),
    assign: open && (role === "supervisor" || role === "admin"),
    close: open && (role === "technician" || role === "supervisor" || role === "admin"),
  };
}

export function clientGrant(role: string, action: keyof PermittedActions): boolean {
  return permittedActions(role, "open", true)[action];
}

export type HandoverOpen = {
  incidentId: string;
  ownerId: string | null;
  state: string;
};

export type HandoverDelta = {
  stillOpen: string[];
  newSince: string[];
  reassigned: string[];
  closedSince: string[];
};

export function handoverDelta(frozen: HandoverOpen[], live: HandoverOpen[]): HandoverDelta {
  const liveById = new Map(live.map((row) => [row.incidentId, row]));
  const frozenIds = new Set(frozen.map((row) => row.incidentId));
  const stillOpen: string[] = [];
  const reassigned: string[] = [];
  const closedSince: string[] = [];
  for (const row of frozen) {
    const current = liveById.get(row.incidentId);
    if (!current || current.state === "closed") {
      closedSince.push(row.incidentId);
      continue;
    }
    stillOpen.push(row.incidentId);
    if (current.ownerId !== row.ownerId) reassigned.push(row.incidentId);
  }
  const newSince = live.filter((row) => row.state !== "closed" && !frozenIds.has(row.incidentId)).map((row) => row.incidentId);
  return { stillOpen, newSince, reassigned, closedSince };
}

export type AttentionItem = {
  kind: "incident" | "telemetry" | "forecast";
  href: string;
  label: string;
};

const ATTENTION_ORDER = { incident: 0, telemetry: 1, forecast: 2 } as const;

export function orderAttention<T extends { kind: AttentionItem["kind"] }>(items: T[]): T[] {
  return [...items].sort((a, b) => ATTENTION_ORDER[a.kind] - ATTENTION_ORDER[b.kind]);
}

export function sameMode(mode: "live" | "demo", id: string): boolean {
  const demo = id.startsWith("demo-fixture-");
  return mode === "demo" ? demo : !demo;
}

export function visibleIds(mode: "live" | "demo", ids: string[]): string[] {
  return ids.filter((id) => sameMode(mode, id));
}

const DEMO_EN =
  "Demo fixture. Asset M12 stayed above its approved vibration limit. This row is not a live asset.";
const DEMO_TA =
  "டெமோ மாதிரி. சொத்து M12 அங்கீகரிக்கப்பட்ட அதிர்வு வரம்பை மீறியது. இது நேரடி சொத்து அல்ல.";

export function demoIncidents(): IncidentDetail[] {
  const observed = [
    {
      sampleId: "demo-s1",
      signalCode: "S12_VIB",
      metric: "vibration",
      unit: "mm/s",
      observedAt: "2026-01-01T09:00:00Z",
      value: "8.1",
      quality: "good",
      threshold: "7.5 mm/s",
      excursionSeconds: 40,
      gap: null,
    },
    {
      sampleId: "demo-s2",
      signalCode: "S12_VIB",
      metric: "vibration",
      unit: "mm/s",
      observedAt: "2026-01-01T09:00:40Z",
      value: "8.6",
      quality: "good",
      threshold: "7.5 mm/s",
      excursionSeconds: 40,
      gap: null,
    },
  ];
  const alert = {
    alertId: "demo-fixture-alert-1",
    queueId: "SUP-S1",
    deliveredAt: "2026-01-01T09:00:40Z",
    ackBy: null,
    ackAt: null,
    summary: { en: DEMO_EN, ta: DEMO_TA },
  };
  const base: IncidentDetail = {
    incidentId: "demo-fixture-incident-1",
    assetId: "demo-fixture-asset-m12",
    assetCode: "M12",
    signalId: "demo-fixture-signal",
    signalCode: "S12_VIB",
    runId: null,
    alertId: alert.alertId,
    queueId: "SUP-S1",
    ownerId: null,
    owner: null,
    unowned: true,
    ticketId: null,
    ticketState: "pending",
    ticketStatus: "Ticket pending",
    state: "open",
    status: "open",
    openedAt: "2026-01-01T09:00:00Z",
    ackAt: null,
    acknowledgement: {
      acknowledged: false,
      ackBy: null,
      ackAt: null,
      receiptOnly: true,
      closesIncident: false,
    },
    observedFacts: observed,
    evidence: { lessons: [], repairs: [], inventory: { source: "inventory", status: "unavailable", badge: "unavailable", label: "Demo fixture. Inventory was not checked." }, unavailable: ["inventory"] },
    alerts: [alert],
    sections: {
      observedFacts: observed,
      historicalEvidence: {
        lessons: [],
        repairs: [],
        inventory: { source: "inventory", status: "unavailable", badge: "unavailable", label: "Demo fixture. Inventory was not checked." },
        unavailable: ["inventory"],
      },
      technicianFindings: { findings: null, rootCause: null, resolution: null, closedBy: null, closedAt: null },
      alerts: [alert],
      erpTicket: { ticketId: null, externalId: null, state: null, statusLabel: "Ticket pending", pending: true },
    },
  };
  return [base];
}

export function isStatusUnknown(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  return code === "aborted" || code === "timeout";
}

export type LoadedIncident = { incident: IncidentDetail; run: RunTrace | null };

export function thresholdNumber(text: string | null | undefined): number | null {
  if (!text) return null;
  const match = text.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const value = Number(match[0]);
  return Number.isFinite(value) ? value : null;
}

export function seriesFromFacts(facts: IncidentSummary["observedFacts"]) {
  return facts
    .filter((row) => row.observedAt && Number.isFinite(Number(row.value)))
    .map((row) => ({
      observedAt: row.observedAt as string,
      value: String(row.value),
      quality: row.quality || "good",
      gapBefore: Boolean(row.gap),
      mode: null,
    }));
}

export type { Persona };
