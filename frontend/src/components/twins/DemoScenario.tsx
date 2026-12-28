"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { enterpriseFetch } from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import styles from "./twins.module.css";

type Scenario = { process?: boolean; experience?: boolean; completed?: number; consultations?: number; loaded: boolean; running: boolean; drift?: boolean; asset_id?: string; sop_id?: string; incident_id?: string; order_id?: string; last_reading_at?: string };

export function DemoScenario({ onLoad }: { onLoad: () => void }) {
  const { orgId } = useEnterprise();
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const revision = useRef(0);
  const endpoint = "/v1/enterprise/demo-scenario";

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const version = revision.current;
        const next = await enterpriseFetch<Scenario>(endpoint, { orgId });
        if (active && version === revision.current) setScenario(next);
      } catch { /* The scenario is optional outside dev. */ }
      if (active) timer = setTimeout(poll, 3000);
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [orgId]);

  const incidentId = scenario?.incident_id;
  const refresh = useRef(onLoad);
  refresh.current = onLoad;
  useEffect(() => { if (incidentId) refresh.current(); }, [incidentId]);

  async function command(action: string) {
    revision.current++;
    setBusy(true);
    setMessage("");
    try {
      setScenario(await enterpriseFetch<Scenario>(endpoint, {
        orgId, method: "POST", body: JSON.stringify({ action }),
      }));
      onLoad();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Demo scenario request failed.");
    } finally {
      revision.current++;
      setBusy(false);
    }
  }

  if (!scenario) return null;
  const connected = scenario.running && Date.now() - Date.parse(scenario.last_reading_at ?? "") < 10000;
  return <section className={`${styles.panel} ${styles.mbMd}`} aria-label="Three-twin demo scenario">
    <div className={styles.panelHead}>
      <h2 className={styles.panelTitle}>Three-twin factory demo</h2>
      {!scenario.loaded ? <button data-demo-load type="button" className={styles.btn} disabled={busy} onClick={() => void command("load")}>Load demo scenario</button> :
        <div className={styles.row}>
          {(["machine","process","experience"] as const).map(key => {
            const on = key === "machine" ? scenario.running : !!scenario[key];
            return <button key={key} type="button" role="switch" aria-checked={on}
              aria-label={key + " demo simulator"} className={styles.twinSwitch} disabled={busy}
              onClick={() => void command(key === "machine" ? (on ? "stop" : "start") : key + (on ? "_off" : "_on"))}>
              <span aria-hidden="true"/>{key} · {on ? "On" : "Off"}
            </button>;
          })}
          <button type="button" className={styles.btn} disabled={busy || !scenario.running || scenario.drift}
            onClick={() => void command("drift")}>Inject bearing drift</button>
        </div>}
    </div>
    {scenario.loaded && <div className={styles.panelBody}>
      <p>Demo CNC Mill  | {scenario.asset_id}  | {connected ? "Connected | simulated readings" : scenario.running ? "Waiting for fresh readings" : "Simulation paused"}</p>
      <div className={styles.row}>
        <Link href="/machine-twin">Machine Twin</Link>
        <Link href="/experience-twin">Bearing inspection SOP</Link>
        <Link href="/process-twin">Demo shifts & order</Link>
      </div>
      <p>Order DEMO-CNC-01 · {scenario.completed ?? 0}/100 parts · {scenario.consultations ?? 0} simulated SOP views | {scenario.incident_id ? `At risk  | Incident ${scenario.incident_id}` : "Awaiting simulated incident"}</p>
    </div>}
    {message && <p role="alert" className={styles.panelBody}>{message}</p>}
  </section>;
}
