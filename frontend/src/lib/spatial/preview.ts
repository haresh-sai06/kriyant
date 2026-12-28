/**
 * Session-only spatial preview preference.
 * No fetch, no timer, no microphone, and no global listener.
 * Classic is the only result when storage cannot be read or written.
 */

export const SPATIAL_PREVIEW_DEFAULT = "classic" as const;

export const SPATIAL_PARAM = "spatial";

export const SPATIAL_STORAGE_PREFIX = "kriyant.spatial.";

export const PREVIEW_FLAG_KEY = "kriyant.spatial.preview";

export const FACTORY_PREVIEW_PATH = "/factory";

export const FACTORY_TITLE_ID = "factory-floor-title";

export const CLASSIC_BUTTON_ID = "spatial-classic-view";

export const INSPECT_BUTTON_ID = "spatial-inspect-selection";

export const INSPECTOR_ID = "spatial-inspector";

/** Live chrome, read from workspace.css and enterprise.css. Spatial layers stay under the ribbon. */
export const STACKING = {
  stageContent: 1,
  inspector: 2,
  ribbon: 30,
  terminal: 60,
  commandPalette: 90,
  accountDialog: "native-top-layer",
} as const;

/**
 * Chords already owned by EnterpriseProvider.
 * Spatial preview registers none of these, and it does not register a microphone chord.
 */
export const SHORTCUT_OWNERS = [
  { chord: "mod+k", owner: "command-palette" },
  { chord: "mod+`", owner: "web-terminal" },
] as const;

export const MICROPHONE_SHORTCUT = null;

/** Empty while classic. The inspector keydown listener exists only while that sheet is open. */
export const SPATIAL_GLOBAL_CHORDS: readonly string[] = [];

export const FOCUS_RING = "2px solid var(--ink, #10272a)";

export const WITHHELD_FIELDS = ["status", "archetype", "position"] as const;

export const WITHHELD_REASON =
  "Reported status, archetype, and position are not shown. The factory client can rewrite those fields before this preview reads the asset.";

export const PREVIEW_STORAGE_FAILURE =
  "Spatial preview stayed off because this browser did not keep the session preference. Classic factory view is unchanged.";

export const PREVIEW_CHUNK_FAILURE =
  "Spatial preview did not load. Classic factory view is unchanged. No second factory request was started.";

export type PreviewPreference = "classic" | "preview";

export type PreviewReason =
  | "query-on"
  | "query-off"
  | "stored-on"
  | "default"
  | "storage-failed"
  | "unrecognized-query";

export interface PreviewDecision {
  preference: PreviewPreference;
  search: string;
  searchChanged: boolean;
  reason: PreviewReason;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  listKeys?: () => string[];
  length?: number;
  key?: (index: number) => string | null;
}

export interface PreviewAssetRef {
  id: string;
  code: string;
  name: string;
  lastSeen: string;
}

export type TwinFetchMode = "LIVE" | "OFFLINE" | "LOADING";

export type EvidenceReading =
  | { state: "shown"; iso: string; epochMs: number; unit: "iso-8601" | "unix-seconds" | "unix-milliseconds" }
  | { state: "absent"; reason: "missing" | "not-a-timestamp" };

export interface InspectorSession {
  orgId: string;
  assetId: string | null;
  open: boolean;
  returnFocusId: string | null;
}

export interface EscapeLayers {
  accountDialog: boolean;
  commandPalette: boolean;
  terminal: boolean;
  inspector: boolean;
}

export type EscapeOwner = "account-dialog" | "command-palette" | "web-terminal" | "spatial-inspector";

interface ParsedSearch {
  present: boolean;
  value: string | null;
  rest: string;
}

export function shortcutOwner(chord: string): "command-palette" | "web-terminal" | null {
  if (chord === "mod+k") return "command-palette";
  if (chord === "mod+`") return "web-terminal";
  return null;
}

export function escapeOwner(layers: EscapeLayers): EscapeOwner | null {
  if (layers.accountDialog) return "account-dialog";
  if (layers.commandPalette) return "command-palette";
  if (layers.terminal) return "web-terminal";
  if (layers.inspector) return "spatial-inspector";
  return null;
}

export function shouldMountFactoryPreview(pathname: string, preference: PreviewPreference): boolean {
  return pathname === FACTORY_PREVIEW_PATH && preference === "preview";
}

