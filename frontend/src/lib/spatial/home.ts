/**
 * Phase 08 home, onboarding, and connection decisions.
 * Pure: no fetch, no timer, no microphone, no geometry download.
 * Account creation, enterprise onboarding, enterprise connect, and Operations
 * connections stay on their own writes. Navigation does not call any of them.
 */

import { reviewedFamily } from "./hero.ts";
import type { PreviewPreference } from "./preview.ts";

export const HOME_POLL_MS = 2500;

export const HOME_TITLE_ID = "home-workspace-title";

export const LIVE_WORKSPACE_PATH = "/v1/enterprise/live/workspace";

export const LIVE_DISCOVER_PATH = "/v1/enterprise/live/discover/";

export const LIVE_CONNECT_PATH = "/v1/enterprise/live/connect";

export const ONBOARD_PATH = "/v1/enterprise/orgs/onboard";

export const ACCOUNT_REGISTER_PATH = "/api/auth/register";

export const OPS_CONNECTIONS_PATH = "/v1/ops/connections";

export const SAMPLE_TIME_MISSING = "Sample time is not on this record.";

export const HOME_CHUNK_FAILURE =
  "Spatial preview did not load. Classic home is unchanged. No second workspace request was started.";

export const HOME_STORAGE_FAILURE =
  "Spatial preview stayed off because this browser did not keep the session preference. Classic home is unchanged.";

export type HomeSurface = "home" | "organisation" | "integrations" | "ops-onboard" | "ops-connections";

export type HomePhrase = "No recent data" | "Needs mapping" | "Ready to connect";

export type SilhouetteKind = "generic" | "press" | "feeder" | "conveyor";

export type SubmitPhase = "idle" | "in-flight" | "succeeded" | "failed" | "unknown" | "cancelled" | "left";

export interface SignalWire {
  name?: string;
  value?: number;
  unit?: string;
  fresh?: boolean;
  /** Unix seconds, as live workspace `signal.ts`. */
  ts?: number;
}

export interface HomeLine {
  id: string;
  label: string;
}

export interface HomeSource {
  id: string;
  name: string;
  kind: string;
}

export interface HomeAsset {
  id: string;
  key: string;
  label: string;
  name: string;
  line: string | null;
  source: string;
  mode: string | null;
  hasModel: boolean | null;
  signals: SignalWire[];
}

export interface HomeWorkspace {
  lines: HomeLine[];
  sources: HomeSource[];
  assets: HomeAsset[];
}

export interface StagingInput {
  id?: string | null;
  key: string;
  label: string;
  sourceId: string;
  sourceName: string;
  signals: SignalWire[];
  lineId?: string | null;
  declaredClass?: string | null;
  classSource?: string | null;
  connected: boolean;
  opsLifecycle?: string | null;
  lineChosen: boolean;
}

export interface StagingCard {
  key: string;
  id: string | null;
  label: string;
  sourceId: string;
  sourceName: string;
  silhouette: SilhouetteKind;
  silhouetteLabel: string;
  illustrative: true;
  sampleTime: string;
  tag: string;
  unit: string;
  reading: string;
  missing: readonly string[];
  phrase: HomePhrase | null;
  connected: boolean;
}

export interface SubmitLedger {
  phase: SubmitPhase;
  fingerprint: string | null;
  reloaded: boolean;
  token: number;
}

export interface HomeTask {
  id:
    | "create-workspace"
    | "choose-line"
    | "no-line"
    | "no-sources"
    | "choose-source"
    | "discover"
    | "select"
    | "confirm"
    | "ask-administrator"
    | "returning";
  title: string;
  detail: string;
  /** Changing step never writes. */
  writes: readonly [];
}

export const RETURNING_LINKS = [
  { id: "automations", href: "/?view=rules", label: "Automations" },
  { id: "incidents", href: "/?view=incidents", label: "Incidents" },
  { id: "handover", href: "/handover", label: "Handover" },
  { id: "overview", href: "/overview", label: "Overview" },
] as const;

