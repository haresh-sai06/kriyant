"use client";

import { useAccount } from "../Session";
import { useEffect, useState, type ReactNode } from "react";
import {
  PERSONAS,
  Persona,
  currentOrigin,
  readStoredPersona,
  storePersona,
  subscribeOrigin,
  type OriginNotice,
  type PersonaSubject,
} from "@/lib/v1Api";
import { discardOpsScope } from "@/lib/ops/scope";
import { OpsShell } from "./OpsShell";
import styles from "./ops.module.css";

export function usePersona() {
  const [persona, setPersona] = useState<Persona>(PERSONAS[0]);
  useEffect(() => {
    setPersona(readStoredPersona());
    const onChange = () => setPersona(readStoredPersona());
    window.addEventListener("kriyant-persona", onChange);
    window.addEventListener("storage", onChange);
    window.addEventListener("pageshow", onChange);
    return () => {
      window.removeEventListener("kriyant-persona", onChange);
      window.removeEventListener("storage", onChange);
      window.removeEventListener("pageshow", onChange);
    };
  }, []);
  function select(subject: PersonaSubject) {
    if (subject !== readStoredPersona().subject) discardOpsScope();
    storePersona(subject);
    setPersona(readStoredPersona());
  }
  const user = useAccount();
  const signedIn = PERSONAS.find(item => item.subject === user.subject);
  return { persona: signedIn ?? persona, select, signedIn };
}

export function useOrigin() {
  const [origin, setOrigin] = useState<OriginNotice>(currentOrigin());
  useEffect(() => subscribeOrigin(setOrigin), []);
  return origin;
}

/** Compatible adapter. Existing pages pass title, lede and children. One shell, one title. */
export function OpsChrome({
  title,
  lede,
  children,
}: {
  title: string;
  lede: string;
  children: ReactNode;
}) {
  const { persona, select, signedIn } = usePersona();
  const origin = useOrigin();
  const account=useAccount();
  return (
    <OpsShell persona={persona} onPersona={select} origin={origin}>
      <p className={styles.kicker}>{signedIn ? persona.site+" · "+persona.label+" · "+persona.role : account.name+" · "+title}</p>
      <h1>{title}</h1>
      <p className={styles.lede}>{lede}</p>
      {children}
    </OpsShell>
  );
}

export function ownerBadge(unowned: boolean, label: string) {
  if (unowned) return <span className="ops-pill warn">Unowned → Supervisor Queue</span>;
  return <span className="ops-pill">{label}</span>;
}

export function ticketBadge(status: string | null | undefined) {
  const pending = !status || status === "Ticket pending";
  return <span className={`ops-pill ${pending ? "pending" : ""}`}>{pending ? "Ticket pending" : status}</span>;
}

export function ackBadge(acknowledged: boolean) {
  return (
    <span className={`ops-pill ${acknowledged ? "ok" : "pending"}`}>
      {acknowledged ? "Acknowledged (receipt only)" : "Not acknowledged"}
    </span>
  );
}
