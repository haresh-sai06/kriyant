import type { ReactNode } from "react";
import styles from "./ops.module.css";
import { StatusLabel } from "./StatusLabel";

export function ErrorState({
  title,
  children,
  onRetry,
  denied,
}: {
  title: string;
  children: ReactNode;
  onRetry?: () => void;
  denied?: boolean;
}) {
  return (
    <div className={styles.errorBox} role="alert">
      <StatusLabel kind={denied ? "attention" : "fault"}>{denied ? "Not permitted" : "Request failed"}</StatusLabel>
      <h2>{title}</h2>
      <div className={styles.lede}>{children}</div>
      {onRetry && (
        <button type="button" className={styles.secondaryBtn} onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