const SECRET_KEY = /endpoint|password|secret|token|authorization|api[_-]?key|credential|address/i;

export function homeSurface(pathname: string): HomeSurface | null {
  if (pathname === "/") return "home";
  if (pathname === "/organisation") return "organisation";
  if (pathname === "/integrations") return "integrations";
  if (pathname === "/ops/onboard" || pathname.startsWith("/ops/onboard/")) return "ops-onboard";
  if (pathname === "/ops/connections" || pathname.startsWith("/ops/connections/")) return "ops-connections";
  return null;
}

export function shouldMountHomePreview(pathname: string, preference: PreviewPreference): boolean {
  return preference === "preview" && homeSurface(pathname) !== null;
}

export function keepsClassicHome(view: string): boolean {
  return view === "rules" || view === "draft" || view === "incidents" || view === "members";
}

/** String equality is not identity. An organisation id is never a site id. */
export function identifiesSameScope(_orgId: string, _siteId: string): false {
  return false;
}

export function navigationWrites(): readonly [] {
  return [];
}

export function idleLedger(): SubmitLedger {
  return { phase: "idle", fingerprint: null, reloaded: false, token: 0 };
}

/** A refresh or a React remount starts here. It does not replay a POST. */
export function remountLedger(): SubmitLedger {
  return idleLedger();
}

export function remountPosts(): false {
  return false;
}

export function submitBlockMessage(
  reason: "send" | "already-sending" | "reload-first" | "already-sent",
): string | null {
  if (reason === "send") return null;
  if (reason === "already-sending") return "That request is already sending.";
  if (reason === "reload-first") return "Reload the authoritative record before trying again.";
  return "That request already succeeded. It was not sent again.";
}

export function pressSubmit(
  ledger: SubmitLedger,
  fingerprint: string,
): { ledger: SubmitLedger; post: boolean; reason: "send" | "already-sending" | "reload-first" | "already-sent" } {
  if (ledger.phase === "in-flight") return { ledger, post: false, reason: "already-sending" };
  if (ledger.phase === "unknown" && !ledger.reloaded) return { ledger, post: false, reason: "reload-first" };
  if (ledger.phase === "succeeded" && ledger.fingerprint === fingerprint) {
    return { ledger, post: false, reason: "already-sent" };
  }
  return {
    ledger: { phase: "in-flight", fingerprint, reloaded: false, token: ledger.token + 1 },
    post: true,
    reason: "send",
  };
}

export function noteOutcome(
  ledger: SubmitLedger,
  outcome: "succeeded" | "failed" | "unknown" | "cancelled",
  token: number,
): SubmitLedger {
  if (ledger.token !== token) return ledger;
  if (ledger.phase === "left" || ledger.phase === "cancelled") return ledger;
  if (ledger.phase !== "in-flight") return ledger;
  return { ...ledger, phase: outcome, reloaded: false };
}

export function leaveRequest(ledger: SubmitLedger): SubmitLedger {
  if (ledger.phase !== "in-flight") return ledger;
  return { ...ledger, phase: "left" };
}

export function noteReload(ledger: SubmitLedger): SubmitLedger {
  if (ledger.phase !== "unknown") return ledger;
  return { ...ledger, reloaded: true };
}

export function classifyWriteError(error: unknown): "failed" | "unknown" {
  if (typeof error !== "object" || error === null) return "unknown";
  const name = "name" in error && typeof error.name === "string" ? error.name : "";
  if (name === "AbortError" || name === "TypeError") return "unknown";
  if (error instanceof Error && error.message) return "failed";
  return "unknown";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Request failed. Try again.";
}

export function readRetry(): { post: false; reload: true } {
  return { post: false, reload: true };
}

export function displayText(value: string): string {
  const text = value.trim();
  if (!text) return text;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return "Address hidden";
  if (/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text)) return "Address hidden";
  if (text.includes("@") && text.includes(":")) return "Address hidden";
  return text;
}