export function focusTargetFor(action: "close-inspector" | "exit-preview"): string {
  return action === "close-inspector" ? INSPECT_BUTTON_ID : FACTORY_TITLE_ID;
}

export function applyFocusRing(node: HTMLElement): void {
  node.style.outline = FOCUS_RING;
  node.style.outlineOffset = "3px";
  node.focus();
  const clear = () => {
    node.style.outline = "";
    node.style.outlineOffset = "";
    node.removeEventListener("blur", clear);
  };
  node.addEventListener("blur", clear);
}

export function inspectorAfterOrgChange(session: InspectorSession, nextOrgId: string): InspectorSession {
  if (session.orgId === nextOrgId) return session;
  return { orgId: nextOrgId, assetId: null, open: false, returnFocusId: null };
}

export function assetInScope<T>(orgId: string, boundOrg: string, asset: T | null): T | null {
  if (orgId !== boundOrg) return null;
  return asset;
}

/** Drops the asset that was on screen when the organisation changed, even if the id string matches. */
export function scopedPreviewAsset<T extends { id: string }>(input: {
  orgId: string;
  boundOrg: string;
  droppedId: string | null;
  asset: T | null;
}): T | null {
  if (input.orgId !== input.boundOrg) return null;
  if (input.droppedId !== null && input.asset?.id === input.droppedId) return null;
  return input.asset;
}

export function presentFactoryAsset(
  asset: { id?: string; code?: string; name?: string; lastSeen?: string } | null | undefined,
): PreviewAssetRef | null {
  if (!asset || typeof asset.id !== "string" || asset.id.length === 0) return null;
  return {
    id: asset.id,
    code: typeof asset.code === "string" && asset.code ? asset.code : asset.id,
    name: typeof asset.name === "string" && asset.name ? asset.name : asset.id,
    lastSeen: typeof asset.lastSeen === "string" ? asset.lastSeen : "",
  };
}

export function sourceCopy(mode: TwinFetchMode): { title: string; short: string; detail: string } {
  if (mode === "LIVE") {
    return {
      title: "Enterprise twin",
      short: "Fetch live",
      detail: "The factory fetch succeeded. A live fetch is not a motor state and not an enterprise-live reading.",
    };
  }
  if (mode === "OFFLINE") {
    return {
      title: "Enterprise twin",
      short: "Fetch offline",
      detail: "The factory fetch failed. This preview did not start another request.",
    };
  }
  return {
    title: "Enterprise twin",
    short: "Still loading",
    detail: "The factory page is still loading this organisation. This preview does not poll.",
  };
}

export function selectionMarker(asset: PreviewAssetRef | null): { kind: "selected" | "none"; label: string } {
  if (!asset) return { kind: "none", label: "Nothing selected" };
  return { kind: "selected", label: "Selected" };
}

export function readEvidenceTime(raw: string | null | undefined): EvidenceReading {
  if (raw == null) return { state: "absent", reason: "missing" };
  const trimmed = raw.trim();
  if (!trimmed) return { state: "absent", reason: "missing" };
  if (/^\d{10}$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return shown(seconds * 1000, "unix-seconds");
  }
  if (/^\d{13}$/.test(trimmed)) {
    return shown(Number(trimmed), "unix-milliseconds");
  }
  const iso = parseIsoTimestamp(trimmed);
  if (iso == null) return { state: "absent", reason: "not-a-timestamp" };
  return shown(iso, "iso-8601");
}

export function formatEvidenceLabel(reading: EvidenceReading): string {
  if (reading.state === "absent") return "No evidence time";
  return `${reading.iso.replace("T", " ").replace(".000Z", "Z")} · ${reading.unit}`;
}

export function evidenceDetail(reading: EvidenceReading): string {
  if (reading.state === "shown") return "From the asset already loaded by the factory page. Not a new request.";
  if (reading.reason === "missing") return "This asset has no last-seen value.";
  return "The loaded last-seen value is not a timestamp. Placeholders such as Synced are not evidence times.";
}

export function hrefWithSearch(pathname: string, search: string, hash: string): string {
  const query = search === "" || search === "?" ? "" : search.startsWith("?") ? search : `?${search}`;
  const fragment = hash === "" || hash === "#" ? "" : hash.startsWith("#") ? hash : `#${hash}`;
  return `${pathname}${query}${fragment}`;
}

