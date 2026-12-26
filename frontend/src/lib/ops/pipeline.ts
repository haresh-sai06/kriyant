/** Labels, data-flow layout, and draft edits. Equipment topology is not used here. */

import type { FlowEdge, FlowNode, OpsPipelineSummary } from "./client";

/** Same one-decimal polyline encoding as plant `pointsAttr`. Data flow is not equipment topology. */
function flowPoints(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
}

export type { FlowEdge, FlowNode };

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
    case "completed":
      return "Completed";
    case "partial":
      return "Partial";
    case "rejected":
      return "Rejected";
    default:
      return "Unknown";
  }
}

export function pipelineBlocksActivation(actions: string[] | null | undefined): boolean {
  const blocked = new Set(actions ?? []);
  return blocked.has("activate") && blocked.has("incident") && blocked.has("mock_erp");
}

export function recordKindLabel(kind: string | null | undefined): string {
  switch (kind) {
    case "analysis":
      return "Analysis job";
    case "active":
      return "Active deployment";
    case "rejected":
      return "Rejected revision";
    default:
      return "Pipeline draft";
  }
}

export interface FlowGraph {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

const LIBRARY = [
  "signal_source",
  "quality_gate",
  "mode_selector",
  "sustained_above",
  "linear_trend",
  "robust_deviation",
  "cycle_aggregation",
  "advisory",
  "existing_evidence",
  "incident",
  "mock_erp",
] as const;

export function blockLibrary(): readonly string[] {
  return LIBRARY;
}

export function supportFor(kind: string): { support: string; runs: false; reason: string } {
  if (kind === "sustained_above") {
    return {
      support: "worker_candidate",
      runs: false,
      reason: "The excursion worker can evaluate this path after a later approval. Saving the draft does not start it.",
    };
  }
  if (kind === "linear_trend" || kind === "advisory" || kind === "cycle_aggregation" || kind === "robust_deviation") {
    return { support: "advisory", runs: false, reason: "This step is advisory. The worker does not run it." };
  }
  if (kind === "signal_source" || kind === "quality_gate" || kind === "mode_selector" || kind === "existing_evidence") {
    return { support: "descriptive", runs: false, reason: "This step only labels evidence. It does not run." };
  }
  return {
    support: "unsupported",
    runs: false,
    reason: "A line on the canvas does not mean this step runs. The worker does not execute it.",
  };
}

function ancestors(nodeId: string, edges: FlowEdge[]): Set<string> {
  const incoming = new Map<string, string[]>();
  for (const edge of edges) {
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge.from]);
  }
  const seen = new Set<string>();
  const stack = [...(incoming.get(nodeId) ?? [])];
  while (stack.length) {
    const current = stack.pop() as string;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(incoming.get(current) ?? []));
  }
  return seen;
}

export function technicianSummary(graph: FlowGraph): string {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const node of graph.nodes) {
    if (node.kind !== "sustained_above") continue;
    const duration = node.durationS;
    const span = duration === 300 ? "five minutes" : duration === 60 ? "one minute" : duration && duration % 60 === 0 ? `${duration / 60} minutes` : duration ? `${duration} seconds` : "the reviewed duration";
    const prior = ancestors(node.id, graph.edges);
    const quality = [...prior].some((id) => byId.get(id)?.kind === "quality_gate") ? "good " : "";
    const vibration = [...prior].some((id) => byId.get(id)?.metric === "vibration_rms");
    const metric = vibration ? "vibration readings" : "readings";
    const opens = graph.nodes.some((other) => other.kind === "incident" && ancestors(other.id, graph.edges).has(node.id));
    const action = opens ? "open an incident" : "record a sustained-above candidate";
    return `When ${quality}${metric} stay above the reviewed limit for ${span}, ${action}.`;
  }
  const note = graph.nodes.find((node) => node.kind === "advisory" && node.text);
  if (note?.text) return note.text;
  if (graph.nodes.some((node) => node.kind === "cycle_aggregation")) {
    return "When a production cycle marker is present, summarize the measure per cycle. This draft does not open an incident.";
  }
  return "This draft describes the bound signals. It does not open an incident.";
}