function readSignal(value: unknown): SignalWire | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const signal: SignalWire = {};
  if (typeof record.name === "string" && record.name.trim()) {
    const name = record.name.trim();
    if (SECRET_KEY.test(name)) return null;
    signal.name = displayText(name);
  }
  if (typeof record.unit === "string") signal.unit = displayText(record.unit.trim());
  if (typeof record.value === "number" && Number.isFinite(record.value)) signal.value = record.value;
  if (typeof record.fresh === "boolean") signal.fresh = record.fresh;
  if (typeof record.ts === "number" && Number.isFinite(record.ts)) signal.ts = record.ts;
  return signal;
}

export function sampleTimeLabel(signals: readonly SignalWire[]): string {
  const stamps = signals.filter((signal) => typeof signal.ts === "number").map((signal) => signal.ts as number);
  if (!stamps.length) return SAMPLE_TIME_MISSING;
  return new Date(Math.max(...stamps) * 1000).toISOString();
}

function phraseFor(input: StagingInput, signals: readonly SignalWire[]): HomePhrase | null {
  const needsMapping =
    input.opsLifecycle === "needs_mapping" ||
    (input.connected && Boolean(input.id) && (input.lineId == null || input.lineId === ""));
  if (needsMapping) return "Needs mapping";
  const noRecent = signals.some((signal) => typeof signal.ts === "number" && signal.fresh === false);
  if (noRecent) return "No recent data";
  if (!input.connected && input.key && input.sourceId && input.lineChosen) return "Ready to connect";
  return null;
}

export function stagingCards(rows: readonly StagingInput[]): StagingCard[] {
  const cards: StagingCard[] = [];
  for (const row of rows) {
    if (!row.key) continue;
    const family = reviewedFamily(row.declaredClass, row.classSource);
    const silhouette: SilhouetteKind = family === "unknown" ? "generic" : family;
    const signals = row.signals ?? [];
    const named = signals.filter((signal) => signal.name);
    const missing: string[] = [];
    if (!signals.length) missing.push("Signals are not on this record.");
    if (!named.length) missing.push("Tag is not on this record.");
    else if (signals.some((signal) => !signal.name)) missing.push("Tag is not on this record.");
    if (!signals.length || signals.some((signal) => !signal.unit)) missing.push("Unit is not on this record.");
    if (!signals.some((signal) => typeof signal.ts === "number")) missing.push(SAMPLE_TIME_MISSING);
    else if (signals.some((signal) => typeof signal.ts !== "number")) missing.push("At least one signal has no sample time.");
    if (inputConnectedWithoutLine(row)) missing.push("Line is not on this record.");
    const reading = signals
      .filter((signal) => typeof signal.value === "number")
      .map((signal) => (signal.unit ? `${signal.value} ${signal.unit}` : String(signal.value)))
      .join(", ");
    cards.push({
      key: row.key,
      id: row.id ?? null,
      label: displayText(row.label || row.key),
      sourceId: displayText(row.sourceId),
      sourceName: displayText(row.sourceName || row.sourceId),
      silhouette,
      silhouetteLabel:
        silhouette === "generic"
          ? "Generic equipment"
          : silhouette === "press"
            ? "Reviewed hydraulic press silhouette"
            : silhouette === "feeder"
              ? "Reviewed feeder silhouette"
              : "Reviewed conveyor silhouette",
      illustrative: true,
      sampleTime: sampleTimeLabel(signals),
      tag: named.length ? named.map((signal) => signal.name as string).join(", ") : "Tag is not on this record.",
      unit: signals.some((signal) => signal.unit)
        ? signals.map((signal) => signal.unit || "missing").join(", ")
        : "Unit is not on this record.",
      reading: reading || "Reading is not on this record.",
      missing,
      phrase: phraseFor(row, signals),
      connected: row.connected,
    });
  }
  return cards;
}

function inputConnectedWithoutLine(row: StagingInput): boolean {
  return row.connected && (row.lineId == null || row.lineId === "");
}

