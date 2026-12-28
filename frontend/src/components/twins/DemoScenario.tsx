"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { enterpriseFetch } from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import styles from "./twins.module.css";

type Scenario = { loaded: boolean; running: boolean; drift?: boolean; asset_id?: string; sop_id?: string; incident_id?: string; order_id?: string; last_reading_at?: string };

export function DemoScenario({ onLoad }: { onLoad: () => void }) {
  const { orgId } = useEnterprise();
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const endpoint = "/v1/enterprise/demo-scenario";

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await enterpriseFetch<Scenario>(endpoint, { orgId });
        if (active) setScenario(next);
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
      setBusy(false);
    }
  }

  if (!scenario) return null;
  const connected = scenario.running && Date.now() - Date.parse(scenario.last_reading_at ?? "") < 10000;
  return <section className={`${styles.panel} ${styles.mbMd}`} aria-label="Three-twin demo scenario">
    <div className={styles.panelHead}>
      <h2 className={styles.panelTitle}>Three-twin factory demo</h2>
      {!scenario.loaded ? <button type="button" className={styles.btn} disabled={busy} onClick={() => void command("load")}>Load demo scenario</button> :
        <div className={styles.row}>
          <button type="button" role="switch" aria-checked={scenario.running} aria-label="Demo simulator" className={styles.btn}
            disabled={busy} onClick={() => void command(scenario.running ? "stop" : "start")}>
            Demo simulator {scenario.running ? "on" : "off"}
          </button>
          <button type="button" className={styles.btn} disabled={busy || !scenario.running || scenario.drift}
            onClick={() => void command("drift")}>Inject bearing drift</button>
        </div>}
    </div>
    {scenario.loaded && <div className={styles.panelBody}>
      <p>Demo CNC Mill Â |  {scenario.asset_id} Â |  {connected ? "Connected  |  simulated readings" : scenario.running ? "Waiting for fresh readings" : "Simulation paused"}</p>
      <div className={styles.row}>
        <Link href="/machine-twin">Machine Twin</Link>
        <Link href="/experience-twin">Bearing inspection SOP</Link>
        <Link href="/process-twin">Demo shifts & order</Link>
      </div>
      <p>Order DEMO-CNC-01 Â |  {scenario.incident_id ? `At risk Â |  Incident ${scenario.incident_id}` : "Awaiting simulated incident"}</p>
    </div>}
    {message && <p role="alert" className={styles.panelBody}>{message}</p>}
  </section>;
}
