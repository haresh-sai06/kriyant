import type { ReactNode } from "react";
import styles from "./ops.module.css";

export type StatusKind = "ok" | "attention" | "fault" | "offline" | "info";

const TONE: Record<StatusKind, string> = {
  ok: styles.statusOk,
  attention: styles.statusAttention,
  fault: styles.statusFault,
  offline: styles.statusOffline,
  info: styles.statusInfo,
};

function Mark({ kind }: { kind: StatusKind }) {
  const common = { width: 14, height: 14, viewBox: "0 0 14 14", "aria-hidden": true as const };
  if (kind === "ok") {
    return (
      <svg {...common}>
        <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M4 7.2 6.1 9.2 10 4.8" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    );
  }
  if (kind === "attention") {
    return (
      <svg {...common}>
        <path d="M7 1.6 12.6 12.2H1.4L7 1.6Z" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M7 5.2v3.2" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="7" cy="10.2" r="0.7" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "fault") {
    return (
      <svg {...common}>
        <path d="M4.2 1.4h5.6L12.6 4.2v5.6L9.8 12.6H4.2L1.4 9.8V4.2L4.2 1.4Z" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M5 5l4 4M9 5 5 9" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    );
  }
  if (kind === "offline") {
    return (
      <svg {...common}>
        <path d="M3 7h3.2M7.8 7H11" stroke="currentColor" strokeWidth="1.4" />
        <path d="M5.2 4.2 8.8 9.8" stroke="currentColor" strokeWidth="1.3" />
        <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="7" cy="7" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function StatusLabel({ kind, children }: { kind: StatusKind; children: ReactNode }) {
  return (
    <span className={`${styles.status} ${TONE[kind]}`}>
      <Mark kind={kind} />
      <span>{children}</span>
    </span>
  );
}