export function readDiscovery(
  body: unknown,
): { ok: true; rows: { key: string; label: string; signals: SignalWire[] }[] } | { ok: false; reason: string } {
  if (!Array.isArray(body)) return { ok: false, reason: "Discovery was not a list." };
  const rows: { key: string; label: string; signals: SignalWire[] }[] = [];
  for (const item of body) {
    if (!item || typeof item !== "object") return { ok: false, reason: "A discovery row was not a record." };
    const record = item as Record<string, unknown>;
    if (typeof record.key !== "string" || !record.key.trim()) return { ok: false, reason: "A discovery row has no key." };
    const label = typeof record.label === "string" && record.label.trim() ? record.label.trim() : record.key;
    const signals = Array.isArray(record.signals)
      ? record.signals.map(readSignal).filter((signal): signal is SignalWire => signal !== null)
      : [];
    rows.push({ key: record.key, label: displayText(label), signals });
  }
  return { ok: true, rows };
}

export function availableDiscoveries<T extends { key: string }>(
  found: readonly T[],
  assets: readonly { key: string; source: string }[],
  source: string,
): T[] {
  return found.filter((row) => !assets.some((asset) => asset.key === row.key && asset.source === source));
}

export function acceptDiscovery(input: {
  ticket: number;
  current: number;
  source: string;
  expectedSource: string;
}): boolean {
  return input.ticket === input.current && input.source === input.expectedSource;
}

export function cancelDiscovery(current: number): number {
  return current + 1;
}

export function connectBody(source: string, line: string, keys: readonly string[]): {
  source: string;
  line: string;
  keys: string[];
} {
  return { source, line, keys: [...keys] };
}

/** Same JSON the classic Connect control posts: `{source, line, keys}`. */
export function connectBodyJson(source: string, line: string, keys: readonly string[]): string {
  return JSON.stringify(connectBody(source, line, keys));
}

export function classicConnectJson(source: string, line: string, keys: readonly string[]): string {
  return JSON.stringify({ source, line, keys: [...keys] });
}

export function readConnectIds(body: unknown): { state: "ids"; ids: string[] } | { state: "unknown" } {
  if (!Array.isArray(body) || body.length === 0) return { state: "unknown" };
  const ids: string[] = [];
  for (const id of body) {
    if (typeof id !== "string" || id.length === 0) return { state: "unknown" };
    ids.push(id);
  }
  return { state: "ids", ids };
}

export function unconnectedKeys(
  keys: readonly string[],
  assets: readonly { key: string; source: string }[],
  source: string,
): string[] {
  return keys.filter((key) => !assets.some((asset) => asset.key === key && asset.source === source));
}

export function registrationReport(input: {
  requestedKeys: readonly string[];
  returnedIds: readonly string[];
  assets: readonly { id: string; key: string; source: string; label: string }[];
  source: string;
}): {
  landId: string | null;
  explain: string;
  connectedKeys: string[];
  missingKeys: string[];
  unresolvedIds: string[];
} {
  const resolved = input.returnedIds.map((id) => {
    const asset = input.assets.find((item) => item.id === id && item.source === input.source);
    return asset ? { id, asset } : { id, asset: null };
  });
  const land = resolved.find((item) => item.asset)?.asset ?? null;
  const unresolvedIds = resolved.filter((item) => !item.asset).map((item) => item.id);
  const connectedKeys = input.requestedKeys.filter((key) =>
    input.assets.some((asset) => asset.key === key && asset.source === input.source && input.returnedIds.includes(asset.id)),
  );
  const missingKeys = input.requestedKeys.filter((key) => !connectedKeys.includes(key));
  const wrongSource = input.returnedIds.filter((id) => {
    const asset = input.assets.find((item) => item.id === id);
    return asset != null && asset.source !== input.source;
  });
  const parts: string[] = [];
  if (land) parts.push(`Connected. Opening ${land.label} from this workspace read.`);
  if (missingKeys.length) parts.push(`${missingKeys.join(", ")} is not in this workspace read.`);
  if (unresolvedIds.length) {
    parts.push(`The connection returned ${unresolvedIds.join(", ")}. This workspace read does not list that id for this source, so it was not opened.`);
  }
  if (wrongSource.length) {
    parts.push(`${wrongSource.join(", ")} is on a different source, so it was not opened.`);
  }
  if (!parts.length) parts.push("The workspace read does not list a connected asset to open.");
  return {
    landId: land?.id ?? null,
    explain: parts.join(" "),
    connectedKeys,
    missingKeys,
    unresolvedIds,
  };
}

