/** Pure helpers for mapping review. No credentials and no network. */

export type MappingBand = "exact" | "suggested" | "unresolved";

export interface ReviewCandidate {
  candidateId: string;
  revision: number;
  deviceKey: string;
  tagKey: string;
  displayLabel: string;
  rawPath: string;
  declaredUnit: string | null;
  canonical: string | null;
  canonicalUnit: string | null;
  band: MappingBand;
  issues: string[];
  question: string | null;
  reason: string | null;
  include: boolean;
  mappingState: string;
  examples: { value: string; unit: string | null; observedAt?: string }[];
  suggestedClass: string | null;
}

export interface ReviewDevice {
  deviceKey: string;
  displayLabel: string;
  suggestedClass: string | null;
  mappedTags: string[];
  unresolvedIssues: string[];
  candidates: ReviewCandidate[];
}

export interface DiscoveryReport {
  streaming: number;
  awaitingData: number;
  needsMapping: number;
  analysisQueued: number;
  profiles: number;
  productionConnectionConfirmed: boolean;
  plantPath: string;
  demo: boolean;
  identity: string;
}

export function plantHref(discoveryId: string, bucket: string): string {
  const query = new URLSearchParams({ discovery: discoveryId, bucket });
  return `/ops/plant?${query.toString()}`;
}

export function sparklinePath(values: number[], width = 120, height = 28): string {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length === 0) return "";
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min || 1;
  return finite
    .map((value, index) => {
      const x = finite.length === 1 ? 0 : (index / (finite.length - 1)) * width;
      const y = height - ((value - min) / span) * (height - 2) - 1;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

export function exampleValues(candidate: ReviewCandidate): number[] {
  return candidate.examples
    .map((point) => Number(point.value))
    .filter((value) => Number.isFinite(value));
}

export function deviceBucket(device: ReviewDevice, reportStreaming: boolean): "streaming" | "awaiting" | "mapping" | "analysis" {
  const open = device.candidates.filter((item) => item.mappingState !== "confirmed" && item.mappingState !== "rejected");
  const confirmed = device.candidates.some((item) => item.mappingState === "confirmed");
  if (open.length > 0 && !confirmed) return "mapping";
  if (confirmed && reportStreaming) return "streaming";
  if (confirmed) return "awaiting";
  return "mapping";
}
