"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { getOpsContext, getOpsDossier, listOpsPredictions, OpsClientError, type OpsPredictionDocument } from "@/lib/ops/client";
import { formatPlant, learningCopy, machineHref, plantZone, safeReturn, sortAdvisories } from "@/lib/ops/machine";
import { ErrorState } from "./ErrorState";
import { usePersona } from "./OpsChrome";
import { SourceBadge } from "./SourceBadge";
import { TimeLabel } from "./TimeLabel";
import styles from "./ops.module.css";

export function PredictionsBoard() {
  const params = useSearchParams();
  const { persona } = usePersona();
  const focus = params.get("prediction");
  const assetFilter = params.get("asset");
  const back = safeReturn(params.get("return"));
  const [rows, setRows] = useState<OpsPredictionDocument[]>([]);
  const [names, setNames] = useState<Record<string, { code: string; value: string | null; unit: string }>>({});
  const [zoneCode, setZoneCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    Promise.all([
      getOpsContext(persona.subject, controller.signal),
      listOpsPredictions(persona.subject, assetFilter ?? undefined, controller.signal),
    ])
      .then(async ([context, list]) => {
        setZoneCode(context.data.site.zone);
        const ordered = sortAdvisories(list.data.latest);
        setRows(ordered);
        const assets = [...new Set(ordered.map((row) => row.assetId))];
        const loaded = await Promise.all(
          assets.map(async (assetId) => {
            try {
              const dossier = await getOpsDossier(persona.subject, assetId, controller.signal);
              const signal = dossier.data.asset.signals[0];
              return [assetId, { code: dossier.data.asset.code, value: signal?.value ?? null, unit: signal?.unit ?? "" }] as const;
            } catch {
              return [assetId, { code: assetId, value: null, unit: "" }] as const;
            }
          }),
        );
        if (!controller.signal.aborted) {
          setNames(Object.fromEntries(loaded));
          setError(null);
          setLoading(false);
        }
      })
      .catch((caught) => {
        if (controller.signal.aborted || (caught instanceof OpsClientError && caught.code === "aborted")) return;
        setLoading(false);
        setDenied(caught instanceof OpsClientError && caught.status === 403);
        setError(caught instanceof Error ? caught.message : "Predictions request failed.");
      });
    return () => controller.abort();
  }, [persona.subject, assetFilter]);

  const zone = plantZone(zoneCode);
  const selected = rows.find((row) => row.predictionId === focus) ?? rows[0] ?? null;
  const learning = learningCopy(selected?.calculation);

  return (
    <div className={styles.split}>
      <div>
        <p><Link href={back}>Back</Link></p>
        {loading && <p role="status">Loading advisories.</p>}
        {error && <ErrorState title="Predictions unavailable" denied={denied}>{error}</ErrorState>}
        {!loading && rows.length === 0 && <p>No advisory is stored for this line. An empty list is not a health score.</p>}
        <table className={styles.table}>
          <caption>Near-term advisories, then learning or blocked targets</caption>
          <thead>
            <tr>
              <th>Asset</th>
              <th>Signal</th>
              <th>Current</th>
              <th>Threshold</th>
              <th>Estimate</th>
              <th>Freshness</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const asset = names[row.assetId];
              const estimate = row.reasonCode === "crossing_estimated" && row.estimateSeconds
                ? `${row.estimateSeconds} s`
                : row.reasonText || row.reasonCode || "Abstaining";
              return (
                <tr key={row.predictionId} data-selected={row.predictionId === selected?.predictionId}>
                  <td><Link href={machineHref(row.assetId, { tab: "intelligence", return: "/ops/predictions" })}>{asset?.code ?? row.assetId}</Link></td>
                  <td className={styles.time}>{row.signalId}</td>
                  <td>{asset?.value != null ? `${asset.value} ${asset.unit}` : "No current reading"}</td>
                  <td>{row.limitValue ? `${row.limitValue} ${row.unit ?? ""}` : "No reviewed threshold"}</td>
                  <td>{learningCopy(row.calculation) ?? estimate}</td>
                  <td><TimeLabel iso={row.asOf} zone={zone?.iana} /></td>
                  <td>
                    <Link href={`/ops/predictions?prediction=${encodeURIComponent(row.predictionId)}${assetFilter ? `&asset=${encodeURIComponent(assetFilter)}` : ""}`}>
                      Inspect
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {selected && (
        <aside className={styles.inspector} aria-label="Advisory inspector">
          <h2>Advisory</h2>
          {selected.demoReference && <SourceBadge kind="simulator" detail="Demo reference" />}
          <h3>What changed?</h3>
          <p>{selected.reasonText || "No reason text was stored."}</p>
          <h3>Which readings support this?</h3>
          <ul>
            {(selected.evidence ?? []).slice(0, 8).map((item, index) => (
              <li key={`${item.observedAt}-${index}`}>{item.observedAt ?? "time unset"} · {item.value ?? "value unset"}</li>
            ))}
            {(selected.evidence ?? []).length === 0 && <li>No evidence points were stored on this row.</li>}
          </ul>
          {learning && <p>{learning}</p>}
          <h3>What can I inspect?</h3>
          <p>
            <Link href={machineHref(selected.assetId, { tab: "telemetry", signal: selected.signalId, return: "/ops/predictions" })}>Open machine</Link>
            {selected.pipelineId && (
              <>
                {" · "}
                <Link href={`/ops/pipelines/${selected.pipelineId}?return=${encodeURIComponent(`/ops/predictions?prediction=${selected.predictionId}`)}`}>
                  Revision {selected.revision ?? "unnumbered"}
                </Link>
              </>
            )}
          </p>
          <h3>When does this estimate expire?</h3>
          <p>
            {selected.validUntil ? <TimeLabel iso={selected.validUntil} zone={zone?.iana} /> : "No expiry was stored."}
            {selected.expired ? " Expired." : ""}
          </p>
          {selected.baselineStart && selected.baselineEnd && (
            <p className={styles.note}>Evidence window {selected.baselineStart} to {selected.baselineEnd}. Configuration {selected.configVersion ?? "unset"}.</p>
          )}
          {zone && selected.asOf && <p className={styles.time}>{formatPlant(selected.asOf, zone.iana).local}</p>}
          <p className={styles.note}>{selected.fitR2Meaning} Fit R² {selected.fitR2 ?? "not computed"}. This advisory does not open a ticket.</p>
        </aside>
      )}
    </div>
  );
}
