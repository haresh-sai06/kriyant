"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";
import { EmptyState } from "@/components/ops/EmptyState";
import { ErrorState } from "@/components/ops/ErrorState";
import { ResponsiveTable } from "@/components/ops/ResponsiveTable";
import { SourceBadge } from "@/components/ops/SourceBadge";
import { StatusLabel } from "@/components/ops/StatusLabel";
import styles from "@/components/ops/ops.module.css";
import { OpsClientError, getOpsContext, listOpsConnections, mutateOpsConnection, setOpsScenario } from "@/lib/ops/client";
import { SCENARIO_OPTIONS, industryLabel, needsResume, setupHref } from "@/lib/ops/onboard";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import type { OpsConnection, OpsContext } from "@/lib/ops/types";
import { SpatialSurfaceGate } from "@/components/spatial/SpatialSurfaceGate";

export default function ConnectionsPage() {
  const { persona } = usePersona();
  const [rows, setRows] = useState<OpsConnection[] | null>(null);
  const [context, setContext] = useState<OpsContext | null>(null);
  const [error, setError] = useState<OpsClientError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    const generation = opsGeneration();
    const controller = new AbortController();
    const release = trackAbort(controller);
    Promise.all([
      getOpsContext(persona.subject, controller.signal),
      listOpsConnections(persona.subject, controller.signal),
    ])
      .then(([ctx, page]) => {
        if (generation !== opsGeneration()) return;
        setContext(ctx.data);
        setRows(page.data.items);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        setError(caught instanceof OpsClientError ? caught : new OpsClientError(0, "network", "Operations request failed.", null, null));
      })
      .finally(release);
    return () => controller.abort();
  }, [persona.subject, reloadKey]);

  const current = rows?.find((row) => row.connectionId === selected) ?? null;
  const canManage = context?.capabilities.manageSimulatorConnections === true;

  async function pauseOrResume(row: OpsConnection) {
    const action = row.lifecycle === "paused" ? "resume" : "pause";
    await mutateOpsConnection(persona.subject, row.connectionId, action);
    setReloadKey((value) => value + 1);
  }

  return (
    <SpatialSurfaceGate surface="ops-connections">
    <OpsChrome title="Connections" lede="Demo sources for this site and line. Simulation stays available. Gateway adapters appear only when a local fixture registry is configured.">
      <div className={styles.stack}>
        <div className={styles.row}>
          <Link className={styles.primary} href="/ops/onboard">Connect another source</Link>
        </div>
        {error && (
          <ErrorState
            title={error.code === "forbidden" ? "Permission denied" : error.status === 0 ? "Offline" : "Could not load connections"}
            denied={error.code === "forbidden"}
            onRetry={() => setReloadKey((value) => value + 1)}
          >
            <p>{error.message}</p>
          </ErrorState>
        )}
        {rows && rows.length === 0 && (
          <EmptyState title="No source connected" action={<Link className={styles.primary} href="/ops/onboard">Connect gateway</Link>}>
            <p>Create a labelled simulator for the authorized line. No plant network is contacted.</p>
          </EmptyState>
        )}
        {rows && rows.length > 0 && (
          <ResponsiveTable
            caption="Connections"
            rows={rows}
            empty={<p className={styles.note}>No connections in this page.</p>}
            rowKey={(row) => row.connectionId}
            columns={[
              { key: "name", header: "Name", cell: (row) => <Link href={`/ops/connections/${row.connectionId}`}>{row.name}</Link> },
              { key: "code", header: "Code", cell: (row) => <span className={styles.time}>{row.codePrefix ?? "pending"}</span> },
              { key: "industry", header: "Industry hint", cell: (row) => industryLabel(row.industryHint) },
              {
                key: "source",
                header: "Source",
                cell: (row) => <SourceBadge kind={row.simulator ? "simulator" : "gateway"} />,
              },
              {
                key: "state",
                header: "Lifecycle",
                cell: (row) => (
                  <StatusLabel kind={row.lifecycle === "paused" ? "offline" : row.transportState === "reachable" ? "ok" : "info"}>
                    {row.lifecycle ?? row.status}
                  </StatusLabel>
                ),
              },
              {
                key: "actions",
                header: "Setup",
                cell: (row) => (
                  <span className={styles.row}>
                    {needsResume(row.lifecycle) && <Link href={setupHref(row.connectionId)}>Resume setup</Link>}
                    <button type="button" className={styles.secondaryBtn} onClick={() => setSelected(row.connectionId)}>
                      Details
                    </button>
                  </span>
                ),
              },
            ]}
          />
        )}
        {current && (
          <section className={styles.card} aria-labelledby="connection-detail">
            <h2 id="connection-detail">{current.name}</h2>
            <p className={styles.note}>
              Line stays the membership line. Last contact {current.lastContactAt ?? "none"}. Last preview sample {current.lastSampleAt ?? "none"}. Manifest {current.manifestVersion ?? "not discovered"}.
            </p>
            {current.lastError && <p role="status">{current.lastError}</p>}
            {current.preview && (
              <p>
                Scenario {current.preview.scenario ?? "normal"} run <span className={styles.time}>{current.preview.scenarioRunId ?? "none"}</span>.
                Transition {current.preview.scenarioAt ?? "not set"}. Preview points {current.preview.pointCount}. This demo does not write samples.
              </p>
            )}
            <div className={styles.row}>
              <Link href={setupHref(current.connectionId)}>Resume setup</Link>
              {canManage && current.simulator && (
                <button type="button" className={styles.secondaryBtn} onClick={() => pauseOrResume(current)}>
                  {current.lifecycle === "paused" ? "Resume" : "Pause"}
                </button>
              )}
            </div>
            {canManage && current.simulator && (
              <form
                className={styles.field}
                onSubmit={async (event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  await setOpsScenario(persona.subject, current.connectionId, String(data.get("scenario")));
                  setReloadKey((value) => value + 1);
                }}
              >
                <label htmlFor="scenario">Demo scenario</label>
                <select id="scenario" name="scenario" defaultValue={current.preview?.scenario ?? "normal"}>
                  {SCENARIO_OPTIONS.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
                <button className={styles.primary} type="submit">Apply scenario</button>
                <p className={styles.note}>Visible to supervisors. Fictional demo control. It does not change approved limits or production timers.</p>
              </form>
            )}
          </section>
        )}
      </div>
    </OpsChrome>
    </SpatialSurfaceGate>
  );
}
