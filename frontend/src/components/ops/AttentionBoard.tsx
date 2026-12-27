"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePersona } from "@/components/ops/OpsChrome";
import { StatusLabel } from "@/components/ops/StatusLabel";
import { getAttention, type AttentionBoard as AttentionPayload } from "@/lib/ops/client";
import { STATUS_UNKNOWN, isStatusUnknown, orderAttention } from "@/lib/ops/triage";
import styles from "./ops.module.css";

const TONE = {
  incident: "fault",
  unknown: "offline",
  observing: "info",
  warning: "attention",
  normal: "ok",
} as const;

export function AttentionBoard() {
  const { persona } = usePersona();
  const [board, setBoard] = useState<AttentionPayload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    const signal = AbortSignal.timeout(12000);
    getAttention(persona.subject, signal)
      .then((result) => {
        if (!stop) {
          setBoard(result.data);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (!stop) {
          setBoard(null);
          setError(isStatusUnknown(err) ? STATUS_UNKNOWN : err instanceof Error ? err.message : "Could not load attention.");
        }
      });
    return () => {
      stop = true;
    };
  }, [persona.subject]);

  if (error) return <p className={styles.inlineError} role="alert">{error}</p>;
  if (!board) return <p>Loading attention.</p>;
  const queue = orderAttention(board.queue);

  return (
    <div className={styles.stack}>
      {board.noAssets && (
        <section className={styles.panel} aria-labelledby="empty-line-heading">
          <h2 id="empty-line-heading">No assets on this line</h2>
          <p>Connect a gateway before monitoring. Discovery and proposals stay on the connection flow.</p>
          <Link href="/ops/onboard">Connect gateway</Link>
        </section>
      )}
      <section className={styles.panel} aria-labelledby="queue-heading">
        <h2 id="queue-heading">Needs attention</h2>
        {queue.length === 0 && <p>Nothing is waiting. Open incidents, unavailable telemetry, and actionable forecasts appear here in that order.</p>}
        <ol className={styles.queue}>
          {queue.map((item, index) => (
            <li key={`${item.kind}-${item.href}-${index}`}>
              <StatusLabel kind={item.kind === "incident" ? "fault" : item.kind === "telemetry" ? "offline" : "attention"}>
                {item.kind === "incident" ? "Incident" : item.kind === "telemetry" ? "Telemetry" : "Forecast"}
              </StatusLabel>
              <Link href={item.href}>{item.assetCode || item.label || item.reasonText || item.href}</Link>
              {item.kind === "forecast" && <span> Estimate only. Opens a ticket: {String(item.opensTicket)}.</span>}
              {item.state && <span> {item.state}</span>}
            </li>
          ))}
        </ol>
      </section>
      <section className={styles.panel} aria-labelledby="graph-heading">
        <h2 id="graph-heading">Line graph</h2>
        <p className={styles.note}>Equipment relationships are on the plant page. This list is the same machines with their monitoring state.</p>
        <ul className={styles.graphList}>
          {board.graph.map((node) => (
            <li key={node.assetId}>
              <StatusLabel kind={TONE[node.primary as keyof typeof TONE] || "offline"}>{node.label}</StatusLabel>
              <Link href={node.href}>{node.code}</Link>
            </li>
          ))}
        </ul>
        <p><Link href="/ops/plant">Open plant topology</Link></p>
      </section>
      <section className={styles.panel} aria-labelledby="approval-heading">
        <h2 id="approval-heading">Outstanding approvals</h2>
        {!board.reviewer && <p>This role cannot approve. The list stays empty even if reviews exist.</p>}
        {board.reviewer && board.approvals.length === 0 && <p>No revision is waiting for you.</p>}
        {board.reviewer && (
          <ul>
            {board.approvals.map((item) => (
              <li key={`${item.kind}-${item.id}`}><Link href={item.href}>{item.label}</Link></li>
            ))}
          </ul>
        )}
      </section>
      <section className={styles.panel} aria-labelledby="connection-heading">
        <h2 id="connection-heading">Connections</h2>
        {board.connections.length === 0 && <p>No connection is registered for this line.</p>}
        <ul>
          {board.connections.map((item) => (
            <li key={item.connectionId}>
              <Link href={item.href}>{item.name}</Link>
              <span> {item.kind === "simulator" ? "Simulator fixture" : item.kind} · {item.status} · transport {item.transportState}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
