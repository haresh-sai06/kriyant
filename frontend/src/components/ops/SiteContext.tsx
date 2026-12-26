import type { Persona } from "@/lib/v1Api";
import styles from "./ops.module.css";

/** Membership site from the demo persona. Line comes from the server in a later phase. */
export function SiteContext({ persona }: { persona: Persona }) {
  return (
    <div className={styles.site}>
      <strong>Demo site · {persona.site}</strong>
      <span>Line not loaded from the server. Persona {persona.label}, role {persona.role}.</span>
    </div>
  );
}
