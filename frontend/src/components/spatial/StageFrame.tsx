"use client";

import type { ReactNode } from "react";
import styles from "./spatial.module.css";

export function StageFrame({ toolbar, children }: { toolbar: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.stage} aria-label="Spatial preview" data-spatial-preview="on">
      <div className={styles.bar}>{toolbar}</div>
      {children}
    </section>
  );
}
