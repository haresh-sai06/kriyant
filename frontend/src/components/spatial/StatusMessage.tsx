"use client";

import type { ReactNode } from "react";
import styles from "./spatial.module.css";

export function StatusMessage({
  tone,
  children,
}: {
  tone: "info" | "unavailable" | "empty";
  children: ReactNode;
}) {
  const toneClass =
    tone === "unavailable" ? styles.messageUnavailable : tone === "empty" ? styles.messageEmpty : styles.message;
  return (
    <p className={`${styles.message} ${toneClass}`} role="status">
      {children}
    </p>
  );
}
