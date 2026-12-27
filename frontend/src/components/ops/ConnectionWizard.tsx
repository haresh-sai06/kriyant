"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { OpsClientError, createOpsConnection, getOpsConnection, getOpsContext, importOpsMapping, listOpsAdapters, mutateOpsConnection } from "@/lib/ops/client";
import { INDUSTRY_OPTIONS, selectableSources, validateMappingText, industryLabel, wizardStep, type AdapterCatalogItem } from "@/lib/ops/onboard";
import type { OpsConnection, OpsContext } from "@/lib/ops/types";
import { discardOpsScope, opsGeneration, trackAbort } from "@/lib/ops/scope";
import { DiscoveryReview } from "./DiscoveryReview";
import { ErrorState } from "./ErrorState";
import styles from "./ops.module.css";

export function ConnectionWizard({
  subject,
  connectionId,
}: {
  subject: string;
  connectionId?: string;
}) {
  const router = useRouter();
  const [context, setContext] = useState<OpsContext | null>(null);
  const [connection, setConnection] = useState<OpsConnection | null>(null);
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState<(typeof INDUSTRY_OPTIONS)[number]["id"]>("automotive");
  const [adapters, setAdapters] = useState<AdapterCatalogItem[]>([]);
  const [serialNote, setSerialNote] = useState("RS-485 is disabled.");
  const [sourceId, setSourceId] = useState("simulator");
  const [mappingText, setMappingText] = useState("");
  const [mappingErrors, setMappingErrors] = useState<string[]>([]);
  const [error, setError] = useState<OpsClientError | null>(null);
  const [pending, setPending] = useState(false);
  const [offline, setOffline] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const generation = opsGeneration();
    const controller = new AbortController();
    const release = trackAbort(controller);
    setPending(true);
    setError(null);
    const loadContext = getOpsContext(subject, controller.signal);
    const loadConnection = connectionId
      ? getOpsConnection(subject, connectionId, controller.signal)
      : Promise.resolve(null);
    const loadAdapters = listOpsAdapters(subject, controller.signal);
    Promise.all([loadContext, loadConnection, loadAdapters])
      .then(([ctx, row, catalog]) => {
        if (generation !== opsGeneration()) return;
        setContext(ctx.data);
        setConnection(row?.data ?? null);
        setAdapters(catalog.data.items);
        setSerialNote(catalog.data.serial.reason);
        setOffline(false);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        if (caught instanceof OpsClientError && caught.status === 0) setOffline(true);
        setError(caught instanceof OpsClientError ? caught : new OpsClientError(0, "network", "Operations request failed.", null, null));
      })
      .finally(() => {
        if (generation === opsGeneration()) setPending(false);
        release();
      });
    return () => controller.abort();
  }, [subject, connectionId, reloadKey]);

  useEffect(() => {
    if (!connection || connection.lifecycle !== "discovering") return;
    const timer = window.setTimeout(() => setReloadKey((value) => value + 1), 2000);
    return () => window.clearTimeout(timer);
  }, [connection]);

  const step = wizardStep(connection?.lifecycle);
  const line = context?.lines[0];
  const canManage = context?.capabilities.manageSimulatorConnections === true;
  const canGateway = context?.capabilities.manageExternalGateways === true;
  const sources = selectableSources(adapters);
  const selected = sources.find((item) => item.id === sourceId) ?? sources[0];

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!line || (selected.id === "simulator" ? !canManage : !canGateway)) return;
    setPending(true);
    setError(null);
    try {
      const created = await createOpsConnection(subject, {
        name: name.trim(),
        kind: selected.id === "simulator" ? "simulator" : "external_gateway",
        lineId: line.lineId,
        industryHint: industry,
        transportState: "unknown",
        ...(selected.id === "simulator" ? {} : { adapterId: selected.id, sourceRef: selected.sourceRef ?? undefined }),
      });
      router.push(`/ops/onboard/${created.data.connectionId}`);
    } catch (caught) {
      setError(caught instanceof OpsClientError ? caught : new OpsClientError(0, "network", "Operations request failed.", null, null));
      setPending(false);
    }
  }

  async function onAction(action: "test" | "discover" | "pause" | "resume") {
    if (!connection) return;
    setPending(true);
    setError(null);
    try {
      await mutateOpsConnection(subject, connection.connectionId, action);
      const refreshed = await getOpsConnection(subject, connection.connectionId);
      setConnection(refreshed.data);
    } catch (caught) {
      setError(caught instanceof OpsClientError ? caught : new OpsClientError(0, "network", "Operations request failed.", null, null));
    } finally {
      setPending(false);
    }
  }

  if (error && !context) {
    return (
      <ErrorState
        title={error.code === "forbidden" ? "Permission denied" : offline ? "Offline" : "Could not load setup"}
        denied={error.code === "forbidden"}
        onRetry={() => {
          discardOpsScope();
          setReloadKey((value) => value + 1);
        }}
      >
        <p>{error.message}</p>
      </ErrorState>
    );
  }

  return (
    <div className={styles.stack}>
      <ol className={styles.steps} aria-label="Setup steps">
        <li aria-current={step === 1 ? "step" : undefined}>1. Site and name</li>
        <li aria-current={step === 2 ? "step" : undefined}>2. Test source</li>
        <li aria-current={step === 3 ? "step" : undefined}>3. Discover devices</li>
        <li aria-current={step === 4 ? "step" : undefined}>4. Review mappings</li>
        <li aria-current={step === 5 ? "step" : undefined}>5. Completion</li>
      </ol>
      {pending && !connection && <p className={styles.note}>Loading stored setup.</p>}
      {context && (
        <section className={styles.card} aria-labelledby="site-step">
          <h2 id="site-step">Site and line</h2>
          <p>
            {context.site.name} ({context.site.code}). Zone {context.site.zone}. Line {line?.name ?? "not assigned"} ({line?.code ?? "none"}).
          </p>
          <p className={styles.note}>Taken from membership. A site id in a form is not used.</p>
        </section>
      )}
      {step === 1 && context && (
        <form className={styles.stack} onSubmit={onCreate}>
          <label className={styles.field} htmlFor="display-name">
            Display name
            <input id="display-name" name="displayName" value={name} onChange={(event) => setName(event.target.value)} required maxLength={160} />
          </label>
          <label className={styles.field} htmlFor="industry-hint">
            Industry hint
            <select id="industry-hint" name="industryHint" value={industry} onChange={(event) => setIndustry(event.target.value as typeof industry)}>
              {INDUSTRY_OPTIONS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
          <fieldset className={styles.stack}>
            <legend>Source</legend>
            {sources.map((source) => (
              <label key={source.id} className={styles.choice}>
                <input
                  type="radio"
                  name="source"
                  value={source.id}
                  checked={sourceId === source.id}
                  onChange={() => setSourceId(source.id)}
                  disabled={source.id !== "simulator" && !canGateway}
                />
                <span>{source.label}</span>
                <span className={styles.note}>{source.note}{source.fixture ? " Fixture." : ""}</span>
              </label>
            ))}
          </fieldset>
          <p className={styles.note}>{serialNote} The browser does not connect to equipment and does not hold gateway credentials.</p>
          {selected.id === "simulator" && !canManage && <p className={styles.note}>This persona cannot create a simulator connection.</p>}
          {selected.id !== "simulator" && !canGateway && <p className={styles.note}>This persona cannot create a gateway connection.</p>}
          <button className={styles.primary} type="submit" disabled={pending || !name.trim() || !line || (selected.id === "simulator" ? !canManage : !canGateway)}>
            Continue
          </button>
        </form>
      )}
      {connection && step >= 2 && (
        <section className={styles.card} aria-labelledby="source-step">
          <h2 id="source-step">Source</h2>
          <p>
            {connection.name}. Code <span className={styles.time}>{connection.codePrefix}</span>. Industry {industryLabel(connection.industryHint)}. {connection.simulator ? "Demo simulator." : `Gateway fixture ${connection.sourceRef ?? "unbound"}.`}
          </p>
          {connection.simulator ? (
            step === 2 && (
              <button className={styles.primary} type="button" onClick={() => onAction("test")} disabled={pending || !canManage}>
                Test simulator
              </button>
            )
          ) : (
            <div className={styles.stack}>
              <p className={styles.note}>Source reference {connection.sourceRef ?? "not bound"}. Adapter {connection.adapterId ?? "not bound"}. Identity {connection.gatewayIdentity?.status ?? "absent"}.</p>
              <label className={styles.field} htmlFor="mapping-import">
                Mapping import
                <textarea id="mapping-import" name="mapping" value={mappingText} onChange={(event) => setMappingText(event.target.value)} rows={6} spellCheck={false} />
              </label>
              {mappingErrors.length > 0 && (
                <ul>
                  {mappingErrors.map((item) => (
                    <li key={item} role="alert">{item}</li>
                  ))}
                </ul>
              )}
              <div className={styles.row}>
                <button
                  className={styles.primary}
                  type="button"
                  disabled={pending || !canGateway}
                  onClick={() => {
                    const checked = validateMappingText(mappingText);
                    setMappingErrors(checked.errors);
                    if (checked.errors.length > 0) return;
                    setPending(true);
                    importOpsMapping(subject, connection.connectionId, { points: checked.points })
                      .then(async (result) => {
                        setMappingErrors(result.data.validationErrors);
                        const refreshed = await getOpsConnection(subject, connection.connectionId);
                        setConnection(refreshed.data);
                      })
                      .catch((caught: unknown) => {
                        setError(caught instanceof OpsClientError ? caught : new OpsClientError(0, "network", "Operations request failed.", null, null));
                      })
                      .finally(() => setPending(false));
                  }}
                >
                  Import mapping
                </button>
                <button className={styles.secondaryBtn} type="button" onClick={() => onAction("test")} disabled={pending || !canGateway}>
                  Test again
                </button>
              </div>
              <p className={styles.note}>Test again checks the trusted local registry. It does not open a socket from this browser.</p>
            </div>
          )}
          {connection.lastError && <p role="status">{connection.lastError}</p>}
        </section>
      )}
      {connection && step === 3 && (
        <section className={styles.card} aria-labelledby="discover-step">
          <h2 id="discover-step">Discovery</h2>
          <p className={styles.note}>
            Progress comes from stored jobs. Closing this page does not stop the server. Lifecycle {connection.lifecycle}. Transport {connection.transportState}.
          </p>
          {connection.lifecycle === "discovering" && <p role="status">Discovery is queued. This view refreshes from the server.</p>}
          {connection.progress?.jobs.map((job) => (
            <p key={job.jobId}>
              <span className={styles.time}>{job.kind}</span> {job.status}
              {job.lastError ? ` — ${job.lastError}` : ""}
            </p>
          ))}
          {connection.manifest && (
            <div>
              <p>Manifest {connection.manifest.version}. {connection.manifest.devices.length} devices. Cadence {connection.manifest.cadenceS}s. Demo data.</p>
              <p className={styles.note}>{connection.manifest.fictionalLimits?.label} Approved: {connection.manifest.fictionalLimits?.approved ? "yes" : "no"}.</p>
              <ul>
                {connection.manifest.devices.map((device) => (
                  <li key={device.deviceKey}>
                    {device.label} ({device.deviceKey}) {device.unclassified ? "unclassified" : device.equipmentClass}.{" "}
                    {device.signals.map((signal) => `${signal.rawAlias}${signal.unit ? ` ${signal.unit}` : " unit missing"}`).join(", ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {connection.preview && (
            <p>Preview points {connection.preview.pointCount}. Incidents from preview {connection.preview.incidentsCreated}. Samples written: {connection.preview.writesSamples ? "yes" : "no"}.</p>
          )}
          <div className={styles.row}>
            {connection.lifecycle !== "discovered" && connection.lifecycle !== "paused" && connection.lifecycle !== "observing" && connection.lifecycle !== "needs_mapping" && (
              <button className={styles.primary} type="button" onClick={() => onAction("discover")} disabled={pending || !canManage}>
                Start discovery
              </button>
            )}
            <Link className={styles.secondaryBtn} href="/ops/connections">Back to connections</Link>
            <Link className={styles.secondaryBtn} href="/ops/onboard">Connect another source</Link>
          </div>
          {error && <p role="alert">{error.message}</p>}
        </section>
      )}
      {connection && connection.latestDiscoveryRunId && step >= 4 && (
        <DiscoveryReview
          subject={subject}
          discoveryId={connection.latestDiscoveryRunId}
          canCurate={context?.capabilities.curateMappings === true}
          onUpdated={() => setReloadKey((value) => value + 1)}
        />
      )}
      {!pending && !error && context && context.lines.length === 0 && (
        <p className={styles.note}>No line is assigned to this membership.</p>
      )}
    </div>
  );
}
