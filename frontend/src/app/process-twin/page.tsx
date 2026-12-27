"use client";

import React, { useEffect, useState } from "react";
import { CalendarDays, ClipboardList, Clock, ShieldCheck, Workflow } from "lucide-react";
import { SEED_PROCESS, fetchProcessTwin, formatInr, type ProcessTwinData } from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

export default function ProcessTwinPage() {
  const [data, setData] = useState<ProcessTwinData>(SEED_PROCESS);

  useEffect(() => {
    let active = true;
    fetchProcessTwin().then((res) => {
      if (active) setData(res);
    });
    return () => { active = false; };
  }, []);

  const atRiskOrders = data.orders.filter((o) => o.status === "at_risk");
  const totalValue = data.orders.reduce((acc, o) => acc + o.valueInr, 0);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>OPERATIONAL CONTEXT</span>
            <span className={`${styles.badge} ${data.source === "LIVE" ? styles.badgeLive : styles.badgeMuted}`}>
              {data.source}
            </span>
          </div>
          <h1 className={styles.title}>Process Twin: Shifts, Orders & Governance</h1>
          <p className={styles.subtitle}>
            Shift schedules, active production orders, operating calendars, responsibility matrices, and linked multi-agent automation workflows.
          </p>
        </div>
      </header>

      <div className={styles.kpiRow}>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Active Shift</div>
          <div className={styles.kpiValue}>{data.shifts.find((s) => s.active)?.id ?? "SH-A"}</div>
          <div className={styles.kpiSub}>{data.shifts.find((s) => s.active)?.window}</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Open Orders</div>
          <div className={styles.kpiValue}>{data.orders.length}</div>
          <div className={styles.kpiSub}>Total value {formatInr(totalValue)}</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Orders At Risk</div>
          <div className={styles.kpiValue} style={{ color: "var(--t-accent)" }}>{atRiskOrders.length}</div>
          <div className={styles.kpiSub}>Tied to drifting assets</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>On-Floor Headcount</div>
          <div className={styles.kpiValue}>{data.shifts.reduce((a, b) => a + b.headcount, 0)}</div>
          <div className={styles.kpiSub}>Across 3 shifts</div>
        </div>
      </div>

      {/* Shifts & Operating Calendar */}
      <div className={styles.grid2} style={{ marginBottom: 14 }}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}><Clock size={13} /> Shift Schedules & Workflow Links</h2>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Shift</th>
                  <th>Window</th>
                  <th>Supervisor</th>
                  <th>Lang</th>
                  <th>Linked Workflows</th>
                </tr>
              </thead>
              <tbody>
                {data.shifts.map((s) => (
                  <tr key={s.id} className={s.active ? styles.rowSelected : undefined}>
                    <td>
                      <strong className={styles.num}>{s.id}</strong>
                      <div className={styles.muted} style={{ fontSize: 11 }}>{s.site}</div>
                    </td>
                    <td className={styles.num}>{s.window}</td>
                    <td>{s.supervisor}</td>
                    <td><span className={styles.badge}>{s.language}</span></td>
                    <td>
                      <div className={styles.row} style={{ gap: 4 }}>
                        {s.linkedWorkflowIds.map((wf) => (
                          <span key={wf} className={`${styles.badge} ${s.active ? styles.badgeLive : ""}`}>
                            <Workflow size={9} /> {wf}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}><CalendarDays size={13} /> Operating Calendar</h2>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.stack}>
              {data.calendarNotes.map((note) => (
                <div key={note.date + note.label} className={styles.between} style={{ padding: "8px 10px", border: "1px solid var(--t-rule)", background: "var(--t-subtle)" }}>
                  <div>
                    <div className={styles.num} style={{ fontSize: 11, color: "var(--t-muted)" }}>{note.date}</div>
                    <div style={{ fontSize: 12.5, fontWeight: 550 }}>{note.label}</div>
                  </div>
                  <span className={`${styles.badge} ${note.type === "maintenance" ? styles.badgeAccent : ""}`}>{note.type}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Production Orders */}
      <div className={styles.panel} style={{ marginBottom: 14 }}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><ClipboardList size={13} /> Active Production Orders</h2>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Product / SKU</th>
                <th>Line & Assets</th>
                <th>Progress</th>
                <th>Due</th>
                <th>Value</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => {
                const pct = Math.round((o.completed / o.quantity) * 100);
                return (
                  <tr key={o.id}>
                    <td className={styles.num}><strong>{o.id}</strong></td>
                    <td>
                      <div style={{ fontWeight: 550 }}>{o.product}</div>
                      <div className={styles.muted} style={{ fontSize: 11, fontFamily: "var(--t-mono)" }}>{o.sku}</div>
                    </td>
                    <td>
                      <div>{o.line}</div>
                      <div className={styles.row} style={{ gap: 4, marginTop: 2 }}>
                        {o.assetIds.map((aid) => <span key={aid} className={styles.badge}>{aid}</span>)}
                      </div>
                    </td>
                    <td style={{ minWidth: 140 }}>
                      <div className={styles.between} style={{ fontSize: 11, marginBottom: 3 }}>
                        <span className={styles.num}>{o.completed}/{o.quantity}</span>
                        <span className={styles.num}>{pct}%</span>
                      </div>
                      <div className={styles.bar}>
                        <div className={`${styles.barFill} ${o.status === "at_risk" ? styles.barFillAccent : ""}`} style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className={styles.num}>{o.due}</td>
                    <td className={styles.num}>{formatInr(o.valueInr)}</td>
                    <td>
                      <span className={`${styles.badge} ${o.status === "at_risk" ? styles.badgeCritical : styles.badgeLive}`}>
                        {o.status.replace("_", " ")}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Responsibility Matrix */}
      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><ShieldCheck size={13} /> Responsibility & Approval Matrix</h2>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Line / Area</th>
                <th>Primary Role</th>
                <th>Escalation Role</th>
                <th>SLA Response</th>
                <th>Approval Policy</th>
              </tr>
            </thead>
            <tbody>
              {data.responsibilities.map((r) => (
                <tr key={r.assetLine}>
                  <td><strong>{r.assetLine}</strong></td>
                  <td>{r.primaryRole}</td>
                  <td>{r.escalationRole}</td>
                  <td className={styles.num}>{r.slaMinutes} min</td>
                  <td><span className={styles.badge}>{r.approvalPolicy}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
