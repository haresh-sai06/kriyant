"use client";

import { Server } from "lucide-react";
import { sourceCopy, type TwinFetchMode } from "@/lib/spatial/preview";
import styles from "./spatial.module.css";

export function SourceLabel({ mode }: { mode: TwinFetchMode }) {
  const copy = sourceCopy(mode);
  return (
    <p className={styles.source} title={copy.detail}>
      <Server size={16} aria-hidden="true" />
      <span>{copy.title}</span>
      <strong>{copy.short}</strong>
    </p>
  );
}
