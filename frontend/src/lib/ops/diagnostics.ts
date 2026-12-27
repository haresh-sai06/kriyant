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

export interface RecoveryCounts {
  reported: boolean;
  live: number | null;
  delayed: number | null;
  gaps: number | null;
  overflow: number | null;
  deadLetters: number | null;
  state: string;
  fixture?: boolean | null;
}

export function recoverySummary(recovery: RecoveryCounts | null | undefined): string {
  if (!recovery || !recovery.reported) return "No gateway report yet.";
  const live = recovery.live ?? "unknown";
  const delayed = recovery.delayed ?? "unknown";
  const gaps = recovery.gaps ?? "unknown";
  const overflow = recovery.overflow ?? "unknown";
  const dead = recovery.deadLetters ?? "unknown";
  const fixture = recovery.fixture ? " Fixture report." : "";
  return `Live ${live}, delayed ${delayed}, gaps ${gaps}, overflow ${overflow}, dead letters ${dead}. Connection ${recovery.state}.${fixture}`;
}
