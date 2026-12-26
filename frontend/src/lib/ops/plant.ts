/**
 * Plant graph geometry, monitor precedence, and snapshot poll decisions.
 * Equipment edges come only from the topology document. Correlated readings
 * are not a dependency.
 */

export type SampleClass = "missing" | "bad" | "stale" | "fresh";
export type HealthPrimary = "incident" | "observing" | "unknown" | "warning" | "normal";

export interface HealthInput {
  configured: boolean;
  incidentOpen: boolean;
  sample: SampleClass;
  advisory: boolean;
  transportDown: boolean;
}

export interface HealthState {
  primary: HealthPrimary;
  label: string;
  stale: boolean;
}

const LABELS: Record<HealthPrimary, string> = {
  incident: "Incident",
  observing: "Observing",
  unknown: "Unknown",
  warning: "Warning",
  normal: "Normal",
};

const SAMPLE_CLASSES: SampleClass[] = ["missing", "bad", "stale", "fresh"];

export function deriveHealth(input: HealthInput): HealthState {
  const staleSample = input.sample === "stale";
  let primary: HealthPrimary;
  let stale = staleSample;
  if (input.incidentOpen) {
    primary = "incident";
  } else if (!input.configured) {
    primary = "observing";
    stale = false;
  } else if (input.sample !== "fresh" || input.transportDown) {
    primary = "unknown";
  } else if (input.advisory) {
    primary = "warning";
    stale = false;
  } else {
    primary = "normal";
    stale = false;
  }
  return { primary, label: LABELS[primary], stale };
}

export function healthCombinations(): HealthInput[] {
  const rows: HealthInput[] = [];
  for (const configured of [false, true]) {
    for (const incidentOpen of [false, true]) {
      for (const sample of SAMPLE_CLASSES) {
        for (const advisory of [false, true]) {
          for (const transportDown of [false, true]) {
            rows.push({ configured, incidentOpen, sample, advisory, transportDown });
          }
        }
      }
    }
  }
  return rows;
}

export interface LayoutNode {
  id: string;
  lineId: string;
  label: string;
}

export interface LayoutEdge {
  from: string;
  to: string;
}

export interface LayoutPlacement {
  assetId: string;
  x: number;
  y: number;
}

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  unlinked: boolean;
}

export interface PlacedEdge {
  from: string;
  to: string;
  points: { x: number; y: number }[];
}

export const NODE_W = 176;
export const NODE_H = 84;

export function layoutGraph(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  placements: LayoutPlacement[] = [],
): { nodes: PlacedNode[]; edges: PlacedEdge[]; width: number; height: number } {
  const ids = new Set(nodes.map((node) => node.id));
  const usable = edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to);
  const linked = new Set<string>();
  for (const edge of usable) {
    linked.add(edge.from);
    linked.add(edge.to);
  }
  const saved = new Map(placements.map((item) => [item.assetId, item]));
  const byLine = new Map<string, LayoutNode[]>();
  for (const node of nodes) {
    const list = byLine.get(node.lineId) ?? [];
    list.push(node);
    byLine.set(node.lineId, list);
  }
  const placed = new Map<string, PlacedNode>();
  let cursorY = 28;
  let width = 640;
  const lineIds = [...byLine.keys()].sort();
  for (const lineId of lineIds) {
    const group = [...(byLine.get(lineId) ?? [])].sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
    const connected = group.filter((node) => linked.has(node.id));
    const loose = group.filter((node) => !linked.has(node.id));
    const ranks = ranksFor(connected, usable);
    const columns = new Map<number, LayoutNode[]>();
    for (const node of connected) {
      const rank = ranks.get(node.id) ?? 0;
      const column = columns.get(rank) ?? [];
      column.push(node);
      columns.set(rank, column);
    }
    let rowHeight = 0;
    for (const rank of [...columns.keys()].sort((a, b) => a - b)) {
      const column = columns.get(rank) ?? [];
      column.forEach((node, index) => {
        const autoX = 24 + rank * (NODE_W + 56);
        const autoY = cursorY + index * (NODE_H + 24);
        const pin = saved.get(node.id);
        placed.set(node.id, {
          id: node.id,
          x: pin ? pin.x : autoX,
          y: pin ? pin.y : autoY,
          width: NODE_W,
          height: NODE_H,
          unlinked: false,
        });
        width = Math.max(width, (pin ? pin.x : autoX) + NODE_W + 32);
        rowHeight = Math.max(rowHeight, index * (NODE_H + 24) + NODE_H);
      });
    }
    const laneY = cursorY + rowHeight + (connected.length ? 48 : 0);
    loose.forEach((node, index) => {
      const column = index % 4;
      const row = Math.floor(index / 4);
      const autoX = 24 + column * (NODE_W + 24);
      const autoY = laneY + row * (NODE_H + 20);
      const pin = saved.get(node.id);
      placed.set(node.id, {
        id: node.id,
        x: pin ? pin.x : autoX,
        y: pin ? pin.y : autoY,
        width: NODE_W,
        height: NODE_H,
        unlinked: true,
      });
      width = Math.max(width, (pin ? pin.x : autoX) + NODE_W + 32);
      rowHeight = Math.max(rowHeight, autoY - cursorY + NODE_H);
    });
    cursorY += Math.max(rowHeight, NODE_H) + 64;
  }
  const routed: PlacedEdge[] = [];
  usable.forEach((edge, index) => {
    const from = placed.get(edge.from);
    const to = placed.get(edge.to);
    if (!from || !to) return;
    const x1 = from.x + from.width;
    const y1 = from.y + from.height / 2;
    const x2 = to.x;
    const y2 = to.y + to.height / 2;
    const backward = x2 <= x1;
    const midX = backward ? x1 + 28 : (x1 + x2) / 2;
    const drop = backward ? 36 + (index % 5) * 12 : 0;
    routed.push({
      from: edge.from,
      to: edge.to,
      points: [
        { x: x1, y: y1 },
        { x: midX, y: y1 },
        { x: midX, y: y2 + drop },
        { x: x2, y: y2 + drop },
        ...(drop ? [{ x: x2, y: y2 }] : []),
      ],
    });
  });
  let height = cursorY;
  for (const node of placed.values()) height = Math.max(height, node.y + node.height + 32);
  return { nodes: [...placed.values()], edges: routed, width, height };
}

