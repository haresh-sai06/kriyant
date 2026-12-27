"use client";

import { RotateCcw } from "lucide-react";
import styles from "./spatial.module.css";

/** Presentation recovery only. The action does not call a factory fetch. */
export function InlineRecovery({
  title,
  detail,
  actionLabel,
  onAction,
}: {
  title: string;
  detail: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className={styles.recovery}>
      <h3>{title}</h3>
      <p>{detail}</p>
      <button type="button" onClick={onAction}>
        <RotateCcw size={16} aria-hidden="true" />
        {actionLabel}
      </button>
    </div>
  );
}
