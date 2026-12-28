"use client";

import type { ReactNode, Ref } from "react";
import { X } from "lucide-react";
import styles from "./spatial.module.css";

export function InspectorSheet({
  id,
  open,
  title,
  subtitle,
  onClose,
  sheetRef,
  children,
}: {
  id: string;
  open: boolean;
  title: string;
  subtitle: string | null;
  onClose: () => void;
  sheetRef: Ref<HTMLElement>;
  children: ReactNode;
}) {
  return (
    <aside
      id={id}
      ref={sheetRef}
      className={styles.sheet}
      hidden={!open}
      tabIndex={-1}
      aria-label="Selected asset inspector"
    >
      <div className={styles.sheetHead}>
        <div>
          <p className={styles.kicker}>Inspector</p>
          <p className={styles.sheetTitle}>{title}</p>
          {subtitle ? <p className={styles.muted}>{subtitle}</p> : null}
        </div>
        <button type="button" className={styles.textButton} onClick={onClose}>
          <X size={16} aria-hidden="true" />
          Close
        </button>
      </div>
      <div className={styles.sheetBody}>{children}</div>
    </aside>
  );
}
