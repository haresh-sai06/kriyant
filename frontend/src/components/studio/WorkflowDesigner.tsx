"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { CheckCircle2, Lock, Play, ShieldAlert, XCircle } from "lucide-react";
import {
  approveWorkflow,
  runWorkflowSimulation,
  type EnterpriseWorkflow,
  type SimulationVerdict,
  type WorkflowNode,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

interface StudioNodeData extends Record<string, unknown> {
  label: string;
  agent: string;
  role: string;
  detail: string;
  selected: boolean;
  isGate: boolean;
}

type StudioFlowNode = Node<StudioNodeData, "studioNode">;

function StudioNodeCard({ data }: NodeProps<StudioFlowNode>) {
  const border = data.selected
    ? "var(--accent, #a33b0a)"
    : data.isGate
      ? "var(--ink, #191d20)"
      : "var(--rule, #ccd0ce)";
  return (
    <div
      style={{
        background: data.isGate ? "color-mix(in srgb, var(--ink, #191d20) 6%, var(--tile, #fff))" : "var(--tile, #fff)",
        color: "var(--ink, #191d20)",
        border: `${data.selected ? 2 : 1}px solid ${border}`,
        padding: "9px 11px",
        width: 196,
      }}
    >
      <Handle type="target" position={Position.Left} style={{ background: border, width: 6, height: 6, borderRadius: 0 }} />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginBottom: 4 }}>
        <span style={{ fontFamily: "monospace", fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--muted, #535e65)" }}>
          {data.role}
        </span>
        {data.isGate && <Lock size={11} color="var(--accent, #a33b0a)" />}
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 650 }}>{data.label}</div>
      <div style={{ fontFamily: "monospace", fontSize: 10, color: "var(--accent, #a33b0a)", marginTop: 2 }}>{data.agent}</div>
      <div style={{ fontSize: 10.5, color: "var(--muted, #535e65)", marginTop: 4, lineHeight: 1.3 }}>{data.detail}</div>
      <Handle type="source" position={Position.Right} style={{ background: border, width: 6, height: 6, borderRadius: 0 }} />
    </div>
  );
}

const NODE_TYPES = { studioNode: StudioNodeCard };

interface WorkflowDesignerProps {
  workflow: EnterpriseWorkflow;
  onUpdate: (wf: EnterpriseWorkflow) => void;
}

