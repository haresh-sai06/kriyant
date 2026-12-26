"use client";

import type { ReactNode } from "react";
import styles from "./ops.module.css";

export function Inspector({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <aside className={styles.inspector} aria-label={title}>
      <div className={styles.inspectorHead}>
        <h2>{title}</h2>
        <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Close inspector">
          Close
        </button>
      </div>
      {children}
    </aside>
  );
}