export function clearPreviewStorage(store: KeyValueStore): boolean {
  let keys: string[] = [];
  try {
    keys = collectKeys(store).filter((key) => key.startsWith(SPATIAL_STORAGE_PREFIX));
  } catch {
    return false;
  }
  try {
    for (const key of keys) store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function browserSessionStorage(): KeyValueStore | null {
  if (typeof window === "undefined") return null;
  try {
    const store = window.sessionStorage;
    const probe = `${SPATIAL_STORAGE_PREFIX}probe`;
    store.setItem(probe, "1");
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

export function resolvePreviewNavigation(search: string, storage: KeyValueStore | null): PreviewDecision {
  const parsed = parseSearch(search);
  if (!storage) return storageFailed(parsed, search);
  let stored: string | null;
  try {
    stored = storage.getItem(PREVIEW_FLAG_KEY);
  } catch {
    return storageFailed(parsed, search);
  }
  if (parsed.value === "0") {
    const cleared = clearPreviewStorage(storage);
    return {
      preference: "classic",
      search: parsed.rest,
      searchChanged: parsed.rest !== search,
      reason: cleared ? "query-off" : "storage-failed",
    };
  }
  if (parsed.value === "1") {
    try {
      storage.setItem(PREVIEW_FLAG_KEY, "1");
    } catch {
      return storageFailed(parsed, search);
    }
    return {
      preference: "preview",
      search: parsed.rest,
      searchChanged: parsed.rest !== search,
      reason: "query-on",
    };
  }
  if (parsed.present) {
    if (stored === "1") {
      return { preference: "preview", search, searchChanged: false, reason: "stored-on" };
    }
    return { preference: "classic", search, searchChanged: false, reason: "unrecognized-query" };
  }
  if (stored === "1") {
    return { preference: "preview", search, searchChanged: false, reason: "stored-on" };
  }
  return { preference: "classic", search, searchChanged: false, reason: "default" };
}

export function forceClassicNavigation(search: string, storage: KeyValueStore | null): PreviewDecision {
  const parsed = parseSearch(search);
  const cleared = storage ? clearPreviewStorage(storage) : false;
  const next = parsed.present ? parsed.rest : search;
  return {
    preference: "classic",
    search: next,
    searchChanged: next !== search,
    reason: storage && cleared ? "query-off" : "storage-failed",
  };
}

function shown(epochMs: number, unit: "iso-8601" | "unix-seconds" | "unix-milliseconds"): EvidenceReading {
  return { state: "shown", epochMs, iso: new Date(epochMs).toISOString(), unit };
}

function parseIsoTimestamp(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  if (match[7] === "Z") {
    const date = new Date(ms);
    if (date.getUTCFullYear() !== Number(match[1])) return null;
    if (date.getUTCMonth() + 1 !== Number(match[2])) return null;
    if (date.getUTCDate() !== Number(match[3])) return null;
    if (date.getUTCHours() !== Number(match[4])) return null;
    if (date.getUTCMinutes() !== Number(match[5])) return null;
    if (date.getUTCSeconds() !== Number(match[6])) return null;
  }
  return ms;
}

function parseSearch(search: string): ParsedSearch {
  const body = search.startsWith("?") ? search.slice(1) : search;
  if (!body) return { present: false, value: null, rest: search.startsWith("?") ? "" : search };
  const parts = body.split("&");
  let present = false;
  let value: string | null = null;
  const kept: string[] = [];
  for (const part of parts) {
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    let key = rawKey;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, " "));
    } catch {
      key = rawKey;
    }
    if (key === SPATIAL_PARAM) {
      present = true;
      const rawVal = eq === -1 ? "" : part.slice(eq + 1);
      try {
        value = decodeURIComponent(rawVal.replace(/\+/g, " "));
      } catch {
        value = rawVal;
      }
      continue;
    }
    kept.push(part);
  }
  if (!present) return { present: false, value: null, rest: search };
  return { present: true, value, rest: kept.length ? `?${kept.join("&")}` : "" };
}

function storageFailed(parsed: ParsedSearch, search: string): PreviewDecision {
  const strip = parsed.value === "0" || parsed.value === "1";
  const next = strip ? parsed.rest : search;
  return {
    preference: "classic",
    search: next,
    searchChanged: next !== search,
    reason: "storage-failed",
  };
}

function collectKeys(store: KeyValueStore): string[] {
  if (typeof store.listKeys === "function") return store.listKeys();
  if (typeof store.length === "number" && typeof store.key === "function") {
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key) keys.push(key);
    }
    return keys;
  }
  return [PREVIEW_FLAG_KEY];
}
