/** Pure onboarding rules. Credentials are never stored here. */

export const INDUSTRY_OPTIONS = [
  { id: "automotive", label: "Automotive stamping" },
  { id: "robotics", label: "Robotic assembly" },
  { id: "other", label: "Other" },
] as const;

export type IndustryHint = (typeof INDUSTRY_OPTIONS)[number]["id"];

export const SOURCE_OPTIONS = [
  { id: "simulator", label: "Simulation", enabled: true, note: "Synthetic demo source on this server." },
  { id: "external_gateway", label: "External gateway", enabled: false, note: "Not selectable until a later phase." },
  { id: "opcua", label: "OPC-UA", enabled: false, note: "Unsupported transport." },
  { id: "mqtt", label: "MQTT", enabled: false, note: "Unsupported transport." },
] as const;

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
