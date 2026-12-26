/** Pure helpers for replay review. They do not call the network. */

export const NO_ACTIVATION_PROOF =
  "No activations in this window. That does not prove the rule is correct.";

export interface TimelinePoint {
  observedAt: string;
  value: string;
  quality: string;
  above?: boolean;
  excluded?: boolean;
  wouldOpen?: boolean;
  reset?: string | null;
  elapsedS?: number | null;
}

export function replayNotice(wouldOpen: number): string {
  if (wouldOpen === 0) return NO_ACTIVATION_PROOF;
  return "A would-open event is a prediction on this virtual clock. It does not open a live incident.";
}

export function visibleTimeline(points: TimelinePoint[], expanded: boolean): TimelinePoint[] {
  if (expanded) return points;
  return points.filter((point) => point.excluded || point.wouldOpen || point.reset).slice(0, 8);
}

export function activationHeadline(input: {
  acceptable: boolean;
  demoReference?: boolean;
  activatedRevision: number | null;
}): string {
  if (input.activatedRevision != null) return `Revision ${input.activatedRevision} is active`;
  if (!input.acceptable) return "This draft is not ready to activate";
  if (input.demoReference) return "Demo reference. Activation still needs another person.";
  return "Ready for an independent reviewer";
}
