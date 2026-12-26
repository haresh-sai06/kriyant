"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  OpsClientError,
  getOpsContext,
  getOpsSnapshot,
  getOpsTopology,
  placeOpsTopology,
  type OpsSnapshot,
  type OpsTopology,
} from "@/lib/ops/client";
import type { OpsContext } from "@/lib/ops/types";
import { layoutGraph, nextDelay, pointsAttr, type PlacedNode } from "@/lib/ops/plant";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { usePersona } from "./OpsChrome";
import { StatusLabel, type StatusKind } from "./StatusLabel";
import { TimeLabel } from "./TimeLabel";
import styles from "./ops.module.css";

type Mode = "graph" | "list" | "overview";

const HEALTH_KIND: Record<string, StatusKind> = {
  normal: "ok",
  warning: "attention",
  unknown: "offline",
  incident: "fault",
  observing: "info",
};

function messageOf(caught: unknown): string {
  if (caught instanceof OpsClientError) {
    if (caught.code === "aborted") return "";
    if (caught.status === 403) return "You do not have access to this line.";
    return caught.message;
  }
  return "Operations request failed.";
}

export function PlantBoard({ mode }: { mode: Mode }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() || "/ops";
  const lineId = params.get("line");
  const assetQuery = params.get("asset") ?? "";
  const statusQuery = params.get("status") ?? "";
  const view = params.get("view") === "list" || mode === "list" ? "list" : "graph";
  const discovery = params.get("discovery");
  const [search, setSearch] = useState("");
  const [context, setContext] = useState<OpsContext | null>(null);
  const [snapshot, setSnapshot] = useState<OpsSnapshot | null>(null);
  const [topology, setTopology] = useState<OpsTopology | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 16, y: 12 });
  const [placing, setPlacing] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inspectorRef = useRef<HTMLElement | null>(null);
  const listId = useId();
  const { persona } = usePersona();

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

  useEffect(() => {
    const subject = persona.subject;
    const requestedLine = lineId;
    setContext(null);
    setSnapshot(null);
    setTopology(null);
    setError(null);
    setStale(false);
    let failures = 0;
    let hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
    let timer = 0;
    let run = 0;
    let stopped = false;
    let active = new AbortController();

    async function tick() {
      if (stopped || hidden) return;
      const id = ++run;
      active.abort();
      active = new AbortController();
      const drop = trackAbort(active);
      const started = opsGeneration();
      try {
        const [contextResult, snapshotResult, topologyResult] = await Promise.all([
          getOpsContext(subject, active.signal),
          getOpsSnapshot(subject, active.signal),
          getOpsTopology(subject, requestedLine, active.signal),
        ]);
        if (stopped || id !== run || started !== opsGeneration()) return;
        setContext(contextResult.data);
        setSnapshot(snapshotResult.data);
        setTopology(topologyResult.data);
        setError(null);
        setStale(false);
        failures = 0;
      } catch (caught: unknown) {
        if (stopped || id !== run || started !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        failures += 1;
        setStale(true);
        const text = messageOf(caught);
        if (text) setError(text);
      } finally {
        drop();
        if (!stopped && id === run && !hidden) {
          timer = window.setTimeout(() => void tick(), nextDelay(failures));
        }
      }
    }

    function onVisibility() {
      hidden = document.visibilityState === "hidden";
      window.clearTimeout(timer);
      if (!hidden) void tick();
    }

    document.addEventListener("visibilitychange", onVisibility);
    void tick();
    return () => {
      stopped = true;
      run += 1;
      window.clearTimeout(timer);
      active.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [persona.subject, lineId, reloadKey]);

  useEffect(() => {
    if (!topology) return;
    const match = topology.nodes.find((node) => node.assetId === assetQuery || node.code === assetQuery);
    setSelectedId(match?.assetId ?? null);
  }, [assetQuery, topology]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedId(null);
        replaceQuery({ asset: null });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [replaceQuery]);

  const zone = context?.site.zone ?? null;
  const assets = snapshot?.assets ?? [];
  const byAsset = useMemo(() => new Map(assets.map((asset) => [asset.assetId, asset])), [assets]);
  const nodes = topology?.nodes ?? [];
  const filtered = nodes.filter((node) => {
    const asset = byAsset.get(node.assetId);
    const primary = asset?.monitor?.primary ?? (node.activeBindings > 0 ? "unknown" : "observing");
    if (statusQuery && primary !== statusQuery) return false;
    if (!search.trim()) return true;
    const hay = `${node.code} ${node.machineClass ?? ""}`.toLowerCase();
    return hay.includes(search.trim().toLowerCase());
  });
  const layout = useMemo(() => {
    const visible = new Set(filtered.map((node) => node.assetId));
    return layoutGraph(
      filtered.map((node) => ({ id: node.assetId, lineId: node.lineId, label: node.code })),
      (topology?.edges ?? [])
        .filter((edge) => visible.has(edge.fromAssetId) && visible.has(edge.toAssetId))
        .map((edge) => ({ from: edge.fromAssetId, to: edge.toAssetId })),
      topology?.placements ?? [],
    );
  }, [filtered, topology]);
  const placed = new Map(layout.nodes.map((node) => [node.id, node]));
  const selected = nodes.find((node) => node.assetId === selectedId) ?? null;
  const selectedAsset = selected ? byAsset.get(selected.assetId) : undefined;
  const incident = snapshot?.incidents.find((item) => item.assetId === selected?.assetId && item.state !== "closed");
  const reading = selectedAsset?.signals.find((signal) => signal.value != null) ?? selectedAsset?.signals[0];
  const monitor = selectedAsset?.monitor;
  const curator = Boolean(context?.capabilities.curateMappings);
  const empty = topology && snapshot && nodes.length === 0 && assets.length === 0;
  const showGraph = mode !== "overview" && view === "graph";

  function selectNode(assetId: string, code: string, openInspector: boolean) {
    setSelectedId(assetId);
    replaceQuery({ asset: code });
    if (openInspector) inspectorRef.current?.focus();
  }

  function moveSelection(step: number) {
    if (filtered.length === 0) return;
    const index = filtered.findIndex((node) => node.assetId === selectedId);
    const next = filtered[(index + step + filtered.length) % filtered.length];
    selectNode(next.assetId, next.code, false);
  }

  function fit(node?: PlacedNode) {
    const viewBox = viewportRef.current?.getBoundingClientRect();
    if (!viewBox) return;
    const target = node
      ? { x: node.x - 24, y: node.y - 24, width: node.width + 48, height: node.height + 48 }
      : { x: 0, y: 0, width: layout.width, height: layout.height };
    const scale = Math.min(viewBox.width / target.width, viewBox.height / target.height, 1.4);
    setZoom(Number.isFinite(scale) && scale > 0 ? scale : 1);
    setPan({ x: 16 - target.x * (scale || 1), y: 12 - target.y * (scale || 1) });
  }

  async function savePlacement(assetId: string, x: number, y: number) {
    if (!curator || !topology?.lineId || topology.structuralRevision == null) return;
    const others = (topology.placements ?? []).filter((item) => item.assetId !== assetId);
    try {
      await placeOpsTopology(persona.subject, {
        lineId: topology.lineId,
        expectedRevision: topology.structuralRevision,
        placements: [...others, { assetId, x: Math.round(x), y: Math.round(y) }],
      });
      setReloadKey((value) => value + 1);
    } catch (caught: unknown) {
      const text = messageOf(caught);
      if (text) setError(text);
    }
  }

  const attention = assets
    .filter((asset) => asset.monitor && asset.monitor.primary !== "normal")
    .sort((a, b) => a.code.localeCompare(b.code));

  return (
    <div className={styles.plant}>
      {mode !== "overview" && (
        <div className={styles.toolbar} role="toolbar" aria-label="Plant view">
          <label className={styles.field}>
            Line
            <select
              aria-label="Line"
              value={lineId ?? topology?.lineId ?? ""}
              onChange={(event) => replaceQuery({ line: event.target.value || null, asset: null })}
            >
              {(topology?.lines ?? []).map((line) => (
                <option key={line.lineId} value={line.lineId}>
                  {line.code} {line.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            Health
            <select aria-label="Health filter" value={statusQuery} onChange={(event) => replaceQuery({ status: event.target.value || null })}>
              <option value="">All health states</option>
              <option value="incident">Incident</option>
              <option value="warning">Warning</option>
              <option value="unknown">Unknown</option>
              <option value="observing">Observing</option>
              <option value="normal">Normal</option>
            </select>
          </label>
          <label className={styles.field}>
            Search
            <input aria-label="Search machines" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Machine code" />
          </label>
          {showGraph && (
            <>
              <button type="button" onClick={() => setZoom((value) => Math.min(2, value + 0.15))}>Zoom in</button>
              <button type="button" onClick={() => setZoom((value) => Math.max(0.4, value - 0.15))}>Zoom out</button>
              <button type="button" onClick={() => fit(selectedId ? placed.get(selectedId) : undefined)}>Fit selection</button>
              <button type="button" onClick={() => { setZoom(1); setPan({ x: 16, y: 12 }); }}>Reset view</button>
            </>
          )}
          {mode === "graph" && (
            <button type="button" aria-pressed={view === "list"} onClick={() => replaceQuery({ view: view === "list" ? null : "list" })}>
              {view === "list" ? "Show graph" : "Show list"}
            </button>
          )}
          {curator && showGraph && (
            <button type="button" aria-pressed={placing} onClick={() => setPlacing((value) => !value)}>
              {placing ? "Stop placing" : "Place nodes"}
            </button>
          )}
        </div>
      )}
      <div className={styles.legendRow}>
        <ul className={styles.legend} aria-label="Health legend">
          <li><StatusLabel kind="ok">Normal</StatusLabel></li>
          <li><StatusLabel kind="attention">Warning</StatusLabel></li>
          <li><StatusLabel kind="offline">Unknown</StatusLabel></li>
          <li><StatusLabel kind="fault">Incident</StatusLabel></li>
          <li><StatusLabel kind="info">Observing</StatusLabel></li>
          <li><StatusLabel kind="attention">Stale</StatusLabel></li>
        </ul>
        <p className={styles.note}>
          Equipment relationships. Last updated <TimeLabel iso={snapshot?.serverTime} zone={zone} />.
          {topology?.suggested === false && " Suggested manifest edges are not drawn."}
          {discovery ? " Discovery filter is kept in the address. It does not add edges." : ""}
        </p>
      </div>
      {error && !snapshot && (
        <ErrorState title="Line snapshot unavailable" denied={error.includes("access")} onRetry={() => setReloadKey((value) => value + 1)}>
          {error}
        </ErrorState>
      )}
      {!snapshot && !error && <p role="status">Loading the line snapshot.</p>}
      {empty && (
        <EmptyState title="No machines on this line" action={<Link className={styles.primary} href="/ops/onboard">Connect gateway</Link>}>
          <p>Onboarding confirms a source before this line shows equipment. This page does not invent readings.</p>
        </EmptyState>
      )}
      {stale && snapshot && (
        <div className={styles.staleOverlay} role="status">
          <p>Showing the last snapshot. The latest request did not succeed.</p>
          <button type="button" onClick={() => setReloadKey((value) => value + 1)}>Retry</button>
        </div>
      )}
      {mode === "overview" && snapshot && (
        <div className={styles.stack}>
          <section className={styles.card} aria-labelledby="attention-heading">
            <h2 id="attention-heading">Needs attention</h2>
            {attention.length === 0 && <p className={styles.note}>No asset is outside Normal. An empty incident list is not treated as healthy by itself.</p>}
            <ul className={styles.fleet}>
              {attention.map((asset) => (
                <li key={asset.assetId}>
                  <Link href={`/ops/plant?asset=${encodeURIComponent(asset.code)}&line=${encodeURIComponent(asset.lineId)}`}>
                    {asset.code}
                  </Link>
                  <StatusLabel kind={HEALTH_KIND[asset.monitor?.primary ?? "unknown"]}>{asset.monitor?.label ?? "Unknown"}</StatusLabel>
                  {asset.monitor?.stale && <StatusLabel kind="attention">Stale</StatusLabel>}
                </li>
              ))}
            </ul>
          </section>
          <section className={styles.card} aria-labelledby="line-status-heading">
            <h2 id="line-status-heading">Line status</h2>
            <p className={styles.note}>{topology?.lineCode ?? "Line"} structural revision {topology?.structuralRevision ?? 0}. Telemetry stays on the snapshot.</p>
            <ul className={styles.fleet}>
              {["incident", "warning", "unknown", "observing", "normal"].map((primary) => (
                <li key={primary}>
                  <StatusLabel kind={HEALTH_KIND[primary]}>{primary}</StatusLabel>
                  <span className={styles.time}>{assets.filter((asset) => asset.monitor?.primary === primary).length}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className={styles.card} aria-labelledby="events-heading">
            <h2 id="events-heading">Recent open incidents</h2>
            {snapshot.incidents.length === 0 && <p className={styles.note}>No open incidents in this snapshot.</p>}
            <ul className={styles.fleet}>
              {snapshot.incidents.map((item) => (
                <li key={item.incidentId}>
                  <Link href={`/incidents/${item.incidentId}`}>View incident</Link>
                  <span className={styles.time}>{item.state}</span>
                  <TimeLabel iso={item.openedAt} zone={zone} />
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      {mode !== "overview" && snapshot && topology && !empty && (
        <div className={showGraph ? styles.graphFrame : styles.stack}>
          {showGraph && (
            <div
              className={styles.viewport}
              ref={viewportRef}
              onPointerDown={(event) => {
                if (event.target !== event.currentTarget && !(event.target instanceof Element && event.target.classList.contains(styles.plane))) return;
                const originX = event.clientX;
                const originY = event.clientY;
                const start = pan;
                function move(next: PointerEvent) {
                  setPan({ x: start.x + next.clientX - originX, y: start.y + next.clientY - originY });
                }
                function up() {
                  window.removeEventListener("pointermove", move);
                  window.removeEventListener("pointerup", up);
                }
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                  event.preventDefault();
                  moveSelection(1);
                }
                if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                  event.preventDefault();
                  moveSelection(-1);
                }
              }}
            >
              <div className={styles.plane} style={{ width: layout.width, height: layout.height, transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
                <svg className={styles.edgeLayer} width={layout.width} height={layout.height} aria-hidden="true">
                  <defs>
                    <pattern id="ops-grid" width="24" height="24" patternUnits="userSpaceOnUse">
                      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="currentColor" strokeWidth="0.5" />
                    </pattern>
                    <marker id="ops-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
                      <path d="M0,0 L6,3 L0,6 Z" fill="currentColor" />
                    </marker>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#ops-grid)" />
                  {layout.edges.map((edge) => (
                    <polyline key={`${edge.from}-${edge.to}`} points={pointsAttr(edge.points)} fill="none" stroke="currentColor" strokeWidth="1.4" markerEnd="url(#ops-arrow)" />
                  ))}
                </svg>
                {filtered.map((node) => {
                  const spot = placed.get(node.assetId);
                  if (!spot) return null;
                  const asset = byAsset.get(node.assetId);
                  const state = asset?.monitor;
                  const metric = asset?.signals.find((signal) => signal.value != null) ?? asset?.signals[0];
                  return (
                    <button
                      key={node.assetId}
                      type="button"
                      className={node.assetId === selectedId ? `${styles.graphNode} ${styles.graphNodeOn}` : styles.graphNode}
                      style={{ left: spot.x, top: spot.y, width: spot.width }}
                      aria-pressed={node.assetId === selectedId}
                      onClick={() => selectNode(node.assetId, node.code, false)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          selectNode(node.assetId, node.code, true);
                        }
                      }}
                      onPointerDown={(event) => {
                        if (!placing) return;
                        event.stopPropagation();
                        const originX = event.clientX;
                        const originY = event.clientY;
                        const startX = spot.x;
                        const startY = spot.y;
                        function move(next: PointerEvent) {
                          const dx = (next.clientX - originX) / zoom;
                          const dy = (next.clientY - originY) / zoom;
                          const button = event.currentTarget as HTMLButtonElement;
                          button.style.left = `${startX + dx}px`;
                          button.style.top = `${startY + dy}px`;
                        }
                        function up(next: PointerEvent) {
                          window.removeEventListener("pointermove", move);
                          window.removeEventListener("pointerup", up);
                          const dx = (next.clientX - originX) / zoom;
                          const dy = (next.clientY - originY) / zoom;
                          void savePlacement(node.assetId, startX + dx, startY + dy);
                        }
                        window.addEventListener("pointermove", move);
                        window.addEventListener("pointerup", up);
                      }}
                    >
                      <strong>{node.code}</strong>
                      <span>{node.machineClass ?? "Class unknown"}</span>
                      <span className={styles.time}>
                        {metric?.value != null ? `${metric.value} ${metric.unit}` : "No sample"}
                        {metric?.ageSeconds != null ? ` · ${metric.ageSeconds}s` : ""}
                      </span>
                      <StatusLabel kind={HEALTH_KIND[state?.primary ?? "unknown"]}>{state?.label ?? "Unknown"}</StatusLabel>
                      {state?.stale && <StatusLabel kind="attention">Stale</StatusLabel>}
                      {spot.unlinked && <span className={styles.note}>Unlinked</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <ul className={showGraph ? `${styles.fleet} ${styles.listFallback}` : styles.fleet} id={listId} aria-label="Machines">
              {filtered.map((node) => {
                const asset = byAsset.get(node.assetId);
                const state = asset?.monitor;
                const metric = asset?.signals.find((signal) => signal.value != null) ?? asset?.signals[0];
                return (
                  <li key={node.assetId}>
                    <button type="button" aria-pressed={node.assetId === selectedId} onClick={() => selectNode(node.assetId, node.code, true)}>
                      <strong>{node.code}</strong> {node.machineClass ?? "Class unknown"}
                    </button>
                    <span className={styles.time}>{metric?.value != null ? `${metric.value} ${metric.unit}` : "No sample"}</span>
                    <StatusLabel kind={HEALTH_KIND[state?.primary ?? "unknown"]}>{state?.label ?? "Unknown"}</StatusLabel>
                    {state?.stale && <StatusLabel kind="attention">Stale</StatusLabel>}
                    {!node.linked && <span className={styles.note}>Unlinked</span>}
                    <Link href={`/ops/machines/${encodeURIComponent(node.assetId)}?return=${encodeURIComponent(`/ops/machines?line=${node.lineId}`)}`}>Open</Link>
                  </li>
                );
              })}
            </ul>
          {selected && (
            <aside className={styles.inspector} ref={inspectorRef} tabIndex={-1} aria-label={`${selected.code} inspector`}>
              <h2>{selected.code}</h2>
              <p>{selected.machineClass ?? "Class unknown"}</p>
              <p>
                <StatusLabel kind={HEALTH_KIND[monitor?.primary ?? "unknown"]}>{monitor?.label ?? "Unknown"}</StatusLabel>
                {monitor?.stale && <StatusLabel kind="attention">Stale</StatusLabel>}
              </p>
              <dl className={styles.facts}>
                <div><dt>Latest</dt><dd>{reading?.value != null ? `${reading.value} ${reading.unit}` : "No sample"}</dd></div>
                <div><dt>Age</dt><dd>{reading?.ageSeconds != null ? `${reading.ageSeconds} seconds` : "No sample"}</dd></div>
                <div><dt>Mode</dt><dd>{reading?.mode ?? "Not recorded"}</dd></div>
                <div><dt>Source</dt><dd>{reading?.source?.simulator ? "Simulator" : reading?.source?.kind ?? "No source"} · {reading?.source?.transport ?? "transport unknown"}</dd></div>
                <div><dt>Profile revision</dt><dd>{selected.profileRevision ?? "No profile"}</dd></div>
                <div><dt>Structural revision</dt><dd>{topology?.structuralRevision ?? 0}</dd></div>
                <div><dt>Time above limit</dt><dd>{topology?.timeAboveLimit ?? "Not recorded"}</dd></div>
                <div><dt>Forecast</dt><dd>{topology?.forecastReady ? "Ready" : "Not available"}</dd></div>
              </dl>
              {incident ? (
                <Link href={`/incidents/${incident.incidentId}`}>View incident</Link>
              ) : (
                <p className={styles.note}>No open incident for this machine.</p>
              )}
              <p>
                <Link href={`/ops/machines/${encodeURIComponent(selected.assetId)}?return=${encodeURIComponent(`/ops/plant?asset=${selected.code}&line=${selected.lineId}`)}`}>Open machine</Link>
              </p>
              <button type="button" onClick={() => { setSelectedId(null); replaceQuery({ asset: null }); }}>Close inspector</button>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}