export function validateWorkspaceNames(org: string, site: string, line: string): string | null {
  const names = [org.trim(), site.trim(), line.trim()];
  if (names.some((name) => !name)) return "Enter all three names.";
  if (names.some((name) => name.length > 120)) return "Use 120 characters or fewer.";
  return null;
}

export function onboardBody(input: {
  org: string;
  site: string;
  line: string;
  it: boolean;
  language: string;
}): {
  organisation: { name: string; industry: "it" | "manufacturing"; default_language: string };
  factory: { name: string; lines: string[] };
} {
  return {
    organisation: {
      name: input.org.trim(),
      industry: input.it ? "it" : "manufacturing",
      default_language: input.language,
    },
    factory: { name: input.site.trim(), lines: [input.line.trim()] },
  };
}

export function readOnboardResult(body: unknown): { orgId: string } | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (typeof record.org_id !== "string" || !record.org_id) return null;
  return { orgId: record.org_id };
}

export function onboardRecovery(
  beforeIds: readonly string[],
  after: readonly { id: string; name: string }[],
  submittedName: string,
): { action: "select"; orgId: string } | { action: "retry" } | { action: "ambiguous"; ids: string[] } {
  const fresh = after.filter((org) => !beforeIds.includes(org.id));
  const named = fresh.filter((org) => org.name.trim() === submittedName.trim());
  if (named.length === 1) return { action: "select", orgId: named[0].id };
  if (named.length > 1) return { action: "ambiguous", ids: named.map((org) => org.id) };
  if (fresh.length > 0) return { action: "ambiguous", ids: fresh.map((org) => org.id) };
  return { action: "retry" };
}

export function readWorkspace(body: unknown): { ok: true; workspace: HomeWorkspace } | { ok: false; reason: string } {
  if (!body || typeof body !== "object") return { ok: false, reason: "Workspace was not a record." };
  const record = body as Record<string, unknown>;
  if (!Array.isArray(record.lines) || !Array.isArray(record.sources) || !Array.isArray(record.assets)) {
    return { ok: false, reason: "Workspace is missing lines, sources, or assets." };
  }
  const lines: HomeLine[] = [];
  for (const line of record.lines) {
    if (!line || typeof line !== "object") return { ok: false, reason: "A line was not a record." };
    const item = line as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id) return { ok: false, reason: "A line has no id." };
    lines.push({ id: item.id, label: typeof item.label === "string" ? displayText(item.label) : item.id });
  }
  const sources: HomeSource[] = [];
  for (const source of record.sources) {
    if (!source || typeof source !== "object") return { ok: false, reason: "A source was not a record." };
    const item = source as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id) return { ok: false, reason: "A source has no id." };
    sources.push({
      id: item.id,
      name: typeof item.name === "string" ? displayText(item.name) : item.id,
      kind: typeof item.kind === "string" ? item.kind : "",
    });
  }
  const assets: HomeAsset[] = [];
  for (const asset of record.assets) {
    if (!asset || typeof asset !== "object") return { ok: false, reason: "An asset was not a record." };
    const item = asset as Record<string, unknown>;
    if (typeof item.id !== "string" || !item.id) return { ok: false, reason: "An asset has no id." };
    if (typeof item.key !== "string") return { ok: false, reason: "An asset has no key." };
    const signals = Array.isArray(item.signals)
      ? item.signals.map(readSignal).filter((signal): signal is SignalWire => signal !== null)
      : [];
    assets.push({
      id: item.id,
      key: item.key,
      label: typeof item.label === "string" ? displayText(item.label) : item.id,
      name: typeof item.name === "string" ? displayText(item.name) : "",
      line: typeof item.line === "string" ? item.line : null,
      source: typeof item.source === "string" ? item.source : "",
      mode: typeof item.mode === "string" ? item.mode : null,
      hasModel: typeof item.has_model === "boolean" ? item.has_model : null,
      signals,
    });
  }
  return { ok: true, workspace: { lines, sources, assets } };
}

