/** Display freshness is separate from the fixed 15-second excursion gap. */

export const EXCURSION_GAP_S = 15;

export function readingIsStale(ageSeconds: number | null, staleAfterS: number): boolean {
  if (ageSeconds == null || !Number.isFinite(ageSeconds) || !Number.isFinite(staleAfterS)) return false;
  return ageSeconds > staleAfterS;
}

export type DiagnosticsEvents = {
  processed: number;
  duplicate: number;
  quarantined: number;
  rejected: number;
};

export function eventSummary(events: DiagnosticsEvents): string {
  return `${events.processed} processed, ${events.duplicate} duplicate, ${events.quarantined} quarantined, ${events.rejected} rejected`;
}
