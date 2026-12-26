/** Read-only labels for a stored proposal. The editor arrives in a later phase. */

export type PipelineStatus =
  | "draft"
  | "needs_clarification"
  | "blocked"
  | "failed"
  | "waiting_baseline"
  | "cancelled"
  | "queued"
  | "running";

export function pipelineStatusLabel(status: string): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "needs_clarification":
      return "Needs clarification";
    case "blocked":
      return "Blocked";
    case "failed":
      return "Failed";
    case "waiting_baseline":
      return "Waiting for baseline";
    case "cancelled":
      return "Cancelled";
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    default:
      return "Unknown";
  }
}

export function pipelineBlocksActivation(actions: string[] | null | undefined): boolean {
  const blocked = new Set(actions ?? []);
  return blocked.has("activate") && blocked.has("incident") && blocked.has("mock_erp");
}