export function soleChoice(ids: readonly string[], current: string): string {
  if (current && ids.includes(current)) return current;
  if (ids.length === 1) return ids[0];
  return "";
}

export function sourceKindNote(kind: string | null, hasLine: boolean, hasSource: boolean): string {
  if (!hasLine) return "Add a line or cluster under Organization first.";
  if (!hasSource) return "No sources registered. Ask your administrator to register a feed for this workspace.";
  if (kind === "host") return "Reads CPU and memory on the machine running the API.";
  if (kind === "simulator") return "Simulated machine data from the standalone service. No physical equipment is connected.";
  return `Read-only connection · ${kind ?? ""}`;
}

/** A line that exists but is not chosen is not “no line”. A source list is not “no source”. */
export function connectionNote(input: {
  lineCount: number;
  sourceCount: number;
  lineChosen: boolean;
  sourceChosen: boolean;
  kind: string | null;
}): string {
  if (input.lineCount === 0) return sourceKindNote(null, false, false);
  if (!input.lineChosen) return "Pick one line this workspace already returned.";
  if (input.sourceCount === 0) return sourceKindNote(null, true, false);
  if (!input.sourceChosen) return "Pick one registered source. Nothing is discovered until you ask.";
  return sourceKindNote(input.kind, true, true);
}

export function workspaceIdentity(input: { name: string | null; industry: string | null }): {
  name: string;
  industryLabel: string;
} {
  if (!input.name || !input.name.trim()) {
    return { name: "No workspace yet", industryLabel: "Industry is not on this session." };
  }
  if (input.industry == null || input.industry === "") {
    return { name: input.name.trim(), industryLabel: "Industry is not on this session." };
  }
  return {
    name: input.name.trim(),
    industryLabel: input.industry === "it" ? "IT infrastructure" : "Manufacturing",
  };
}

export function nextHomeTask(input: {
  hasOrganisation: boolean;
  explicitNew: boolean;
  canConnect: boolean;
  lines: readonly { id: string }[];
  sources: readonly { id: string }[];
  assetCount: number;
  forceConnect: boolean;
  lineChosen: boolean;
  sourceChosen: boolean;
  discoveryCount: number;
  selectedCount: number;
}): HomeTask {
  const none = [] as const;
  if (!input.hasOrganisation || input.explicitNew) {
    return {
      id: "create-workspace",
      title: "Create a workspace",
      detail: "Enter the organization, site, and line. This is the existing workspace setup. Continuing submits it once. Moving between steps does not.",
      writes: none,
    };
  }
  if (input.assetCount > 0 && !input.forceConnect) {
    return {
      id: "returning",
      title: "This workspace already has equipment",
      detail: "The shapes are the records in this workspace read. Open automations, incidents, handover, or the prior overview.",
      writes: none,
    };
  }
  if (!input.canConnect) {
    return {
      id: "ask-administrator",
      title: "Ask a workspace administrator to connect a source",
      detail: "This account cannot discover or connect. No source is contacted from here.",
      writes: none,
    };
  }
  if (!input.lines.length) {
    return {
      id: "no-line",
      title: "This workspace has no line yet",
      detail: "Add a line under Organization. This page will not create a second organization.",
      writes: none,
    };
  }
  if (!input.sources.length) {
    return {
      id: "no-sources",
      title: "No sources registered",
      detail: "Ask an administrator to register a feed. This page will not start a simulator.",
      writes: none,
    };
  }
  if (!input.lineChosen) {
    return {
      id: "choose-line",
      title: "Choose an authorized line",
      detail: "Pick one line this workspace already returned.",
      writes: none,
    };
  }
  if (!input.sourceChosen || input.discoveryCount === 0) {
    return {
      id: input.sourceChosen ? "discover" : "choose-source",
      title: input.sourceChosen ? "Discover this source" : "Choose a registered source",
      detail: "The next step reads that source. It does not connect equipment.",
      writes: none,
    };
  }
  if (input.selectedCount === 0) {
    return {
      id: "select",
      title: "Inspect what was found",
      detail: "Check the source, sample time, tag, and unit. Then select equipment.",
      writes: none,
    };
  }
  return {
    id: "confirm",
    title: "Confirm the connection",
    detail: "Connect posts the selected keys once, to this source and this line.",
    writes: none,
  };
}

