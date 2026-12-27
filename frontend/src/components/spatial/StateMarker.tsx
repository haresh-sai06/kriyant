"use client";

import { selectionMarker, type PreviewAssetRef } from "@/lib/spatial/preview";
import styles from "./spatial.module.css";

/** Selection is a square mark. It does not use warning or fault color. */
export function StateMarker({ asset }: { asset: PreviewAssetRef | null }) {
  const marker = selectionMarker(asset);
  return (
    <p className={styles.marker}>
      <span className={styles.swatch} data-kind={marker.kind} aria-hidden="true" />
      <span>{marker.label}</span>
    </p>
  );
}
