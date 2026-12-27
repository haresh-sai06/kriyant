"use client";

import React, { useEffect, useMemo } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { KGNode, KnowledgeGraphData } from "@/lib/twinApi";
import styles from "./twins.module.css";

interface KGFlowNodeData extends Record<string, unknown> {
  label: string;
  subtitle: string;
  kind: KGNode["kind"];
  status: KGNode["status"];
  meta?: Record<string, string | number>;
  blastHighlighted: boolean;
  selected: boolean;
}

type KGFlowNode = Node<KGFlowNodeData, "kgNode">;

function KGNodeCard({ data }: NodeProps<KGFlowNode>) {
  const isAccent = data.blastHighlighted || data.status === "critical" || data.status === "warning";
  const borderColor = data.selected || data.blastHighlighted
    ? "var(--accent)"
    : data.kind === "machine"
      ? "var(--ink)"
      : "var(--rule)";

  return (
    <div
      style={{
        background: data.blastHighlighted
          ? "color-mix(in srgb, var(--accent) 10%, var(--tile))"
          : "var(--tile)",
        color: "var(--ink)",
        border: `${data.selected || data.blastHighlighted ? 2 : 1}px solid ${borderColor}`,
        padding: "8px 11px",
        minWidth: 168,
        maxWidth: 210,
        fontFamily: "inherit",
        boxShadow: data.blastHighlighted ? "0 0 0 2px color-mix(in srgb, var(--accent) 22%, transparent)" : "none",
      }}
    >
      <Handle type="target" position={Position.Top} style={{ background: borderColor, width: 6, height: 6, borderRadius: 0 }} />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 3 }}>
        <span
          style={{
            fontFamily: "monospace",
            fontSize: 11,
            letterSpacing: "0.09em",
            textTransform: "uppercase",
            color: "var(--muted)",
          }}
        >
          {data.kind}
        </span>
        <span
          style={{
            fontFamily: "monospace",
            fontSize: 11,
            padding: "1px 4px",
            border: `1px solid ${isAccent ? "var(--accent)" : "var(--rule)"}`,
            color: isAccent ? "var(--accent)" : "var(--muted)",
            textTransform: "uppercase",
          }}
        >
          {data.status}
        </span>
      </div>
      <div style={{ fontSize: 12, fontWeight: 600, fontFamily: "monospace", letterSpacing: "-0.02em" }}>{data.label}</div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2, lineHeight: 1.3 }}>{data.subtitle}</div>
      <Handle type="source" position={Position.Bottom} style={{ background: borderColor, width: 6, height: 6, borderRadius: 0 }} />
    </div>
  );
}

const NODE_TYPES = { kgNode: KGNodeCard };

interface KnowledgeGraphCanvasProps {
  graph: KnowledgeGraphData;
  selectedId?: string;
  onSelectNode?: (id: string, kind: KGNode["kind"]) => void;
  blastRootId?: string | null;
  compact?: boolean;
}

export default function KnowledgeGraphCanvas({
  graph,
  selectedId,
  onSelectNode,
  blastRootId,
  compact = false,
}: KnowledgeGraphCanvasProps) {
  const blastSet = useMemo(() => {
    const impacted = new Set<string>();
    if (!blastRootId) return impacted;
    impacted.add(blastRootId);
    const queue = [blastRootId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const e of graph.edges) {
        if (e.source === cur && !impacted.has(e.target)) {
          impacted.add(e.target);
          queue.push(e.target);
        }
        if (e.relation === "executes_on" && e.target === cur && !impacted.has(e.source)) {
          impacted.add(e.source);
        }
      }
    }
    return impacted;
  }, [graph.edges, blastRootId]);

  const initialNodes = useMemo<KGFlowNode[]>(
    () =>
      graph.nodes.map((n) => ({
        id: n.id,
        type: "kgNode",
        position: { x: n.x, y: n.y },
        width: 192,
        height: 82,
        initialWidth: 192,
        initialHeight: 82,
        measured: { width: 192, height: 82 },
        data: {
          label: n.label,
          subtitle: n.subtitle,
          kind: n.kind,
          status: n.status,
          meta: n.meta,
          blastHighlighted: blastSet.has(n.id),
          selected: n.id === selectedId,
        },
      })),
    [graph.nodes, blastSet, selectedId]
  );

  const initialEdges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e) => {
        const hit = blastSet.has(e.source) && blastSet.has(e.target);
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.relation,
          animated: hit,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: hit ? "var(--accent)" : "var(--muted)",
            width: 14,
            height: 14,
          },
          style: {
            stroke: hit ? "var(--accent)" : "var(--rule-strong)",
            strokeWidth: hit ? 2.2 : 1.25,
          },
          labelStyle: {
            fontFamily: "monospace",
            fontSize: 11,
            fill: hit ? "var(--accent)" : "var(--muted)",
          },
          labelBgStyle: {
            fill: "var(--tile)",
            fillOpacity: 0.92,
          },
        };
      }),
    [graph.edges, blastSet]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<KGFlowNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  useEffect(() => {
    setEdges(initialEdges);
  }, [initialEdges, setEdges]);

  return (
    <div
      className={`${styles.viewport} ${compact ? styles.viewportCompact : ""}`}
      style={{ background: "var(--t-paper)", width: "100%", height: compact ? 360 : 480 }}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={NODE_TYPES}
        onNodeClick={(_ev, node) => onSelectNode?.(node.id, node.data.kind)}
        onInit={(inst) => {
          setTimeout(() => {
            inst.fitView({ padding: compact ? 0.24 : 0.3 }).catch(() => {});
          }, 60);
        }}
        fitView
        fitViewOptions={{ padding: compact ? 0.24 : 0.3 }}
        minZoom={0.35}
        maxZoom={1.7}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--rule)" />
        <Controls showInteractive={false} />
        {!compact && (
          <MiniMap
            pannable
            zoomable
            style={{ width: 128, height: 80 }}
            nodeColor={(n) => {
              const d = n.data as KGFlowNodeData | undefined;
              if (d?.blastHighlighted) return "var(--accent)";
              if (d?.kind === "machine") return "var(--ink)";
              if (d?.kind === "process") return "var(--muted)";
              return "var(--rule-strong)";
            }}
          />
        )}
      </ReactFlow>

      <div className={styles.hudTopLeft} style={{ pointerEvents: "none" }}>
        <span className={styles.badge}>LAYER: PROCESS → MACHINE → EXPERIENCE</span>
        {blastRootId && (
          <span className={`${styles.badge} ${styles.badgeAccent}`}>
            BLAST PATH FROM {blastRootId} ({blastSet.size} NODES)
          </span>
        )}
      </div>
    </div>
  );
}
