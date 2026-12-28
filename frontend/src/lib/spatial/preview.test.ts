import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  CLASSIC_BUTTON_ID,
  FACTORY_PREVIEW_PATH,
  FACTORY_TITLE_ID,
  FOCUS_RING,
  INSPECT_BUTTON_ID,
  MICROPHONE_SHORTCUT,
  PREVIEW_FLAG_KEY,
  SPATIAL_GLOBAL_CHORDS,
  SPATIAL_PREVIEW_DEFAULT,
  SPATIAL_STORAGE_PREFIX,
  STACKING,
  WITHHELD_FIELDS,
  applyFocusRing,
  assetInScope,
  browserSessionStorage,
  clearPreviewStorage,
  escapeOwner,
  evidenceDetail,
  forceClassicNavigation,
  formatEvidenceLabel,
  hrefWithSearch,
  inspectorAfterOrgChange,
  presentFactoryAsset,
  readEvidenceTime,
  resolvePreviewNavigation,
  scopedPreviewAsset,
  selectionMarker,
  shortcutOwner,
  shouldMountFactoryPreview,
  sourceCopy,
  type InspectorSession,
  type KeyValueStore,
} from "./preview.ts";

const here = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(here, "../../..");

function memoryStore(initial: Record<string, string> = {}, mode: "ok" | "read-fail" | "write-fail" = "ok"): KeyValueStore {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      if (mode === "read-fail") throw new Error("read");
      return map.has(key) ? map.get(key) ?? null : null;
    },
    setItem(key, value) {
      if (mode === "write-fail") throw new Error("write");
      map.set(key, value);
    },
    removeItem(key) {
      if (mode === "write-fail") throw new Error("write");
      map.delete(key);
    },
    listKeys() {
      if (mode === "read-fail") throw new Error("read");
      return [...map.keys()];
    },
  };
}

