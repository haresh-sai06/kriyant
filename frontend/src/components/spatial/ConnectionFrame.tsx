"use client";

import type { ReactNode } from "react";
import { surfaceCopy, type HomeSurface } from "@/lib/spatial/home";
import { applyFocusRing } from "@/lib/spatial/preview";
import styles from "./spatial.module.css";

/**
 * Source label for an existing page. It does not fetch and it does not submit.
 * The child remains the only form.
 */
export function ConnectionFrame({
  surface,
  onClassic,
  children,
}: {
  surface: Exclude<HomeSurface, "home">;
  onClassic: () => void;
  children: ReactNode;
}) {
  const copy = surfaceCopy(surface);
  return (
    <section className={styles.stage} aria-label={copy.sourceLabel} data-surface={surface}>
      <div className={styles.bar}>
        <p className={styles.kicker}>{copy.kicker}</p>
        <p className={styles.source}>{copy.sourceLabel}</p>
        <button
          type="button"
          className={`${styles.barButton} ${styles.classic}`}
          onClick={() => {
            onClassic();
            requestAnimationFrame(() => {
              const heading = document.querySelector("h1");
              if (heading instanceof HTMLElement) applyFocusRing(heading);
            });
          }}
        >
          Classic view
        </button>
      </div>
      <p className={styles.priority}>{copy.note}</p>
      {children}
    </section>
  );
}
