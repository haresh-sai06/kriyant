/** Pure onboarding rules. Credentials are never stored here. */

export const INDUSTRY_OPTIONS = [
  { id: "automotive", label: "Automotive stamping" },
  { id: "robotics", label: "Robotic assembly" },
  { id: "other", label: "Other" },
] as const;

export type IndustryHint = (typeof INDUSTRY_OPTIONS)[number]["id"];

export const SOURCE_OPTIONS = [
  { id: "simulator", label: "Simulation", enabled: true, note: "Synthetic demo source on this server.", sourceRef: null as string | null },
] as const;

export interface AdapterCatalogItem {
  id: string;
  adapter: string;
  label: string;
  sourceRef: string;
  note: string;
  installed: boolean;
  fixture?: boolean;
}

/** Only the simulator and adapters the server says are installed. */
export function selectableSources(catalog: AdapterCatalogItem[]) {
  const sources: { id: string; label: string; enabled: boolean; note: string; sourceRef: string | null; fixture: boolean }[] = [
    { id: "simulator", label: "Simulation", enabled: true, note: "Synthetic demo source on this server.", sourceRef: null, fixture: true },
  ];
  for (const item of catalog) {
    if (!item.installed || !item.sourceRef.startsWith("fixture:")) continue;
    sources.push({
      id: item.id,
      label: item.label,
      enabled: true,
      note: `${item.note} Fixture source ${item.sourceRef}.`,
      sourceRef: item.sourceRef,
      fixture: true,
    });
  }
  return sources;
}

export interface MappingPoint {
  deviceKey: string;
  tag: string;
  unit: string;
  scale?: number;
  quality?: "good" | "bad" | "uncertain";
}

/** Client-side check before import. Missing unit, scale, or quality is an error, not a default. */
export function validateMappingText(text: string): { points: MappingPoint[]; errors: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { points: [], errors: ["Mapping import must be JSON."] };
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { points: [], errors: ["Mapping import is empty."] };
  }
  const points: MappingPoint[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  parsed.forEach((row, index) => {
    if (!row || typeof row !== "object") {
      errors.push(`Row ${index + 1} is not an object.`);
      return;
    }
    const record = row as Record<string, unknown>;
    const deviceKey = typeof record.deviceKey === "string" ? record.deviceKey.trim() : "";
    const tag = typeof record.tag === "string" ? record.tag.trim() : "";
    const unit = typeof record.unit === "string" ? record.unit.trim() : "";
    if (!deviceKey || !tag) {
      errors.push(`Row ${index + 1} needs a device and a tag.`);
      return;
    }
    const identity = `${deviceKey}/${tag}`;
    if (seen.has(identity)) {
      errors.push(`Row ${index + 1} repeats ${identity}.`);
      return;
    }
    seen.add(identity);
    if (!unit) {
      errors.push(`Row ${index + 1} needs a unit. Scale and quality are not invented.`);
      return;
    }
    const point: MappingPoint = { deviceKey, tag, unit };
    if ("scale" in record && record.scale != null) {
      if (typeof record.scale !== "number" || !Number.isFinite(record.scale)) {
        errors.push(`Row ${index + 1} has a non-finite scale.`);
        return;
      }
      point.scale = record.scale;
    }
    if (record.quality != null) {
      if (record.quality !== "good" && record.quality !== "bad" && record.quality !== "uncertain") {
        errors.push(`Row ${index + 1} has a quality value the map does not recognize.`);
        return;
      }
      point.quality = record.quality;
    }
    points.push(point);
  });
  return { points, errors };
}

export const SCENARIO_OPTIONS = [
  "normal",
  "gradual_rise",
  "sustained_high",
  "bad_quality",
  "dropout",
  "recovery",
  "mode_change",
] as const;

export function wizardStep(lifecycle: string | null | undefined): 1 | 2 | 3 | 4 | 5 {
  if (!lifecycle) return 1;
  if (lifecycle === "named") return 2;
  if (lifecycle === "tested" || lifecycle === "discovering") return 3;
  if (lifecycle === "discovered" || lifecycle === "paused") return 4;
  if (lifecycle === "observing" || lifecycle === "needs_mapping") return 5;
  return 3;
}

export function industryLabel(hint: string | null | undefined): string {
  return INDUSTRY_OPTIONS.find((item) => item.id === hint)?.label ?? "Other";
}

export function setupHref(connectionId: string): string {
  return `/ops/onboard/${encodeURIComponent(connectionId)}`;
}

export function needsResume(lifecycle: string | null | undefined): boolean {
  return lifecycle !== "discovered" && lifecycle !== "paused";
}
