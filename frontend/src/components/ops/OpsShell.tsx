"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState, type ReactNode } from "react";
import { AccountMenu } from "@/components/Session";
import { crumbFor } from "@/lib/ops/nav";
import type { OriginNotice, Persona, PersonaSubject } from "@/lib/v1Api";
import { PERSONAS } from "@/lib/v1Api";
import { OpsNav } from "./OpsNav";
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
  const pathname = usePathname() || "/ops";
  const crumbs = crumbFor(pathname);
  const [open, setOpen] = useState(false);
  const menuId = useId();

  useEffect(() => {
    setOpen(false);
  }, [pathname, persona.subject]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className={`${styles.root} ops`} data-ops-persona={persona.subject}>
      <div className={styles.frame}>
        {open && (
          <button type="button" className={styles.backdrop} aria-label="Close navigation" onClick={() => setOpen(false)} />
        )}
        <aside className={open ? `${styles.rail} ${styles.railOpen}` : styles.rail} id={menuId}>
          <Link href="/ops" className={styles.brand}>
            <strong>Kriyant</strong>
            <span>Operations</span>
          </Link>
          <nav aria-label="Operations">
            <OpsNav onNavigate={() => setOpen(false)} />
          </nav>
          <div className={styles.railFoot}>
            <p className={styles.note}>Demo persona {persona.label}. Not a production plant.</p>
            <Link href="/" className={styles.studioLink}>Open Studio</Link>
          </div>
        </aside>
        <div className={styles.column}>
          <header className={styles.context}>
            <button
              type="button"
              className={styles.menuButton}
              aria-expanded={open}
              aria-controls={menuId}
              onClick={() => setOpen((value) => !value)}
            >
              {open ? "Close menu" : "Menu"}
            </button>
            <nav aria-label="Breadcrumb">
              <ol className={styles.crumbs}>
                {crumbs.map((crumb, index) => {
                  const last = index === crumbs.length - 1;
                  return (
                    <li key={crumb.href}>
                      {index > 0 && <span className={styles.crumbSep} aria-hidden="true"> / </span>}
                      <Link href={crumb.href} aria-current={last ? "page" : undefined}>{crumb.label}</Link>
                    </li>
                  );
                })}
              </ol>
            </nav>
            <div className={styles.contextEnd}>
              <label className={styles.persona}>
                <span>Demo persona</span>
                <select
                  aria-describedby="ops-persona-hint"
                  value={persona.subject}
                  onChange={(event) => onPersona(event.target.value as PersonaSubject)}
                >
                  {PERSONAS.map((item) => (
                    <option key={item.subject} value={item.subject}>
                      {item.label} · {item.role} · {item.site}
                      {"incoming" in item && item.incoming ? " · incoming supervisor" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <p id="ops-persona-hint" className="sr-only">
                Chooses the seeded operations role for queue requests. This is separate from the Studio account sign-in.
              </p>
              <div className={styles.accountSlot}>
                <AccountMenu />
              </div>
            </div>
          </header>
          <div className={styles.body}>
            {origin.origin === "mock" && origin.message && (
              <p className={styles.banner} role="status">{origin.message}</p>
            )}
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
