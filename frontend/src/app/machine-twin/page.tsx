"use client";

import {TwinVoice} from "@/components/chrome/TwinVoice";
import { TwinMark } from "@/components/twins/TwinMark";
import { DemoScenario } from "@/components/twins/DemoScenario";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, Cpu, Link2, Sparkles } from "lucide-react";
import TelemetryChart from "@/components/twins/TelemetryChart";
import SimulatorPanel from "@/components/twins/SimulatorPanel";
import TwinSynthesizer from "@/components/twins/TwinSynthesizer";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { InspectionRegion } from "@/components/spatial/InspectionSlot";
import { enterpriseIndustry, signalsFromEnterprise } from "@/lib/spatial/inspect";
import {
  fetchMachineDetail,
  fetchMachines,
  formatInr,
  subscribeOrgChanged,
  type DataSourceMode,
  type FaultType,
  type MachineAsset,
  type TelemetrySignal,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

export default function MachineTwinPage() {
  const { language, activeOrg, session, orgId } = useEnterprise();
  const storageKey="kriyant-machine-"+orgId;
  const [machines, setMachines] = useState<MachineAsset[]>([]);
  const [source, setSource] = useState<DataSourceMode>("LIVE");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filter,setFilter]=useState("");
  const visibleMachines=machines.filter(m=>[m.name,m.code,m.id,m.status].join(" ").toLowerCase().includes(filter.trim().toLowerCase()));
  const [selectedId, setSelectedId] = useState<string>("");
  const [liveTelemetry, setLiveTelemetry] = useState<Record<string, Array<{ t: string; value: number }>>>({});
  const [synthOpen, setSynthOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [forecastSample,setForecastSample]=useState(0);
  const [feedStatus, setFeedStatus] = useState("Awaiting readings");

  const loadMachines = useCallback(async (preferred?:string) => {
    setLoading(true);
    const res = await fetchMachines();
    setMachines(res.machines);
    setSource(res.source);
    setErrorMsg(res.error ?? null);
    const saved=sessionStorage.getItem(storageKey);
    setSelectedId((prev) =>
      preferred && res.machines.some(m=>m.id===preferred) ? preferred : res.machines.some((m) => m.id === prev) ? prev : saved && res.machines.some(m=>m.id===saved) ? saved : res.machines[0]?.id ?? ""
    );
    setLoading(false);
  }, [storageKey]);

  useEffect(()=>{if(selectedId)sessionStorage.setItem(storageKey,selectedId);},[selectedId,storageKey]);

  useEffect(() => {
    void loadMachines();
    return subscribeOrgChanged(() => {
      void loadMachines();
    });
  }, [loadMachines]);

  useEffect(() => {
    setLiveTelemetry({});
    setForecastSample(0);
    setFeedStatus("Awaiting readings");
    if (!selectedId) {
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const res = await fetchMachineDetail(selectedId);
      if (!active) return;
      if (!res.error) setLiveTelemetry(res.telemetry);
      setFeedStatus(res.error ? "Feed unavailable" : res.latestReading === null ? "Awaiting readings" :
        Date.now() - res.latestReading < 20000 ? "Connected" : "Readings stale");
      if (!res.error) {
        const fleet = await fetchMachines();
        if (active && !fleet.error) {
          setMachines(fleet.machines);
          setForecastSample(res.latestReading ?? 0);
        }
      }
      timer = setTimeout(refresh, 3000);
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [selectedId]);

  const selected = useMemo(
    () => machines.find((m) => m.id === selectedId) ?? machines[0] ?? null,
    [machines, selectedId]
  );

  const chartsToRender: TelemetrySignal[] = useMemo(() => {
    if (!selected) return [];
    const keys = Object.keys(liveTelemetry);
    if (keys.length > 0) {
      return keys.map((k) => {
        const pts = liveTelemetry[k];
        const last = pts[pts.length - 1]?.value ?? null;
        return {
          name: k,
          label: k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          unit: k.includes("temp") ? "°C" : k.includes("press") ? "bar" : k.includes("vib") ? "mm/s" : "",
          value: last,
          warnLimit: null,
          critLimit: null,
          minExpected: 0,
          maxExpected: Math.max(1, ...pts.map((p) => p.value)) * 1.15,
          trend: "stable",
          history: pts.map((p) => ({ t: p.t, value: p.value })),
        };
      });
    }
    return selected.signals;
  }, [selected, liveTelemetry]);

  const industry = enterpriseIndustry(activeOrg?.industry);
  const canWrite = Boolean(session?.permissions.includes("twins:write") || session?.permissions.includes("*"));
  const inspectionInput = useMemo(() => {
    if (!selected) return null;
    return {
      surface: "machine-twin" as const,
      industry: industry.industry,
      industrySource: industry.source,
      assetName: selected.name,
      language,
      labels: {},
      lineId: selected.line || selected.site || selected.id,
      lineLabel: [selected.site, selected.department, selected.line].filter(Boolean).join(" · "),
      equipmentId: selected.id,
      equipmentName: selected.name,
      equipmentCode: selected.code,
      signals: signalsFromEnterprise({
        telemetry: liveTelemetry,
        stored: selected.signals.map((signal) => ({ name: signal.name, value: signal.value, unit: signal.unit })),
      }),
      bindings: [],
      assembly: null,
      geometry: selected.geometrySpec ?? null,
      geometryReviewed: false,
      archetype: null,
      archetypeTrusted: false,
      webgl: false,
      groups: null,
      window: null,
      canUpload: canWrite,
      canSynthesize: canWrite,
      fetchMode: source === "LIVE" ? "LIVE" as const : "OFFLINE" as const,
      candidate: null,
    };
  }, [selected, liveTelemetry, industry.industry, industry.source, language, canWrite, source]);

  const handleFaultApplied = (_fault: FaultType, message: string) => {
    setBanner(message);
    void loadMachines();
  };

  const handleMaterialized = (_created: MachineAsset[], msg: string) => {
    setBanner(msg);
    void loadMachines(_created[0]?.id);
  };

  return (
    <div className={styles.page} data-studio="machine">
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>ASSET DIGITAL TWINS</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>
              {source}
            </span>
          </div>
          <h1 className={styles.title}>Machine health</h1>
          <p className={styles.subtitle}>Inspect sensor readings, projected equipment life and fault simulations.</p>
        </div>
        <TwinMark surface="machine"/>
        <div className={styles.headerActions}>
          {(session?.auth_provider==="public_demo"||session?.permissions.some(p=>p==="*"||p==="connectors:manage"))&&
            <Link href="/?view=connect" className={styles.btn}>Add assets</Link>}
          <TwinVoice className={styles.btn} snapshot={{view:"Machine Twin",selected:selected?{id:selected.id,name:selected.name,status:selected.status,health:selected.healthScore,remainingHours:selected.rulHours,drift:selected.driftScore}:null,feedStatus}}/>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSynthOpen(true)}>
            <Sparkles size={13} /> Synthesize New 3D Twin
          </button>
        </div>
      </header>
      <DemoScenario onLoad={() => void loadMachines()} />

      {errorMsg && (
        <div className={`${styles.notice} ${styles.mbMd}`}>
          <span>API offline ({errorMsg}).</span>
        </div>
      )}

      {banner && (
        <div className={`${styles.notice} ${styles.mbMd}`}>
          <Activity size={14} color="var(--t-accent)" />
          <span>{banner}</span>
        </div>
      )}

      {loading && machines.length === 0 ? (
        <div className={styles.stack} aria-label="Loading machine twins">
          <div className={styles.skeleton} style={{ height: 52 }} />
          <div className={styles.splitSide}>
            <div className={styles.skeleton} style={{ height: 320 }} />
            <div className={styles.skeleton} style={{ height: 320 }} />
          </div>
        </div>
      ) : !loading && machines.length === 0 ? (
        <div className={styles.panel}>
          <div className={`${styles.panelBody} ${styles.emptyState}`}>
            <Cpu size={28} color="var(--t-muted)" />
            <h2 className={styles.emptyTitle}>Connect your first machine</h2>
            <p className={styles.emptyCopy}>
              Choose Add assets for a simulated dataset or a registered feed. You can also create a 3D model from a description.
            </p>
            <div className={styles.row} style={{ justifyContent: "center" }}>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSynthOpen(true)}>
                <Sparkles size={13} /> Synthesize 3D Twin
              </button>
              <Link href="/organisation?mode=onboarding" className={styles.btn}>Open Onboarding</Link>
            </div>
          </div>
        </div>
      ) : selected ? (
        <>
          <div className={styles.mbMd}>
            {!selected.id.startsWith("demo-cnc-") && <SimulatorPanel assetId={selected.id} onFaultApplied={handleFaultApplied} />}
          </div>

          <div className={styles.splitSide}>
            <aside className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}><Cpu size={13} /> Asset Fleet ({machines.length})</h2>
              </div>
              <div className={styles.filters}>
                <input type="search" className={styles.input} aria-label="Filter fleet" placeholder="Find by name, code or status" value={filter} onChange={e=>setFilter(e.target.value)}/>
              </div>
              <div className={styles.browse}>
                {!visibleMachines.length&&<p className={styles.panelBody}>No matching machines.</p>}
                {visibleMachines.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`${styles.listItem} ${m.id === selected.id ? styles.listItemActive : ""}`}
                    onClick={() => setSelectedId(m.id)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className={styles.num} style={{ fontSize: 12, fontWeight: 600 }}>
                        {m.id} · {m.code}
                      </div>
                      <div className={styles.muted} style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {m.name}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div className={`${styles.num} ${m.healthScore !== null && m.healthScore < 72 ? styles.accentValue : ""}`} style={{ fontSize: 13, fontWeight: 600 }}>
                        {m.healthScore !== null ? `${m.healthScore}%` : "—"}
                      </div>
                      <div className={styles.muted} style={{ fontSize: 11, fontFamily: "var(--t-mono)" }}>
                        {m.rulHours !== null ? `${m.rulHours}h` : "—"}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </aside>

            <InspectionRegion input={inspectionInput} onSynthesize={() => setSynthOpen(true)}>
            <div className={styles.stack}>
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <div>
                    <div className={styles.kicker} style={{ marginBottom: 2 }}>
                      {selected.site || "Plant"} · {selected.department || "Dept"} · {selected.line || "Line"}
                    </div>
                    <h2 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>{selected.name}</h2>
                  </div>
                  <div className={styles.row}>
                    <span className={styles.badge}>
                      <Link2 size={10} /> {selected.protocol} · {selected.endpoint}
                    </span>
                    <span data-machine-id={selected.id} data-feed={feedStatus} className={`${styles.badge} ${feedStatus === "Connected" ? styles.badgeLive : styles.badgeMuted}`}>{feedStatus}</span>
                    <span className={`${styles.badge} ${selected.status === "critical" ? styles.badgeCritical : selected.status === "warning" ? styles.badgeAccent : styles.badgeLive}`}>
                      {selected.status}
                    </span>
                  </div>
                </div>

                <div className={styles.panelBody}>
                  <div className={`${styles.kpiRow} ${styles.mbMd}`}>
                    <div className={styles.kpiCell}>
                      <div className={styles.kpiLabel}>Health Score</div>
                      <div className={`${styles.kpiValue} ${selected.healthScore !== null && selected.healthScore < 72 ? styles.accentValue : ""}`}>
                        {selected.healthScore !== null ? <>{selected.healthScore}<span style={{ fontSize: 13 }}>/100</span></> : "—"}
                      </div>
                    </div>
                    <div className={styles.kpiCell}>
                      <div className={styles.kpiLabel}>RUL Forecast</div>
                      <div data-sample={forecastSample} data-rul={selected.rulHours ?? ""} className={styles.kpiValue}>{selected.rulHours !== null ? `${selected.rulHours}h` : "—"}</div>
                      <div className={styles.kpiSub}>
                        {selected.rulLowHours !== null && selected.rulHighHours !== null
                          ? `CI [${selected.rulLowHours}h – ${selected.rulHighHours}h]`
                          : "Awaiting telemetry"}
                      </div>
                    </div>
                    <div className={styles.kpiCell}>
                      <div className={styles.kpiLabel}>Drift Score</div>
                      <div className={styles.kpiValue}>{selected.driftScore !== null ? selected.driftScore.toFixed(2) : "—"}</div>
                      <div className={styles.kpiSub}>EWMA / CUSUM index</div>
                    </div>
                    <div className={styles.kpiCell}>
                      <div className={styles.kpiLabel}>Downtime Cost</div>
                      <div className={styles.kpiValue}>{selected.downtimeCostPerHr > 0 ? formatInr(selected.downtimeCostPerHr) : "—"}</div>
                      <div className={styles.kpiSub}>per hour of stoppage</div>
                    </div>
                  </div>

                  {chartsToRender.length > 0 ? (
                    <div className={styles.grid2}>
                      {chartsToRender.map((sig) => (
                        <TelemetryChart key={sig.name} signal={sig} />
                      ))}
                    </div>
                  ) : (
                    <div className={styles.notice}>
                      <div>
                        <strong>Awaiting live telemetry.</strong> Connect a Modbus TCP, OPC UA, MQTT, or REST adapter in{" "}
                        <Link href="/integrations" style={{ textDecoration: "underline" }}>Integrations</Link>{" "}
                        to stream real sensor readings into this twin.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
            </InspectionRegion>
          </div>
        </>
      ) : null}

      <TwinSynthesizer
        open={synthOpen}
        onClose={() => setSynthOpen(false)}
        onMaterialized={handleMaterialized}
      />
    </div>
  );
}