export function hasCycle(graph: FlowGraph): boolean {
  const ids = new Set(graph.nodes.map((node) => node.id));
  const incoming = new Map<string, number>();
  const next = new Map<string, string[]>();
  for (const id of ids) incoming.set(id, 0);
  for (const edge of graph.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
    next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  const queue = [...ids].filter((id) => (incoming.get(id) ?? 0) === 0);
  let seen = 0;
  while (queue.length) {
    const id = queue.pop() as string;
    seen += 1;
    for (const target of next.get(id) ?? []) {
      incoming.set(target, (incoming.get(target) ?? 1) - 1);
      if ((incoming.get(target) ?? 0) === 0) queue.push(target);
    }
  }
  return seen !== ids.size;
}

function ranks(graph: FlowGraph): Map<string, number> {
  const ids = new Set(graph.nodes.map((node) => node.id));
  const incoming = new Map<string, number>();
  const next = new Map<string, string[]>();
  for (const id of ids) incoming.set(id, 0);
  for (const edge of graph.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) continue;
    next.set(edge.from, [...(next.get(edge.from) ?? []), edge.to]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  const queue = [...ids].filter((id) => (incoming.get(id) ?? 0) === 0).sort();
  const rank = new Map<string, number>();
  const seen = new Set<string>();
  while (queue.length) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    let best = 0;
    for (const edge of graph.edges) {
      if (edge.to === id && rank.has(edge.from)) best = Math.max(best, (rank.get(edge.from) ?? 0) + 1);
    }
    rank.set(id, best);
    for (const target of next.get(id) ?? []) {
      incoming.set(target, (incoming.get(target) ?? 1) - 1);
      if ((incoming.get(target) ?? 0) <= 0) queue.push(target);
    }
    queue.sort();
  }
  let extra = (rank.size ? Math.max(...rank.values()) + 1 : 0);
  for (const id of [...ids].sort()) {
    if (!rank.has(id)) {
      rank.set(id, extra);
      extra += 1;
    }
  }
  return rank;
}

export const FLOW_W = 168;
export const FLOW_H = 72;

export function layoutFlow(graph: FlowGraph): {
  nodes: { id: string; x: number; y: number; width: number; height: number }[];
  edges: { from: string; to: string; points: string }[];
  width: number;
  height: number;
} {
  const rank = ranks(graph);
  const columns = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const column = rank.get(node.id) ?? 0;
    columns.set(column, [...(columns.get(column) ?? []), node.id]);
  }
  const placed = new Map<string, { id: string; x: number; y: number; width: number; height: number }>();
  for (const column of [...columns.keys()].sort((a, b) => a - b)) {
    const ids = (columns.get(column) ?? []).sort();
    ids.forEach((id, row) => {
      placed.set(id, { id, x: 24 + column * (FLOW_W + 48), y: 24 + row * (FLOW_H + 28), width: FLOW_W, height: FLOW_H });
    });
  }
  const edges = graph.edges.flatMap((edge) => {
    const from = placed.get(edge.from);
    const to = placed.get(edge.to);
    if (!from || !to) return [];
    const x1 = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const x2 = to.x;
    const y2 = to.y + to.height / 2;
    const mid = (x1 + x2) / 2;
    return [{ from: edge.from, to: edge.to, points: flowPoints([{ x: x1, y: y1 }, { x: mid, y: y1 }, { x: mid, y: y2 }, { x: x2, y: y2 }]) }];
  });
  let width = 320;
  let height = 180;
  for (const node of placed.values()) {
    width = Math.max(width, node.x + node.width + 32);
    height = Math.max(height, node.y + node.height + 32);
  }
  return { nodes: [...placed.values()], edges, width, height };
}

export function fitScale(width: number, height: number, viewW: number, viewH: number): number {
  if (width <= 0 || height <= 0) return 1;
  return Math.min(1, viewW / width, viewH / height);
}

function nextId(nodes: FlowNode[], kind: string): string {
  const stem = kind.replace(/[^a-z0-9]/gi, "").slice(0, 12) || "step";
  let n = nodes.length + 1;
  let id = `${stem}${n}`;
  const taken = new Set(nodes.map((node) => node.id));
  while (taken.has(id)) {
    n += 1;
    id = `${stem}${n}`;
  }
  return id;
}

export function addStepAfter(graph: FlowGraph, afterId: string | null, kind: string): FlowGraph {
  const id = nextId(graph.nodes, kind);
  const node: FlowNode = { id, kind };
  if (kind === "sustained_above") node.durationS = 300;
  if (kind === "linear_trend") node.windowS = 300;
  if (kind === "robust_deviation") node.window = 20;
  const edges = afterId && graph.nodes.some((item) => item.id === afterId) ? [...graph.edges, { from: afterId, to: id }] : graph.edges;
  return { nodes: [...graph.nodes, node], edges };
}

export function connectNodes(graph: FlowGraph, from: string, to: string): FlowGraph {
  if (!from || !to || from === to) return graph;
  if (graph.edges.some((edge) => edge.from === from && edge.to === to)) return graph;
  return { nodes: graph.nodes, edges: [...graph.edges, { from, to }] };
}

export function disconnectNodes(graph: FlowGraph, from: string, to: string): FlowGraph {
  return { nodes: graph.nodes, edges: graph.edges.filter((edge) => !(edge.from === from && edge.to === to)) };
}

export function removeNode(graph: FlowGraph, id: string): FlowGraph {
  return {
    nodes: graph.nodes.filter((node) => node.id !== id),
    edges: graph.edges.filter((edge) => edge.from !== id && edge.to !== id),
  };
}

export function patchNode(graph: FlowGraph, id: string, patch: Partial<FlowNode>): FlowGraph {
  return {
    nodes: graph.nodes.map((node) => (node.id === id ? { ...node, ...patch, id: node.id, kind: node.kind } : node)),
    edges: graph.edges,
  };
}

export function moveEarlier(graph: FlowGraph, id: string): FlowGraph {
  const index = graph.nodes.findIndex((node) => node.id === id);
  if (index <= 0) return graph;
  const nodes = graph.nodes.slice();
  const [node] = nodes.splice(index, 1);
  nodes.splice(index - 1, 0, node);
  return { nodes, edges: graph.edges };
}

export function graphsEqual(left: FlowGraph, right: FlowGraph): boolean {
  return JSON.stringify(left.nodes) === JSON.stringify(right.nodes) && JSON.stringify(left.edges) === JSON.stringify(right.edges);
}

export function nextUnresolved(items: OpsPipelineSummary[]): OpsPipelineSummary | null {
  return items.find((item) => item.unresolved || item.status === "needs_clarification" || item.status === "blocked") ?? null;
}

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1.8, Math.max(0.4, Math.round(value * 100) / 100));
}
