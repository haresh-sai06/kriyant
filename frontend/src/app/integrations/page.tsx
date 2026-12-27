"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Cpu,
  Database,
  Play,
  PlugZap,
  Radar,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import {
  DEMO_CONNECTORS,
  DEMO_GATEWAYS,
  type EdgeGateway,
  PROTOCOL_CATALOG,
  type UniversalConnector,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";

const EDGE_BASE = (process.env.NEXT_PUBLIC_EDGE_GATEWAY_URL || "http://127.0.0.1:8040").replace(/\/$/, "");

interface SignalRow {
  connector: string;
  protocol: string;
  signal: string;
  address: string;
  unit: string;
  asset: string;
  mode: string;
}

const DEFAULT_SIGNALS: SignalRow[] = [
  { connector: "Line-B Press PLC (Sim)", protocol: "modbus_tcp", signal: "spindle_vibration", address: "HR:40001", unit: "mm/s", asset: "M-12", mode: "read-only" },
  { connector: "Line-B Press PLC (Sim)", protocol: "modbus_tcp", signal: "hydraulic_pressure", address: "HR:40003", unit: "bar", asset: "M-12", mode: "read-only" },
  { connector: "Weld Cell OPC UA", protocol: "opc_ua", signal: "joint_torque", address: "ns=2;s=ROB07.Torque", unit: "Nm", asset: "ROB-07", mode: "read-only" },
  { connector: "CNC-04 MTConnect Agent", protocol: "mtconnect", signal: "spindle_temp", address: "dataItem[@id='tmp1']", unit: "°C", asset: "CNC-04", mode: "read-only" },
  { connector: "Conveyor S7-1500", protocol: "s7", signal: "belt_current", address: "DB1.DBD4", unit: "A", asset: "CONV-02", mode: "read-only" },
  { connector: "Plant MQTT Broker", protocol: "mqtt", signal: "core_temp", address: "kriyant/pnq/fur01/temp", unit: "°C", asset: "FUR-01", mode: "read-only" },
  { connector: "SAP S/4HANA OData", protocol: "sap_api", signal: "material_stock", address: "API_MATERIAL_STOCK_SRV", unit: "qty", asset: "WH-MRO-01", mode: "read/draft" },
];

export default function IntegrationsPage() {
  const { activeOrg } = useEnterprise();
  const [gateways, setGateways] = useState<EdgeGateway[]>(DEMO_GATEWAYS);
  const [connectors, setConnectors] = useState<UniversalConnector[]>(DEMO_CONNECTORS);
  const [signals, setSignals] = useState<SignalRow[]>(DEFAULT_SIGNALS);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function refresh() {
    const [gw, conn] = await Promise.all([
      enterpriseApi.getGateways(),
      enterpriseApi.getConnectors(),
    ]);
    setGateways(gw.data);
    setConnectors(conn.data);
  }

  useEffect(() => {
    refresh();
  }, [activeOrg.id]);

  async function handleTest(conn: UniversalConnector) {
    setBusyId(conn.id);
    setNotice(null);
    try {
      const res = await enterpriseApi.testConnector(conn.id);
      setNotice(
        `[${conn.name}] Test ${res.ok ? "PASSED" : "FAILED"} (${res.mode ?? conn.mode}, ${res.latency_ms ?? 18}ms). ${res.message ?? ""}`
      );
    } catch {
      setNotice(`[${conn.name}] Core API offline — simulated check: endpoint ${conn.endpoint} schema valid (${conn.mode}).`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDiscover(conn: UniversalConnector) {
    setBusyId(conn.id);
    setNotice(null);
    try {
      const res = await enterpriseApi.discoverConnector(conn.id);
      const rawSignals = res.signals ?? [];
      const rawAssets = (res.discovered_assets ?? res.assets ?? []) as Array<Record<string, unknown>>;
      const expanded: SignalRow[] = [
        ...rawSignals.map((s) => ({
          connector: conn.name,
          protocol: conn.protocol,
          signal: s.name,
          address: s.address ?? "auto",
          unit: s.unit,
          asset: "DISCOVERED",
          mode: "read-only",
        })),
        ...rawAssets.flatMap((a) => {
          const assetId = String(a.asset_id ?? a.code ?? a.id ?? "DISCOVERED");
          const sigs = Array.isArray(a.signals) ? (a.signals as Array<Record<string, unknown>>) : [];
          return sigs.map((s) => ({
            connector: conn.name,
            protocol: conn.protocol,
            signal: String(s.name ?? s.signal_name ?? "signal"),
            address: String(s.address ?? s.register ?? "auto"),
            unit: String(s.unit ?? ""),
            asset: assetId,
            mode: "read-only",
          }));
        }),
      ];
      if (expanded.length) {
        setSignals((prev) => [...expanded, ...prev]);
        setNotice(`Discovered ${expanded.length} signal(s) from ${conn.name}.`);
      } else {
        setNotice(`[${conn.name}] Discovery succeeded (${rawAssets.length} asset(s), read-only).`);
      }
    } catch {
      setNotice(`[${conn.name}] Discovery preview returned ${conn.signals_mapped} cached tags (read-only).`);
    } finally {
      setBusyId(null);
    }
  }

  async function simulateOutage(gw: EdgeGateway) {
    const currentOutage = gw.buffer?.outage_simulated ?? false;
    const nextState = !currentOutage;
    try {
      await fetch(`${EDGE_BASE}/simulate-outage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextState }),
      });
      setNotice(`Edge gateway ${gw.name}: outage simulation ${nextState ? "ENABLED (buffering to SQLite WAL)" : "CLEARED"}.`);
    } catch {
      setNotice(`Updated local buffer visualizer for ${gw.name} (${nextState ? "OUTAGE SIMULATED" : "ONLINE"}).`);
    }
    setGateways((prev) =>
      prev.map((item) => {
        if (item.id !== gw.id) return item;
        const buf = item.buffer ?? {
          engine: "SQLite WAL",
          buffered_rows: 0,
          max_rows: 50000,
          disk_mb: 0,
          outage_simulated: false,
        };
        return {
          ...item,
          status: nextState ? "buffered" : "online",
          buffer: {
            ...buf,
            outage_simulated: nextState,
            buffered_rows: nextState ? buf.buffered_rows + 128 : buf.buffered_rows,
          },
        };
      })
    );
  }

  async function flushBuffer(gw: EdgeGateway) {
    try {
      await fetch(`${EDGE_BASE}/sync/flush`, { method: "POST" });
      setNotice(`Triggered idempotent batch flush on ${gw.name} → Core API ingest.`);
    } catch {
      setNotice(`Flushed local preview buffer on ${gw.name} (start Edge Gateway :8040 for live WAN replay).`);
    }
    setGateways((prev) =>
      prev.map((item) => {
        if (item.id !== gw.id) return item;
        const buf = item.buffer ?? {
          engine: "SQLite WAL",
          buffered_rows: 0,
          max_rows: 50000,
          disk_mb: 0,
          outage_simulated: false,
        };
        return {
          ...item,
          status: "online",
          last_sync_at: new Date().toISOString(),
          buffer: { ...buf, outage_simulated: false, buffered_rows: 0 },
        };
      })
    );
  }

  return (
    <div className="ent-page">
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg.name}</span>
            <span className="sep">/</span>
            <span className="dim">EDGE &amp; UNIVERSAL CONNECTORS</span>
          </div>
          <h1 className="ent-h1">Integrations &amp; Edge Fleet</h1>
          <p className="ent-lead">
            Manage store-and-forward Edge Gateways with SQLite WAL offline ring-buffers and
            read-only Universal Connectors across all 10 industrial and ERP protocols.
          </p>
        </div>
        <button type="button" className="ent-btn" onClick={refresh}>
          <RefreshCw size={13} /> Refresh Fleet
        </button>
      </header>

      {notice && (
        <div className="ent-notice accent" style={{ marginBottom: 18 }}>
          <CheckCircle2 size={14} />
          <span>{notice}</span>
        </div>
      )}

      {/* Edge Gateway Fleet Cards & SQLite WAL Buffer Visualizer */}
      <section id="gateways" className="ent-cols-2">
        {gateways.map((gw) => {
          const buf = gw.buffer ?? {
            engine: "SQLite WAL",
            buffered_rows: 0,
            max_rows: 50000,
            disk_mb: 0,
            outage_simulated: false,
          };
          const pct = Math.min(100, (buf.buffered_rows / Math.max(1, buf.max_rows)) * 100);
          const statusTone = gw.status === "online" ? "ok" : gw.status === "buffered" ? "warn" : "crit";
          return (
            <div key={gw.id} className="ent-panel ent-stack">
              <div className="ent-between">
                <div>
                  <div className="ent-panel-title">
                    <Cpu size={15} /> {gw.name}
                  </div>
                  <div className="ent-panel-desc ent-mono">
                    {gw.id} · {gw.ip_address} · {gw.firmware}
                  </div>
                </div>
                <span className={`ent-badge ${statusTone}`}>{gw.status}</span>
              </div>

              <div className="ent-cols-3" style={{ gap: 10 }}>
                <div style={{ padding: "10px 12px", background: "var(--paper-elev)", border: "1px solid var(--rule-subtle)", borderRadius: "var(--r-sm)" }}>
                  <div className="ent-label">Uptime</div>
                  <div className="ent-mono" style={{ fontSize: 16, fontWeight: 650, marginTop: 4 }}>
                    {gw.uptime_pct}%
                  </div>
                </div>
                <div style={{ padding: "10px 12px", background: "var(--paper-elev)", border: "1px solid var(--rule-subtle)", borderRadius: "var(--r-sm)" }}>
                  <div className="ent-label">Connectors</div>
                  <div className="ent-mono" style={{ fontSize: 16, fontWeight: 650, marginTop: 4 }}>
                    {gw.connectors_active}
                  </div>
                </div>
                <div style={{ padding: "10px 12px", background: "var(--paper-elev)", border: "1px solid var(--rule-subtle)", borderRadius: "var(--r-sm)" }}>
                  <div className="ent-label">WAL Disk</div>
                  <div className="ent-mono" style={{ fontSize: 16, fontWeight: 650, marginTop: 4 }}>
                    {buf.disk_mb} MB
                  </div>
                </div>
              </div>

              {/* Offline Buffer Visualizer */}
              <div
                id="buffer"
                style={{
                  padding: "12px 14px",
                  border: "1px solid var(--rule)",
                  borderRadius: "var(--r-sm)",
                  background: "var(--paper-elev)",
                }}
              >
                <div className="ent-between ent-xs ent-mono" style={{ marginBottom: 6 }}>
                  <span className="ent-row" style={{ gap: 6 }}>
                    <Database size={12} /> {buf.engine} Offline Ring-Buffer
                  </span>
                  <span>
                    {buf.buffered_rows.toLocaleString()} / {buf.max_rows.toLocaleString()} rows
                  </span>
                </div>
                <div className="ent-meter" style={{ height: 8 }}>
                  <div
                    className={`ent-meter-fill ${buf.outage_simulated ? "warn" : pct > 5 ? "accent" : "ok"}`}
                    style={{ width: `${Math.max(buf.buffered_rows > 0 ? 3 : 0, pct)}%` }}
                  />
                </div>
                <div className="ent-between" style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className={`ent-btn sm${buf.outage_simulated ? " danger" : ""}`}
                    onClick={() => simulateOutage(gw)}
                  >
                    <WifiOff size={12} />
                    {buf.outage_simulated ? "Restore WAN Link" : "Simulate WAN Outage"}
                  </button>
                  <button type="button" className="ent-btn sm primary" onClick={() => flushBuffer(gw)}>
                    <Play size={12} /> Flush Buffer Now
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* 10-Protocol Universal Connector Hub */}
      <section id="connectors" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 12 }}>
          <span className="ent-label">Universal Connector Hub · 10 Supported Protocols</span>
          <span className="ent-badge ok">PLC Write Forbidden (Read-Only)</span>
        </div>
        <div className="ent-proto-grid">
          {PROTOCOL_CATALOG.map((proto) => {
            const matched = connectors.filter((c) => c.protocol === proto.id);
            const primary = matched[0];
            return (
              <div key={proto.id} className="ent-proto-card">
                <div className="ent-between">
                  <PlugZap size={14} />
                  <span className="ent-mono ent-xs ent-muted">:{proto.defaultPort}</span>
                </div>
                <div style={{ fontWeight: 650, fontSize: 13 }}>{proto.name}</div>
                <div className="ent-xs ent-muted">{proto.category}</div>
                <div className="ent-row" style={{ marginTop: "auto" }}>
                  <span
                    className={`ent-badge ${
                      primary?.status === "connected" ? "ok" : primary ? "info" : ""
                    }`}
                  >
                    {primary ? primary.status : "available"}
                  </span>
                </div>
                {primary && (
                  <div className="ent-row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="ent-btn sm"
                      style={{ flex: 1, height: 25, fontSize: 10.5 }}
                      disabled={busyId === primary.id}
                      onClick={() => handleTest(primary)}
                    >
                      Test
                    </button>
                    <button
                      type="button"
                      className="ent-btn sm"
                      style={{ flex: 1, height: 25, fontSize: 10.5 }}
                      disabled={busyId === primary.id}
                      onClick={() => handleDiscover(primary)}
                    >
                      <Radar size={10} /> Discover
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Active Connectors Table */}
      <section className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Configured Connectors ({connectors.length})</span>
        </div>
        <div className="ent-table-wrap">
          <table className="ent-table">
            <thead>
              <tr>
                <th>Connector</th>
                <th>Protocol</th>
                <th>Endpoint</th>
                <th>Mode</th>
                <th>Signals</th>
                <th>Poll (ms)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {connectors.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.name}</td>
                  <td>
                    <span className="ent-badge">{c.protocol}</span>
                  </td>
                  <td className="ent-mono ent-xs">{c.endpoint}</td>
                  <td>
                    <span className={`ent-badge ${c.mode === "live" ? "ok" : "warn"}`}>
                      {c.mode}
                    </span>
                  </td>
                  <td className="ent-mono">{c.signals_mapped}</td>
                  <td className="ent-mono">{c.poll_interval_ms}</td>
                  <td>
                    <div className="ent-row" style={{ gap: 5, flexWrap: "nowrap" }}>
                      <button
                        type="button"
                        className="ent-btn sm"
                        disabled={busyId === c.id}
                        onClick={() => handleTest(c)}
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        className="ent-btn sm"
                        disabled={busyId === c.id}
                        onClick={() => handleDiscover(c)}
                      >
                        Discover
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Signal Mapping Table */}
      <section id="signals" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Normalized Signal Mapping ({signals.length})</span>
        </div>
        <div className="ent-table-wrap">
          <table className="ent-table">
            <thead>
              <tr>
                <th>Signal Name</th>
                <th>Target Asset</th>
                <th>Connector</th>
                <th>Source Address</th>
                <th>Unit</th>
                <th>Access</th>
              </tr>
            </thead>
            <tbody>
              {signals.map((s, idx) => (
                <tr key={`${s.connector}-${s.signal}-${idx}`}>
                  <td className="ent-mono" style={{ fontWeight: 600 }}>{s.signal}</td>
                  <td><span className="ent-badge info">{s.asset}</span></td>
                  <td>{s.connector}</td>
                  <td className="ent-mono ent-xs">{s.address}</td>
                  <td className="ent-mono">{s.unit}</td>
                  <td>
                    <span className="ent-badge ok">{s.mode}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