function read(relative: string): string {
  return readFileSync(join(frontendRoot, relative), "utf8");
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      sourceFiles(full, out);
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

test("preview defaults to classic and a full reload without a stored flag stays classic", () => {
  assert.equal(SPATIAL_PREVIEW_DEFAULT, "classic");
  assert.equal(browserSessionStorage(), null);
  const fresh = memoryStore();
  const decision = resolvePreviewNavigation("", fresh);
  assert.equal(decision.preference, "classic");
  assert.equal(decision.reason, "default");
  assert.equal(decision.searchChanged, false);
  assert.equal(shouldMountFactoryPreview("/factory", decision.preference), false);
  assert.equal(shouldMountFactoryPreview("/", "preview"), false);
  assert.equal(shouldMountFactoryPreview("/factory/", "preview"), false);
  assert.equal(shouldMountFactoryPreview(FACTORY_PREVIEW_PATH, "preview"), true);
});

test("spatial=1 enables, strips only that parameter, and keeps the hash", () => {
  const store = memoryStore({ "kriyant-theme": "dark", "kriyant-active-org-id": "org-a" });
  const page = { machines: [{ id: "asset-1" }], selectedId: "asset-1", viewMode: "split" };
  const before = JSON.stringify(page);
  const decision = resolvePreviewNavigation("?view=rules&spatial=1&asset=M-12", store);
  assert.equal(decision.preference, "preview");
  assert.equal(decision.reason, "query-on");
  assert.equal(decision.search, "?view=rules&asset=M-12");
  assert.equal(decision.searchChanged, true);
  assert.equal(store.getItem(PREVIEW_FLAG_KEY), "1");
  assert.equal(store.getItem("kriyant-theme"), "dark");
  assert.equal(hrefWithSearch("/factory", decision.search, "#graph"), "/factory?view=rules&asset=M-12#graph");
  assert.equal(JSON.stringify(page), before);
  const encoded = resolvePreviewNavigation("?q=a%20b&spatial=1", memoryStore());
  assert.equal(encoded.search, "?q=a%20b");
});

test("a later reload in the same session keeps preview, and spatial=0 clears it", () => {
  const store = memoryStore();
  const enabled = resolvePreviewNavigation("?spatial=1", store);
  assert.equal(enabled.search, "");
  const reloaded = resolvePreviewNavigation("", store);
  assert.equal(reloaded.preference, "preview");
  assert.equal(reloaded.reason, "stored-on");
  assert.equal(reloaded.searchChanged, false);
  store.setItem(`${SPATIAL_STORAGE_PREFIX}inspector`, "asset-1");
  const disabled = resolvePreviewNavigation("?foo=1&spatial=0", store);
  assert.equal(disabled.preference, "classic");
  assert.equal(disabled.reason, "query-off");
  assert.equal(disabled.search, "?foo=1");
  assert.equal(store.getItem(PREVIEW_FLAG_KEY), null);
  assert.equal(store.getItem(`${SPATIAL_STORAGE_PREFIX}inspector`), null);
  const exitStore = memoryStore({ [PREVIEW_FLAG_KEY]: "1", "kriyant-lang": "en-IN" });
  const exited = forceClassicNavigation("?spatial=1", exitStore);
  assert.equal(exited.preference, "classic");
  assert.equal(exited.search, "");
  assert.equal(exited.reason, "query-off");
  assert.equal(exitStore.getItem(PREVIEW_FLAG_KEY), null);
  assert.equal(exitStore.getItem("kriyant-lang"), "en-IN");
});

test("the last spatial parameter wins, and an unrecognized value does not enable preview", () => {
  const off = resolvePreviewNavigation("?spatial=1&spatial=0", memoryStore({ [PREVIEW_FLAG_KEY]: "1" }));
  assert.equal(off.preference, "classic");
  assert.equal(off.search, "");
  const on = resolvePreviewNavigation("?spatial=0&spatial=1", memoryStore());
  assert.equal(on.preference, "preview");
  assert.equal(on.search, "");
  const odd = resolvePreviewNavigation("?spatial=yes&foo=1", memoryStore());
  assert.equal(odd.preference, "classic");
  assert.equal(odd.reason, "unrecognized-query");
  assert.equal(odd.search, "?spatial=yes&foo=1");
  assert.equal(odd.searchChanged, false);
});

test("storage failure stays classic and does not throw", () => {
  const missing = resolvePreviewNavigation("?foo=1&spatial=1", null);
  assert.equal(missing.preference, "classic");
  assert.equal(missing.reason, "storage-failed");
  assert.equal(missing.search, "?foo=1");
  const readFail = resolvePreviewNavigation("?spatial=1", memoryStore({ [PREVIEW_FLAG_KEY]: "1" }, "read-fail"));
  assert.equal(readFail.preference, "classic");
  assert.equal(readFail.reason, "storage-failed");
  const writeFail = resolvePreviewNavigation("?spatial=1", memoryStore({}, "write-fail"));
  assert.equal(writeFail.preference, "classic");
  assert.equal(writeFail.reason, "storage-failed");
  const cleared = forceClassicNavigation("?spatial=1", null);
  assert.equal(cleared.preference, "classic");
  assert.equal(cleared.reason, "storage-failed");
});

test("logout clear removes spatial keys and leaves theme and organisation storage", () => {
  const store = memoryStore({
    "kriyant-theme": "dark",
    "kriyant-active-org-id": "org-a",
    [PREVIEW_FLAG_KEY]: "1",
    [`${SPATIAL_STORAGE_PREFIX}note`]: "asset-1",
  });
  assert.equal(clearPreviewStorage(store), true);
  assert.equal(store.getItem(PREVIEW_FLAG_KEY), null);
  assert.equal(store.getItem(`${SPATIAL_STORAGE_PREFIX}note`), null);
  assert.equal(store.getItem("kriyant-theme"), "dark");
  assert.equal(store.getItem("kriyant-active-org-id"), "org-a");
  assert.equal(resolvePreviewNavigation("", store).preference, "classic");
});

test("changing organisation clears an open inspector immediately, including a repeated id", () => {
  const open: InspectorSession = {
    orgId: "org-a",
    assetId: "asset-1",
    open: true,
    returnFocusId: INSPECT_BUTTON_ID,
  };
  const same = inspectorAfterOrgChange(open, "org-a");
  assert.equal(same, open);
  const next = inspectorAfterOrgChange(open, "org-b");
  assert.deepEqual(next, { orgId: "org-b", assetId: null, open: false, returnFocusId: null });
  const rapid = inspectorAfterOrgChange(next, "org-c");
  assert.equal(rapid.open, false);
  assert.equal(rapid.assetId, null);
  assert.equal(rapid.orgId, "org-c");
  const asset = { id: "asset-1", code: "M-12", name: "Press", lastSeen: "Synced" };
  assert.equal(assetInScope("org-b", "org-a", asset), null);
  assert.equal(assetInScope("org-a", "org-a", asset), asset);
  assert.equal(scopedPreviewAsset({ orgId: "org-b", boundOrg: "org-b", droppedId: "asset-1", asset }), null);
  assert.deepEqual(scopedPreviewAsset({ orgId: "org-b", boundOrg: "org-b", droppedId: "asset-1", asset: { ...asset, id: "asset-2" } }), {
    ...asset,
    id: "asset-2",
  });
});

test("the preview asset omits coerced status, archetype, and position", () => {
  const shown = presentFactoryAsset({
    id: "asset-1",
    code: "M-12",
    name: "Press",
    lastSeen: "Synced",
    status: "healthy",
    archetype: "press",
    position: { x: 1, z: 2 },
  });
  assert.deepEqual(shown, { id: "asset-1", code: "M-12", name: "Press", lastSeen: "Synced" });
  assert.equal(shown && "status" in shown, false);
  assert.equal(presentFactoryAsset(null), null);
  assert.equal(presentFactoryAsset({ id: "" }), null);
  assert.deepEqual(WITHHELD_FIELDS, ["status", "archetype", "position"]);
  assert.equal(selectionMarker(shown).kind, "selected");
  assert.equal(selectionMarker(null).label, "Nothing selected");
  assert.match(sourceCopy("LIVE").detail, /not a motor state/);
  assert.match(sourceCopy("OFFLINE").detail, /did not start another request/);
  assert.match(sourceCopy("LOADING").detail, /does not poll/);
});

test("evidence time accepts real timestamps and rejects factory placeholders", () => {
  assert.equal(readEvidenceTime(null).state, "absent");
  assert.equal(readEvidenceTime("").state, "absent");
  assert.equal(readEvidenceTime("Synced").state, "absent");
  assert.equal(readEvidenceTime("Awaiting telemetry").state, "absent");
  assert.equal(readEvidenceTime("2026-06-15").state, "absent");
  assert.equal(readEvidenceTime("2026-13-01T00:00:00Z").state, "absent");
  const iso = readEvidenceTime("2026-06-15T12:00:00.000Z");
  assert.equal(iso.state, "shown");
  if (iso.state === "shown") {
    assert.equal(iso.epochMs, Date.parse("2026-06-15T12:00:00.000Z"));
    assert.equal(iso.unit, "iso-8601");
    assert.match(formatEvidenceLabel(iso), /2026-06-15 12:00:00Z/);
  }
  const unix = readEvidenceTime("0000000000");
  assert.equal(unix.state, "shown");
  if (unix.state === "shown") assert.equal(unix.epochMs, 0);
  assert.equal(readEvidenceTime("0").state, "absent");
  assert.match(evidenceDetail(readEvidenceTime("Synced")), /Synced/);
});

test("palette, terminal, and microphone do not share a shortcut, and escape has one owner", () => {
  assert.equal(shortcutOwner("mod+k"), "command-palette");
  assert.equal(shortcutOwner("mod+`"), "web-terminal");
  assert.equal(shortcutOwner("mod+m"), null);
  assert.equal(MICROPHONE_SHORTCUT, null);
  assert.deepEqual(SPATIAL_GLOBAL_CHORDS, []);
  assert.equal(new Set([shortcutOwner("mod+k"), shortcutOwner("mod+`"), MICROPHONE_SHORTCUT]).size, 3);
  assert.equal(escapeOwner({ accountDialog: true, commandPalette: true, terminal: true, inspector: true }), "account-dialog");
  assert.equal(escapeOwner({ accountDialog: false, commandPalette: true, terminal: true, inspector: true }), "command-palette");
  assert.equal(escapeOwner({ accountDialog: false, commandPalette: false, terminal: true, inspector: true }), "web-terminal");
  assert.equal(escapeOwner({ accountDialog: false, commandPalette: false, terminal: false, inspector: true }), "spatial-inspector");
  assert.equal(escapeOwner({ accountDialog: false, commandPalette: false, terminal: false, inspector: false }), null);
  assert.deepEqual(
    [STACKING.stageContent, STACKING.inspector, STACKING.ribbon, STACKING.terminal, STACKING.commandPalette],
    [1, 2, 30, 60, 90],
  );
  assert.equal(STACKING.accountDialog, "native-top-layer");
});

test("closing the inspector and leaving preview name the focus targets", () => {
  assert.equal(INSPECT_BUTTON_ID, "spatial-inspect-selection");
  assert.equal(CLASSIC_BUTTON_ID, "spatial-classic-view");
  assert.equal(FACTORY_TITLE_ID, "factory-floor-title");
  const events = new Map<string, () => void>();
  let focused = false;
  const node = {
    style: { outline: "", outlineOffset: "" },
    focus() {
      focused = true;
    },
    addEventListener(type: string, listener: () => void) {
      events.set(type, listener);
    },
    removeEventListener(type: string) {
      events.delete(type);
    },
  };
  applyFocusRing(node as unknown as HTMLElement);
  assert.equal(focused, true);
  assert.equal(node.style.outline, FOCUS_RING);
  events.get("blur")?.();
  assert.equal(node.style.outline, "");
  assert.equal(events.has("blur"), false);
});

test("classic shell stays single and the preview chunk is not on the classic import path", () => {
  const shell = read("src/components/chrome/EnterpriseShell.tsx");
  const layout = read("src/app/layout.tsx");
  const page = read("src/app/factory/page.tsx");
  const session = read("src/components/Session.tsx");
  const slot = read("src/components/spatial/SpatialPreviewSlot.tsx");
  const frame = read("src/components/spatial/FactoryPreview.tsx");
  const sync = read("src/lib/spatial/usePreview.tsx");
  const css = read("src/components/spatial/spatial.module.css");
  assert.equal(shell.match(/<main\b/g)?.length, 1);
  assert.match(shell, /key=\{orgId\}/);
  assert.doesNotMatch(shell, /spatial/);
  assert.doesNotMatch(layout, /spatial/);
  assert.match(session, /clearPreviewStorage/);
  assert.match(session, /clearSpatialPreview\(\)/);
  assert.match(page, /SpatialPreviewSlot/);
  assert.match(page, /selectedId \? machines\.find/);
  assert.doesNotMatch(page, /\?\? machines\[0\]/);
  assert.match(page, /id=\{FACTORY_TITLE_ID\}/);
  assert.doesNotMatch(page, /from "@\/components\/spatial\/FactoryPreview"/);
  const enabledAt = slot.indexOf("if (!enabled)");
  const importAt = slot.indexOf('import("./FactoryPreview")');
  assert.ok(enabledAt >= 0 && importAt > enabledAt);
  assert.match(frame, /Classic view/);
  assert.doesNotMatch(frame, /<main\b|<header\b|AccountMenu|fetch\(|getUserMedia|setInterval|twinApi/);
  assert.match(frame, /if \(!sheetOpen\) return;/);
  assert.match(sync, /window\.history\.state/);
  assert.match(sync, /replaceState/);
  assert.doesNotMatch(sync, /useRouter|addEventListener|fetch\(/);
  const indexes = [...css.matchAll(/z-index:\s*(\d+)/g)].map((match) => Number(match[1]));
  assert.ok(indexes.length >= 2);
  for (const value of indexes) assert.ok(value <= STACKING.inspector);
  assert.match(css, /max-width:\s*1099px/);
  assert.match(css, /max-width:\s*767px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /forced-colors/);
  assert.doesNotMatch(css, /(^|\n)\s*\*\s*\{/);

  const mentions = sourceFiles(join(frontendRoot, "src")).filter((file) => {
    if (file.endsWith("preview.test.ts")) return false;
    const source = readFileSync(file, "utf8");
    return source.includes('"./FactoryPreview"') || source.includes("function FactoryPreview") || source.includes("mod.FactoryPreview");
  });
  const names = mentions.map((file) => file.split(/[\\/]/).pop()).sort();
  assert.deepEqual(names, ["FactoryPreview.tsx", "SpatialPreviewSlot.tsx"]);
});
