"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { InspectionRegion } from "@/components/spatial/InspectionSlot";
import { ARCHETYPE_CONTROLS, opsSignals } from "@/lib/spatial/inspect";
import {
  getOpsContext,
  getOpsDossier,
  getOpsSeries,
  listOpsAssetPipelines,
  patchOpsProfile,
  OpsClientError,
  type OpsDossier,
  type OpsPipelineSummary,
  type OpsSeries,
} from "@/lib/ops/client";
import {
  machineHref,
  parseTab,
  plantZone,
  rangeBounds,
  safeReturn,
  schematicKind,
  toPlot,
  type MachineTab,
  type RangePreset,
} from "@/lib/ops/machine";
import { ErrorState } from "./ErrorState";
import { MachineSchematic } from "./MachineSchematic";
import { usePersona } from "./OpsChrome";
import { SourceBadge } from "./SourceBadge";
import { StatusLabel } from "./StatusLabel";
import { TelemetryChart } from "./TelemetryChart";
import { TimeLabel } from "./TimeLabel";
import styles from "./ops.module.css";

const RANGES: RangePreset[] = ["15m", "1h", "8h", "custom"];

function SensorSection({
  signals,
  selectedSignalId,
  advisories,
  assetId,
  back,
  onSelect,
}: {
  signals: OpsDossier["asset"]["signals"];
  selectedSignalId: string | null;
  advisories: OpsDossier["predictions"]["live"];
  assetId: string;
  back: string;
  onSelect: (signalId: string) => void;
}) {
  return (
    <section aria-label="Sensors">
      <h3>Sensors</h3>
      <ul className={styles.hotspots}>
        {signals.map((item) => (
          <li key={item.signalId}>
            <button type="button" aria-pressed={item.signalId === selectedSignalId} onClick={() => onSelect(item.signalId)}>
              {item.code} · {item.value ?? "no value"} {item.unit} · {item.status}
            </button>
          </li>
        ))}
      </ul>
      <h3>Active advisories</h3>
      {advisories.length === 0 && <p className={styles.note}>No valid near-term advisory on this machine.</p>}
      <ul>
        {advisories.map((item) => (
          <li key={item.predictionId}>
            <Link href={`/ops/predictions?prediction=${encodeURIComponent(item.predictionId)}&asset=${encodeURIComponent(assetId)}&return=${encodeURIComponent(machineHref(assetId, { tab: "intelligence", signal: item.signalId, return: back }))}`}>
              {item.reasonText || item.reasonCode}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MachineDesk({ assetId }: { assetId: string }) {
  const { language } = useEnterprise();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { persona } = usePersona();
  const tab = parseTab(params.get("tab"));
  const signalId = params.get("signal");
  const range = (RANGES.includes(params.get("range") as RangePreset) ? params.get("range") : "1h") as RangePreset;
  const follow = params.get("follow") === "1";
  const back = safeReturn(params.get("return"));
  const [dossier, setDossier] = useState<OpsDossier | null>(null);
  const [series, setSeries] = useState<OpsSeries | null>(null);
  const [pipelines, setPipelines] = useState<OpsPipelineSummary[]>([]);
  const [zoneCode, setZoneCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const replaceQuery = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (!value) next.delete(key);
        else next.set(key, value);
      }
      const text = next.toString();
      router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const load = useCallback(async (signal: AbortSignal) => {
    setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
    try {
      const [context, body, pipes] = await Promise.all([
        getOpsContext(persona.subject, signal),
        getOpsDossier(persona.subject, assetId, signal),
        listOpsAssetPipelines(persona.subject, assetId, signal),
      ]);
      if (signal.aborted) return;
      setZoneCode(context.data.site.zone);
      setDossier(body.data);
      setPipelines(pipes.data.items);
      setError(null);
      setDenied(false);
      setLoading(false);
    } catch (caught) {
      if (signal.aborted || (caught instanceof OpsClientError && caught.code === "aborted")) return;
      setLoading(false);
      if (caught instanceof OpsClientError && (caught.status === 403 || caught.status === 404)) {
        setDenied(caught.status === 403);
        setError(caught.status === 404 ? "This machine is not on the signed-in line." : caught.message);
        setDossier(null);
        return;
      }
      setError(caught instanceof Error ? caught.message : "Machine request failed.");
    }
  }, [assetId, persona.subject]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal);
    let timer = 0;
    const tick = () => {
      if (document.visibilityState === "hidden") return;
      void load(controller.signal);
    };
    timer = window.setInterval(tick, 15000);
    const onHide = () => {
      if (document.visibilityState === "visible") void load(controller.signal);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [load]);

  const signals = dossier?.asset.signals ?? [];
  const selected = signals.find((item) => item.signalId === signalId) ?? signals[0] ?? null;
  const zone = plantZone(zoneCode);
  const windowQuery = useMemo(() => {
    const customFrom = params.get("from");
    const customTo = params.get("to");
    return rangeBounds(range, Date.now(), customFrom, customTo);
  }, [params, range, dossier?.asset.serverTime]);

  useEffect(() => {
    if (!selected || !windowQuery) return;
    const controller = new AbortController();
    getOpsSeries(persona.subject, assetId, { signalId: selected.signalId, from: windowQuery.from, to: windowQuery.to }, controller.signal)
      .then((result) => setSeries(result.data))
      .catch((caught) => {
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        setSeries(null);
      });
    return () => controller.abort();
  }, [assetId, persona.subject, selected?.signalId, windowQuery?.from, windowQuery?.to, follow && dossier?.asset.serverTime]);

  const opsInput = useMemo(() => {
    if (!dossier) return null;
    const classToken = dossier.machineClass?.trim() ?? "";
    const archetypeTrusted = ARCHETYPE_CONTROLS.some((token) => token === classToken);
    const plot = toPlot(series?.series[0]?.points ?? []);
    return {
      surface: "ops-machine" as const,
      industry: null,
      industrySource: "absent" as const,
      assetName: dossier.asset.code,
      language,
      labels: {},
      lineId: dossier.asset.lineId,
      lineLabel: dossier.asset.lineId,
      equipmentId: assetId,
      equipmentName: dossier.asset.code,
      equipmentCode: dossier.asset.code,
      signals: opsSignals({
        signals: signals,
        points: plot.map((point) => ({ t: point.t, value: point.value })),
        selectedId: signalId,
      }),
      bindings: dossier.components.flatMap((component) => (
        component.componentId && component.signalId
          ? [{ partId: component.componentId, signalId: component.signalId, verified: true as const }]
          : []
      )),
      assembly: null,
      geometry: null,
      geometryReviewed: false,
      archetype: archetypeTrusted ? classToken : null,
      archetypeTrusted,
      webgl: false,
      groups: null,
      window: windowQuery,
      canUpload: false,
      canSynthesize: false,
      fetchMode: offline ? "OFFLINE" as const : "LIVE" as const,
      controlledSignal: true,
      selectedSignalId: signalId,
      candidate: null,
    };
  }, [dossier, series, language, assetId, signals, signalId, windowQuery, offline]);

  if (!assetId) {
    return <ErrorState title="Machine id is missing">Open a machine from the line.</ErrorState>;
  }

  const source = selected?.source;
  const sourceKind = source?.simulator ? "simulator" : source?.kind === "external_gateway" || source?.kind === "gateway" ? "gateway" : source ? "sample" : "none";
  const limit = dossier?.limits.find((item) => item.signalId === selected?.signalId) ?? null;
  const advisory = dossier?.predictions.live.find((item) => item.signalId === selected?.signalId) ?? null;
  const slope = advisory?.slope != null ? Number(advisory.slope) : null;
  const forecastSeconds = advisory?.estimateSeconds != null ? Number(advisory.estimateSeconds) : null;
  const pipeline = pipelines[0];
  const points = series?.series[0]?.points ?? [];
  const canEdit = persona.role === "technician" || persona.role === "supervisor";

  return (
    <div className={styles.machine}>
      <div className={styles.row}>
        <Link href={back}>Back to line</Link>
        {pipeline && (
          <Link href={`/ops/pipelines/${pipeline.pipelineId}?return=${encodeURIComponent(machineHref(assetId, { tab, signal: selected?.signalId, return: back }))}`}>
            View pipeline
          </Link>
        )}
        <button type="button" onClick={() => void load(new AbortController().signal)}>Retry</button>
      </div>
      {offline && <p role="status">This browser reports offline. Shown data may be stale.</p>}
      {loading && !dossier && <p role="status">Loading the machine.</p>}
      {error && <ErrorState title="Machine unavailable" denied={denied} onRetry={() => void load(new AbortController().signal)}>{error}</ErrorState>}
      {dossier && (
        <>
          <header className={styles.machineHead}>
            <h2>{dossier.asset.code}</h2>
            <p>
              {dossier.machineClass ?? "Class unknown"} · mode {selected?.mode ?? "not recorded"} · state {dossier.asset.state}
            </p>
            <p>
              <SourceBadge kind={sourceKind} detail={source?.name} />
              <StatusLabel kind={selected?.status === "good" ? "ok" : selected?.status === "stale" ? "attention" : "offline"}>
                {selected?.status ?? "missing"}
              </StatusLabel>
              {dossier.openIncident ? (
                <Link href={`/incidents/${dossier.openIncident.incidentId}`}>View incident</Link>
              ) : (
                <span className={styles.note}>No open incident</span>
              )}
            </p>
            <p>
              Latest reading {selected?.value != null ? `${selected.value} ${selected.unit}` : "none"} ·{" "}
              <TimeLabel iso={selected?.observedAt} zone={zone?.iana} />
              {zone ? ` · ${zone.label}` : ""}
            </p>
            <p className={styles.note}>The latest reading stays on this header. The chart below uses the selected window and does not replace it.</p>
          </header>
          <div className={styles.tabs} role="tablist" aria-label="Machine sections">
            {(["overview", "telemetry", "intelligence", "history", "configuration"] as MachineTab[]).map((item) => (
              <button key={item} type="button" role="tab" aria-selected={tab === item} onClick={() => replaceQuery({ tab: item === "overview" ? null : item })}>
                {item[0]?.toUpperCase()}{item.slice(1)}
              </button>
            ))}
          </div>
          {tab === "overview" && (
            <InspectionRegion input={opsInput} onSelectSignal={(id) => replaceQuery({ signal: id })}>
              <div className={styles.machineSplit}>
                <MachineSchematic
                  kind={schematicKind(dossier.machineClass)}
                  selectedId={selected?.signalId ?? null}
                  onSelect={(id) => replaceQuery({ signal: id })}
                  signals={signals.map((item) => ({
                    signalId: item.signalId,
                    code: item.code,
                    componentId: dossier.components.find((component) => component.signalId === item.signalId)?.componentId ?? null,
                  }))}
                />
                <SensorSection
                  signals={signals}
                  selectedSignalId={selected?.signalId ?? null}
                  advisories={dossier.predictions.live}
                  assetId={assetId}
                  back={back}
                  onSelect={(id) => replaceQuery({ signal: id })}
                />
              </div>
            </InspectionRegion>
          )}
          {tab === "telemetry" && (
            <div className={styles.stack}>
              <SensorSection
                signals={signals}
                selectedSignalId={selected?.signalId ?? null}
                advisories={dossier.predictions.live}
                assetId={assetId}
                back={back}
                onSelect={(id) => replaceQuery({ signal: id })}
              />
            </div>
          )}
          {(tab === "overview" || tab === "telemetry") && selected && (
            <section aria-label="Selected window">
              <div className={styles.row}>
                {RANGES.map((item) => (
                  <button key={item} type="button" aria-pressed={range === item} onClick={() => replaceQuery({ range: item === "1h" ? null : item })}>
                    {item === "15m" ? "15 min" : item === "1h" ? "1 h" : item === "8h" ? "8 h" : "Custom"}
                  </button>
                ))}
              </div>
              {range === "custom" && (
                <form className={styles.row} onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  replaceQuery({ from: String(data.get("from") || ""), to: String(data.get("to") || "") });
                }}>
                  <label className={styles.field}>From<input name="from" type="datetime-local" required /></label>
                  <label className={styles.field}>To<input name="to" type="datetime-local" required /></label>
                  <button type="submit">Apply range</button>
                </form>
              )}
              <TelemetryChart
                points={points}
                unit={selected.unit}
                zoneLabel={zone?.label ?? "Plant zone not set"}
                threshold={limit ? Number(limit.value) : null}
                slopePerSecond={slope != null && Number.isFinite(slope) ? slope : null}
                forecastSeconds={forecastSeconds != null && Number.isFinite(forecastSeconds) ? forecastSeconds : null}
                liveFollow={follow}
                onToggleFollow={(value) => replaceQuery({ follow: value ? "1" : null })}
              />
            </section>
          )}
          {tab === "intelligence" && (
            <section>
              <h3>Intelligence</h3>
              <p className={styles.note}>R² is a fit statistic. It is not a confidence score. No failure probability is shown.</p>
              <ul>
                {dossier.predictions.latest.map((item) => (
                  <li key={item.predictionId}>
                    <Link href={`/ops/predictions?prediction=${item.predictionId}&asset=${assetId}`}>{item.reasonText || item.kind}</Link>
                    {" · revision "}{item.revision ?? "none"}
                    {item.estimateSeconds ? ` · ${item.estimateSeconds} s` : ""}
                  </li>
                ))}
              </ul>
              {dossier.predictions.latest.length === 0 && <p>No advisory has been stored for this machine.</p>}
            </section>
          )}
          {tab === "history" && (
            <ol className={styles.timeline}>
              {dossier.history.map((item, index) => (
                <li key={`${item.kind}-${item.at}-${index}`}>{item.at} · {item.kind} · {item.label}</li>
              ))}
              {points.some((point) => point.gapBefore) && <li>Selected window contains a data gap. The chart does not connect across it.</li>}
            </ol>
          )}
          {tab === "configuration" && (
            <section>
              <h3>Bindings</h3>
              <ul>
                {dossier.bindings.map((item) => (
                  <li key={item.bindingId}>{item.tag} · {item.unit} · revision {item.revision}</li>
                ))}
                {dossier.bindings.length === 0 && <li>No active binding.</li>}
              </ul>
              <h3>Lineage and thresholds</h3>
              <ul>
                {dossier.limits.map((item) => (
                  <li key={item.limitId}>{item.code} revision {item.revision}: {item.value} {item.unit}</li>
                ))}
                {dossier.sensors.map((item) => <li key={item}>Confirmed sensor label {item}</li>)}
              </ul>
              <p>Profile revision {dossier.profileRevision ?? "none"}.</p>
              {canEdit && dossier.profileRevision != null ? (
                <form onSubmit={(event) => {
                  event.preventDefault();
                  setNotice(null);
                  patchOpsProfile(persona.subject, assetId, { expectedRevision: dossier.profileRevision ?? 1, technicianNotes: notes })
                    .then(() => {
                      setNotice("Profile notes saved. Analysis may be queued. No limit was changed.");
                      void load(new AbortController().signal);
                    })
                    .catch((caught) => setNotice(caught instanceof Error ? caught.message : "Profile update failed."));
                }}>
                  <label className={styles.field}>Technician notes
                    <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={2000} />
                  </label>
                  <button type="submit">Save profile notes</button>
                </form>
              ) : (
                <p className={styles.note}>This role can read configuration. Profile changes stay with a technician or supervisor, and the server still checks the role.</p>
              )}
              {notice && <p role="status">{notice}</p>}
            </section>
          )}
        </>
      )}
    </div>
  );
}
