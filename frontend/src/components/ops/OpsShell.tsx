"use client";

import { Ribbon } from "../Ribbon";
import type { ReactNode } from "react";
import type { OriginNotice, Persona, PersonaSubject } from "@/lib/v1Api";
import styles from "./ops.module.css";

export function OpsShell({
  persona,
  onPersona,
  origin,
  children,
}: {
  persona: Persona;
  onPersona: (subject: PersonaSubject) => void;
  origin: OriginNotice;
  children: ReactNode;
}) {
  return (
    <>
      <Ribbon view="process" plant={persona.site} status="Operations" refresh={() => window.location.reload()} />
      <div className={`${styles.root} ops`} data-ops-persona={persona.subject}>
        <main className={styles.body}>
          {origin.origin === "mock" && origin.message && (
            <p className={styles.banner} role="status">{origin.message}</p>
          )}
          {children}
        </main>
      </div>
    </>
  );
}