export function illustrationOffer(input: {
  canWriteTwins: boolean;
  assetId: string | null;
  connected: boolean;
}): { show: boolean; label: "Generate illustration"; monitoring: false; connects: false } {
  return {
    show: input.canWriteTwins && input.connected && Boolean(input.assetId),
    label: "Generate illustration",
    monitoring: false,
    connects: false,
  };
}

export function surfaceCopy(surface: Exclude<HomeSurface, "home">): {
  sourceLabel: string;
  kicker: string;
  note: string;
  connectSimulator: false;
  writes: readonly [];
} {
  const writes = [] as const;
  if (surface === "organisation") {
    return {
      sourceLabel: "Enterprise organisation",
      kicker: "Organisation",
      note: "Choosing a step here does not create an organisation. The wizard on this page is the only create path. Review roles stay on that wizard.",
      connectSimulator: false,
      writes,
    };
  }
  if (surface === "integrations") {
    return {
      sourceLabel: "Enterprise connectors",
      kicker: "Integrations",
      note: "This label does not register a gateway or a connector. Endpoint addresses stay in the existing form and are not copied here.",
      connectSimulator: false,
      writes,
    };
  }
  if (surface === "ops-onboard") {
    return {
      sourceLabel: "Operations",
      kicker: "Operations setup",
      note: "This label does not connect a simulator. Setup progress, reviewed mappings, and simulator state stay in the wizard below.",
      connectSimulator: false,
      writes,
    };
  }
  return {
    sourceLabel: "Operations",
    kicker: "Operations connections",
    note: "This label does not connect a simulator. The rows below are the connections already stored for this membership.",
    connectSimulator: false,
    writes,
  };
}

export function cardsFromWorkspace(workspace: HomeWorkspace, declared: {
  classSource: "unavailable" | "declared";
  declaredClass?: string | null;
} = { classSource: "unavailable" }): StagingCard[] {
  return stagingCards(
    workspace.assets.map((asset) => ({
      id: asset.id,
      key: asset.key || asset.id,
      label: asset.label,
      sourceId: asset.source,
      sourceName: workspace.sources.find((source) => source.id === asset.source)?.name || asset.source,
      signals: asset.signals,
      lineId: asset.line,
      declaredClass: declared.declaredClass ?? null,
      classSource: declared.classSource,
      connected: true,
      lineChosen: Boolean(asset.line),
    })),
  );
}

export function cardsFromDiscovery(
  rows: readonly { key: string; label: string; signals: SignalWire[] }[],
  source: HomeSource | undefined,
  lineChosen: boolean,
): StagingCard[] {
  return stagingCards(
    rows.map((row) => ({
      key: row.key,
      label: row.label,
      sourceId: source?.id ?? "",
      sourceName: source?.name ?? "",
      signals: row.signals,
      declaredClass: null,
      classSource: "unavailable",
      connected: false,
      lineChosen,
    })),
  );
}
