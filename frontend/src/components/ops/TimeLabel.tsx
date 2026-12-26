"use client";

import { useState } from "react";
import styles from "./ops.module.css";

function formatUtc(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Invalid timestamp";
  return `${date.toISOString().replace("T", " ").replace(".000Z", "Z")} UTC`;
}

export function TimeLabel({
  iso,
  zone,
}: {
  iso: string | null | undefined;
  /** IANA zone from the server. Omitted when the plant zone is not loaded. */
  zone?: string | null;
}) {
  const [exact, setExact] = useState(false);
  if (!iso) {
    return <span className={styles.time}>Time not loaded</span>;
  }
  let local = "Plant zone not set";
  if (zone) {
    try {
      local = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        dateStyle: "medium",
        timeStyle: "medium",
      }).format(new Date(iso));
      local = `${local} (${zone})`;
    } catch {
      local = "Plant zone not recognized";
    }
  }
  return (
    <span className={styles.time}>
      <span>{exact || !zone ? formatUtc(iso) : local}</span>
      <button type="button" onClick={() => setExact((value) => !value)}>
        {exact || !zone ? "Show plant time" : "Show exact UTC"}
      </button>
    </span>
  );
}
