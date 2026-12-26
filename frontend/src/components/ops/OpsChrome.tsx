"use client";

import { useAccount, AccountMenu } from "../Session";
import Link from "next/link";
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

export function usePersona() {
  const [persona, setPersona] = useState<Persona>(PERSONAS[0]);
  useEffect(() => {
    setPersona(readStoredPersona());
    const onChange = () => setPersona(readStoredPersona());
    window.addEventListener("kriyant-persona", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("kriyant-persona", onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);
  function select(subject: PersonaSubject) {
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
  return (
    <div className="ops">
      <header className="ops-bar">
        <Link href="/" className="ops-brand">Kriyant</Link>
        <nav aria-label="Operations">
          <Link href="/incidents">Incidents</Link>
          <Link href="/handover">Handover</Link>
          <Link href="/">Studio</Link>
        </nav>
        {signedIn ? <AccountMenu/> : <label className="ops-persona">
          Persona
          <select
            aria-label="Demo persona"
            value={persona.subject}
            onChange={(event) => select(event.target.value as PersonaSubject)}
          >
            {PERSONAS.map((item) => (
              <option key={item.subject} value={item.subject}>
                {item.label} · {item.role} · {item.site}
                {"incoming" in item && item.incoming ? " · incoming supervisor" : ""}
              </option>
            ))}
          </select>
        </label>}
      </header>
      {origin.origin === "mock" && origin.message && (
        <p className="ops-banner" role="status">{origin.message}</p>
      )}
      <main className="ops-main">
        <div className="ops-title">
          <p className="ops-kicker">{persona.site} · {persona.label} · {persona.role}</p>
          <h1>{title}</h1>
          <p>{lede}</p>
        </div>
        {children}
      </main>
    </div>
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
