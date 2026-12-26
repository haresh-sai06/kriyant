import type { ReactNode } from "react";
import styles from "./ops.module.css";

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={styles.empty} role="status">
      <h2>{title}</h2>
      <div className={styles.lede}>{children}</div>
      {action}
    </div>
  );
}
