"use client";

import React, { useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { type AgentInfo, type AgentTrace } from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

interface AgentTracePanelProps {
  agents: AgentInfo[];
  traces: AgentTrace[];
}

export default function AgentTracePanel({ agents, traces }: AgentTracePanelProps) {
  const [filterCat, setFilterCat] = useState<string>("all");

  const filteredAgents =
    filterCat === "all" ? agents : agents.filter((a) => a.category === filterCat);

  return (
    <div className={styles.splitMain}>
      {/* 15-Agent Registry */}
      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h3 className={styles.panelTitle}>15-Agent Orchestration Registry</h3>
          <div className={styles.segBar}>
            {["all", "onboarding", "intelligence", "execution", "governance"].map((cat) => (
              <button
                key={cat}
                type="button"
                className={`${styles.segBtn} ${filterCat === cat ? styles.segBtnActive : ""}`}
                onClick={() => setFilterCat(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Category</th>
                <th>Purpose</th>
                <th>Guardrail</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {filteredAgents.map((a) => (
                <tr key={a.id}>
                  <td className={styles.num}><strong>{a.id}</strong></td>
                  <td><span className={styles.badge}>{a.category}</span></td>
                  <td className={styles.muted}>{a.purpose}</td>
                  <td><span className={styles.badgeMuted} style={{ fontSize: 11 }}>{a.guardrail}</span></td>
                  <td>
                    <span className={`${styles.badge} ${a.status === "active" ? styles.badgeLive : ""}`}>
                      {a.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Execution Traces */}
      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h3 className={styles.panelTitle}>Execution Trace Inspector</h3>
          <span className={styles.badge}>{traces.length} EVENTS</span>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.stack}>
            {traces.length === 0 ? (
              <div className={styles.muted} style={{ fontSize: 12 }}>
                No execution traces recorded yet. Run a voice command or diagnostic call to capture live traces.
              </div>
            ) : traces.map((tr) => (
              <div key={tr.id} style={{ border: "1px solid var(--t-rule)", padding: "10px 12px", background: "var(--t-subtle)" }}>
                <div className={styles.between}>
                  <strong className={styles.num} style={{ fontSize: 12 }}>
                    {tr.agent}
                  </strong>
                  <span className={styles.num} style={{ fontSize: 10.5, color: "var(--t-muted)" }}>
                    {tr.latencyMs} ms · {tr.timestamp}
                  </span>
                </div>
                <div className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 10.5, marginTop: 2 }}>
                  {tr.action}
                </div>
                <div style={{ fontSize: 12, marginTop: 5 }}>{tr.outputSummary}</div>
                <div className={styles.row} style={{ marginTop: 7, gap: 6 }}>
                  {tr.citations.map((c) => (
                    <span key={c} className={styles.badge}>{c}</span>
                  ))}
                  {tr.governanceChecks.map((gc) => (
                    <span key={gc.rule} className={`${styles.badge} ${gc.passed ? styles.badgeLive : styles.badgeCritical}`}>
                      {gc.passed ? <CheckCircle2 size={10} /> : <ShieldCheck size={10} />}
                      {gc.rule}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