function ranksFor(nodes: LayoutNode[], edges: LayoutEdge[]): Map<string, number> {
  const ids = new Set(nodes.map((node) => node.id));
  const incoming = new Map<string, number>();
  const next = new Map<string, string[]>();
  for (const id of ids) incoming.set(id, 0);
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) continue;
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
    for (const edge of edges) {
      if (edge.to === id && rank.has(edge.from)) best = Math.max(best, (rank.get(edge.from) ?? 0) + 1);
    }
    rank.set(id, best);
    for (const target of next.get(id) ?? []) {
      incoming.set(target, (incoming.get(target) ?? 1) - 1);
      if ((incoming.get(target) ?? 0) <= 0) queue.push(target);
    }
    queue.sort();
  }
  let extra = 0;
  for (const id of [...ids].sort()) {
    if (!rank.has(id)) {
      rank.set(id, extra);
      extra += 1;
    }
  }
  return rank;
}

export function pointsAttr(points: { x: number; y: number }[]): string {
  return points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
}

export function nextDelay(failures: number, baseMs = 2000): number {
  const step = Math.max(0, Math.min(failures, 4));
  return Math.min(30000, baseMs * 2 ** step);
}

export interface PollSnapshot<T> {
  subject: string;
  generation: number;
  data: T;
}

export function shouldApplySnapshot(
  response: { subject: string; generation: number },
  current: { subject: string; generation: number },
): boolean {
  return response.subject === current.subject && response.generation === current.generation;
}

export interface PollView<T> {
  data: T | null;
  stale: boolean;
  failures: number;
  hidden: boolean;
  error: string | null;
}

export function reducePoll<T>(
  state: PollView<T>,
  event:
    | { type: "success"; data: T }
    | { type: "failure"; message: string }
    | { type: "hidden" }
    | { type: "visible" }
    | { type: "reset" },
): PollView<T> {
  if (event.type === "reset") return { data: null, stale: false, failures: 0, hidden: state.hidden, error: null };
  if (event.type === "hidden") return { ...state, hidden: true };
  if (event.type === "visible") return { ...state, hidden: false };
  if (event.type === "success") return { data: event.data, stale: false, failures: 0, hidden: state.hidden, error: null };
  return {
    data: state.data,
    stale: state.data !== null,
    failures: state.failures + 1,
    hidden: state.hidden,
    error: event.message,
  };
}

export function attentionFirst<T extends { primary: HealthPrimary; code: string }>(rows: T[]): T[] {
  const rank: Record<HealthPrimary, number> = { incident: 0, warning: 1, unknown: 2, observing: 3, normal: 4 };
  return [...rows].sort((a, b) => rank[a.primary] - rank[b.primary] || a.code.localeCompare(b.code));
}
