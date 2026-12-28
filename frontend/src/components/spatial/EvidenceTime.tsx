"use client";

import { Clock } from "lucide-react";
import { evidenceDetail, formatEvidenceLabel, readEvidenceTime } from "@/lib/spatial/preview";
import styles from "./spatial.module.css";

export function EvidenceTime({ raw }: { raw: string | null }) {
  const reading = readEvidenceTime(raw);
  const label = formatEvidenceLabel(reading);
  return (
    <p className={styles.time} title={evidenceDetail(reading)}>
      <Clock size={16} aria-hidden="true" />
      {reading.state === "shown" ? <time dateTime={reading.iso}>{label}</time> : <span>{label}</span>}
    </p>
  );
}