export default function WorkflowDesigner({ workflow, onUpdate }: WorkflowDesignerProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string>(workflow.nodes[1]?.id ?? workflow.nodes[0]?.id ?? "");
  const [simBusy, setSimBusy] = useState(false);
  const [simResults, setSimResults] = useState<SimulationVerdict[]>(workflow.lastSimulation ?? []);
  const [gateNotice, setGateNotice] = useState<string | null>(null);

  useEffect(() => {
    setSimResults(workflow.lastSimulation ?? []);
    if (!workflow.nodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId(workflow.nodes[0]?.id ?? "");
    }
  }, [workflow.id, workflow.lastSimulation, workflow.nodes, selectedNodeId]);

  const initialNodes = useMemo<StudioFlowNode[]>(
    () =>
      workflow.nodes.map((n) => ({
        id: n.id,
        type: "studioNode",
        position: n.position,
        width: 196,
        height: 102,
        initialWidth: 196,
        initialHeight: 102,
        measured: { width: 196, height: 102 },
        data: {
          label: n.data.label,
          agent: n.data.agent,
          role: n.data.role,
          detail: n.data.detail,
          selected: n.id === selectedNodeId,
          isGate: n.type === "governance",
        },
      })),
    [workflow.nodes, selectedNodeId]
  );

  const initialEdges = useMemo<Edge[]>(
    () =>
      workflow.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label,
        animated: true,
        markerEnd: { type: MarkerType.ArrowClosed, width: 13, height: 13, color: "#191d20" },
        style: { stroke: "#535e65", strokeWidth: 1.3 },
        labelStyle: { fontFamily: "monospace", fontSize: 9.5, fill: "#535e65" },
      })),
    [workflow.edges]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<StudioFlowNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => setNodes(initialNodes), [initialNodes, setNodes]);
  useEffect(() => setEdges(initialEdges), [initialEdges, setEdges]);

  const selectedNode: WorkflowNode | undefined = workflow.nodes.find((n) => n.id === selectedNodeId);

  const updateSelectedNode = (patch: Partial<WorkflowNode["data"]>) => {
    if (!selectedNode) return;
    const nextNodes = workflow.nodes.map((n) =>
      n.id === selectedNode.id ? { ...n, data: { ...n.data, ...patch } } : n
    );
    onUpdate({ ...workflow, nodes: nextNodes });
  };

  const handleRunSim = async () => {
    setSimBusy(true);
    const { verdicts, error } = await runWorkflowSimulation(workflow);
    if (error) {
      setGateNotice(`Simulation failed: ${error}`);
    } else {
      setSimResults(verdicts);
      onUpdate({ ...workflow, lastSimulation: verdicts });
      setGateNotice(null);
    }
    setSimBusy(false);
  };

  const handleAttemptSelfApprove = () => {
    setGateNotice("BLOCKED BY GOVERNANCE: Policy ai_cannot_self_approve prevents the workflow author or AI agent from approving this version.");
  };

  const handleIndependentApprove = async () => {
    const res = await approveWorkflow(workflow.id, "Approved via Workflow Studio");
    if (!res.ok) {
      setGateNotice(`Approval denied by backend governance: ${res.error}`);
      return;
    }
    onUpdate({
      ...workflow,
      status: "approved",
      approvedBy: "Independent Supervisor",
      versions: workflow.versions.map((v, i) =>
        i === workflow.versions.length - 1 ? { ...v, status: "approved" } : v
      ),
    });
    setGateNotice("Approved by independent supervisor via backend governance API.");
  };

  return (
    <div className={styles.stack}>
      {/* Visual DAG canvas + inspector */}
      <div className={styles.splitMain}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Multi-Agent Workflow DAG · {workflow.id}</h3>
            <div className={styles.row}>
              <span className={styles.badge}>{workflow.version}</span>
              <span className={`${styles.badge} ${workflow.status === "pending_approval" ? styles.badgeAccent : styles.badgeLive}`}>
                {workflow.status.replace("_", " ")}
              </span>
              <button type="button" className={`${styles.btn} ${styles.btnSm} ${styles.btnPrimary}`} disabled={simBusy} onClick={handleRunSim}>
                <Play size={11} /> {simBusy ? "Replaying…" : "Run Replay Sandbox"}
              </button>
            </div>
          </div>
          <div style={{ height: 420, width: "100%", background: "var(--t-paper)", position: "relative" }}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              nodeTypes={NODE_TYPES}
              onNodeClick={(_e, n) => setSelectedNodeId(n.id)}
              onInit={(inst) => {
                setTimeout(() => {
                  inst.fitView({ padding: 0.2 }).catch(() => {});
                }, 60);
              }}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              minZoom={0.35}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--rule, #ccd0ce)" />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          <div style={{ padding: "8px 14px", borderTop: "1px solid var(--t-rule)", fontSize: 11.5, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <span className={styles.num}>
              <span className={styles.muted}>REF LIMIT:</span> {workflow.thresholdRef}
            </span>
            <span className={styles.num}>
              <span className={styles.muted}>HOLD TIMER:</span> {workflow.durationSeconds}s
            </span>
          </div>
        </div>

        {/* Editable node inspector */}
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Node Inspector</h3>
            {selectedNode && <span className={styles.badge}>{selectedNode.id}</span>}
          </div>
          <div className={styles.panelBody}>
            {selectedNode ? (
              <div className={styles.stack}>
                <div>
                  <label className={styles.label}>Node Label</label>
                  <input
                    className={styles.input}
                    value={selectedNode.data.label}
                    onChange={(e) => updateSelectedNode({ label: e.target.value })}
                  />
                </div>
                <div>
                  <label className={styles.label}>Assigned Agent</label>
                  <input
                    className={styles.input}
                    value={selectedNode.data.agent}
                    onChange={(e) => updateSelectedNode({ agent: e.target.value })}
                  />
                </div>
                <div>
                  <label className={styles.label}>Execution Contract / Detail</label>
                  <textarea
                    className={styles.textarea}
                    value={selectedNode.data.detail}
                    onChange={(e) => updateSelectedNode({ detail: e.target.value })}
                  />
                </div>
                <div className={styles.notice}>
                  <ShieldAlert size={14} style={{ flexShrink: 0, marginTop: 1, color: "var(--t-accent)" }} />
                  <span>
                    Guardrail: AI nodes never invent operating limits or emit PLC write commands.
                  </span>
                </div>
              </div>
            ) : (
              <div className={styles.muted}>Click any node in the workflow DAG to inspect or edit its parameters.</div>
            )}
          </div>
        </div>
      </div>

      {/* Simulation Sandbox verdicts + Version & Governance Gate */}
      <div className={styles.grid2}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Isolated Replay Simulation Sandbox</h3>
            <span className={styles.badge}>
              {simResults.filter((r) => r.passed).length}/{simResults.length || 3} PASSED
            </span>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.stack}>
              {simResults.map((res) => (
                <div key={res.scenario} style={{ border: "1px solid var(--t-rule)", padding: "10px 12px", background: "var(--t-subtle)" }}>
                  <div className={styles.between}>
                    <strong className={styles.num} style={{ fontSize: 12 }}>
                      {res.scenario.replace("_", " ").toUpperCase()}
                    </strong>
                    <span className={`${styles.badge} ${res.passed ? styles.badgeLive : styles.badgeCritical}`}>
                      {res.passed ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
                      {res.verdict}
                    </span>
                  </div>
                  <p style={{ fontSize: 12, margin: "6px 0", lineHeight: 1.4 }}>{res.summary}</p>
                  <div className={styles.row} style={{ gap: 6 }}>
                    {res.timeline.map((step, i) => (
                      <span key={i} className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 10 }}>
                        {step}{i < res.timeline.length - 1 ? " →" : ""}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}>Version History & Approval Gate</h3>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              <Lock size={10} /> NO SELF-APPROVAL
            </span>
          </div>
          <div className={styles.panelBodyFlush}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Author</th>
                  <th>Note</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {workflow.versions.map((v) => (
                  <tr key={v.version}>
                    <td className={styles.num}><strong>{v.version}</strong></td>
                    <td>{v.createdBy}</td>
                    <td className={styles.muted}>{v.note}</td>
                    <td>
                      <span className={`${styles.badge} ${v.status === "pending_approval" ? styles.badgeAccent : v.status === "active" || v.status === "approved" ? styles.badgeLive : ""}`}>
                        {v.status.replace("_", " ")}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.panelBody} style={{ borderTop: "1px solid var(--t-rule)" }}>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.btn}
                onClick={handleAttemptSelfApprove}
              >
                <Lock size={12} /> Self-Approve (Locked)
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={workflow.status === "approved" || workflow.status === "active"}
                onClick={handleIndependentApprove}
              >
                <CheckCircle2 size={12} /> Supervisor Sign-Off
              </button>
            </div>
            {gateNotice && (
              <div className={styles.notice} style={{ marginTop: 10 }}>
                <ShieldAlert size={14} style={{ flexShrink: 0, color: "var(--t-accent)" }} />
                <span>{gateNotice}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
