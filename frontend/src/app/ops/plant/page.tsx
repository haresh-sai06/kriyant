"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";
import { OpsClientError, getOpsDiscovery, type OpsDiscovery } from "@/lib/ops/client";
import { deviceBucket } from "@/lib/ops/discovery";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import styles from "@/components/ops/ops.module.css";

function PlantList() {
  const { persona } = usePersona();
  const params = useSearchParams();
  const discoveryId = params.get("discovery") ?? "";
  const bucket = params.get("bucket") ?? "";
  const [document, setDocument] = useState<OpsDiscovery | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!discoveryId) return;
    const generation = opsGeneration();
    const controller = new AbortController();
    const release = trackAbort(controller);
    getOpsDiscovery(persona.subject, discoveryId, controller.signal)
      .then((result) => {
        if (generation !== opsGeneration()) return;
        setDocument(result.data);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        setError(caught instanceof OpsClientError ? caught.message : "Operations request failed.");
      })
      .finally(() => release());
    return () => controller.abort();
  }, [persona.subject, discoveryId]);

  const streaming = (document?.report.streaming ?? 0) > 0;
  const devices = (document?.devices ?? []).filter((device) => {
    if (!bucket) return true;
    if (bucket === "analysis") return device.candidates.some((item) => item.mappingState === "confirmed");
    return deviceBucket(device, streaming) === bucket;
  });

  return (
    <OpsChrome title="Plant" lede="Filtered machines from one confirmed discovery. This list is not the topology graph.">
      {!discoveryId && <p className={styles.note}>Open a completion count to choose a filter.</p>}
      {error && <p role="alert">{error}</p>}
      {document && (
        <>
          <p className={styles.note}>
            {document.demo ? "Simulator" : document.identity}. Filter {bucket || "all"}. Suggested topology{" "}
            {document.suggestedTopology?.reviewed ? "reviewed" : "not reviewed"}.
          </p>
          {devices.length === 0 && <p>No machines in this filter.</p>}
          <ul>
            {devices.map((device) => (
              <li key={device.deviceKey}>
                <span className={styles.time}>{device.deviceKey}</span> {device.displayLabel}. Class {device.suggestedClass ?? "unresolved"}. Tags{" "}
                {device.candidates.map((item) => `${item.tagKey} (${item.band})`).join(", ")}.
              </li>
            ))}
          </ul>
          <p>
            <Link href="/ops/connections">Connections</Link>
          </p>
        </>
      )}
    </OpsChrome>
  );
}

export default function PlantPage() {
  return (
    <Suspense fallback={<p>Loading plant filter.</p>}>
      <PlantList />
    </Suspense>
  );
}
