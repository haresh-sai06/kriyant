"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";
import { ErrorState } from "@/components/ops/ErrorState";
import { SourceBadge } from "@/components/ops/SourceBadge";
import styles from "@/components/ops/ops.module.css";
import { OpsClientError, getOpsDiagnostics, type OpsDiagnostics } from "@/lib/ops/client";
import { eventSummary, recoverySummary } from "@/lib/ops/diagnostics";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import { SpatialSurfaceGate } from "@/components/spatial/SpatialSurfaceGate";

export default function ConnectionDiagnosticsRoute() {
  return (
    <Suspense fallback={<p>Loading diagnostics</p>}>
      <ConnectionDiagnosticsPage />
    </Suspense>
  );
}

function ConnectionDiagnosticsPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const assetId = search.get("asset") ?? undefined;
  const { persona } = usePersona();
  const [body, setBody] = useState<OpsDiagnostics | null>(null);
  const [error, setError] = useState<OpsClientError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const connectionId = params.id;

  useEffect(() => {
    const generation = opsGeneration();
    const controller = new AbortController();
    const release = trackAbort(controller);
    getOpsDiagnostics(persona.subject, connectionId, assetId, controller.signal)
      .then((result) => {
        if (generation !== opsGeneration()) return;
        setBody(result.data);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        setError(caught instanceof OpsClientError ? caught : new OpsClientError(0, "network", "Operations request failed.", null, null));
      })
      .finally(release);
    return () => controller.abort();
  }, [persona.subject, connectionId, assetId, reloadKey]);

  return (
    <SpatialSurfaceGate surface="ops-connections">
    <OpsChrome title="Connection diagnostics" lede="Contact, event totals, mappings, and the latest worker heartbeat for this source.">
      <div className={styles.stack}>
        <Link href="/ops/connections">Back to connections</Link>
        {error && (
          <ErrorState
            title={error.code === "forbidden" ? "Permission denied" : error.status === 0 ? "Offline" : "Could not load diagnostics"}
            denied={error.code === "forbidden"}
            onRetry={() => setReloadKey((value) => value + 1)}
          >
            <p>{error.message}</p>
          </ErrorState>
        )}
        {body && (
          <section className={styles.card} aria-labelledby="diag-summary">
            <h2 id="diag-summary">{body.simulator ? "Simulator source" : "Gateway source"}</h2>
            <SourceBadge kind={body.simulator ? "simulator" : "gateway"} />
            <p className={styles.note}>{body.freshness.display} Excursion continuity stays {body.freshness.excursionGapS} seconds.</p>
            <dl className={styles.stack}>
              <div><dt>Last contact</dt><dd className={styles.time}>{body.lastContactAt ?? "No contact yet"}</dd></div>
              <div><dt>Source heartbeat</dt><dd className={styles.time}>{body.lastHeartbeatAt ?? "No heartbeat yet"}</dd></div>
              <div><dt>Events</dt><dd>{eventSummary(body.events)}</dd></div>
              <div><dt>Active mappings</dt><dd>{body.activeMappings}</dd></div>
              <div>
                <dt>Worker heartbeat</dt>
                <dd>{body.workerHeartbeat ? `${body.workerHeartbeat.kind} at ${body.workerHeartbeat.beatAt}` : "No worker heartbeat yet"}</dd>
              </div>
              <div>
                <dt>Latest analysis</dt>
                <dd>{body.latestAnalysis ? `${body.latestAnalysis.status} · revision ${body.latestAnalysis.revision ?? "none"}` : "No completed analysis yet"}</dd>
              </div>
              <div><dt>Transport</dt><dd>{body.transportState}</dd></div>
              <div><dt>Gateway recovery</dt><dd>{recoverySummary(body.recovery)}</dd></div>
            </dl>
            {body.errors.length > 0 && (
              <ul>
                {body.errors.map((item) => (
                  <li key={`${item.source}-${item.jobId ?? item.message}`}>{item.source}: {item.message}</li>
                ))}
              </ul>
            )}
            {body.errors.length === 0 && <p>No actionable errors.</p>}
            <h3>Mappings</h3>
            {body.mappings.length === 0 && <p>No active mappings.</p>}
            <ul>
              {body.mappings.map((row) => (
                <li key={row.bindingId}>
                  <Link href={`/ops/connections/${connectionId}?asset=${encodeURIComponent(row.assetId)}`}>{row.tag}</Link>
                  <span className={styles.time}> {row.unit}</span>
                </li>
              ))}
            </ul>
            {body.asset && (
              <div>
                <h3>Asset {body.asset.code ?? body.asset.assetId}</h3>
                <p>
                  {body.asset.incidentId ? <Link href={body.asset.href.incident ?? "/incidents"}>View incident</Link> : "No incident on this asset."}
                  {body.asset.href.pipeline ? <> · <Link href={body.asset.href.pipeline}>View pipeline</Link></> : null}
                </p>
                <p className={styles.note}>Deployment {body.asset.deploymentStatus ?? "none"}. Incident {body.asset.incidentState ?? "none"}.</p>
              </div>
            )}
          </section>
        )}
      </div>
    </OpsChrome>
    </SpatialSurfaceGate>
  );
}
