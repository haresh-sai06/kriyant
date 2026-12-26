import styles from "./ops.module.css";

export type SourceKind = "simulator" | "gateway" | "sample" | "none";

const COPY: Record<SourceKind, string> = {
  simulator: "Simulator",
  gateway: "Gateway",
  sample: "Recorded sample",
  none: "No source connected",
};

/** Source type is separate from transport health and incident severity. */
export function SourceBadge({ kind, detail }: { kind: SourceKind; detail?: string }) {
  const label = COPY[kind];
  return (
    <span className={styles.badge}>
      <span>{kind === "simulator" ? "Demo source" : "Source"}</span>
      <strong>{detail ? `${label}: ${detail}` : label}</strong>
    </span>
  );
}
