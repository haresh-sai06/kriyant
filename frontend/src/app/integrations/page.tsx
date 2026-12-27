"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Cpu,
  Database,
  Play,
  PlugZap,
  Plus,
  Radar,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import {
  type EdgeGateway,
  ORG_CHANGED_EVENT,
  PROTOCOL_CATALOG,
  type UniversalConnector,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { SpatialSurfaceGate } from "@/components/spatial/SpatialSurfaceGate";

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

export default function IntegrationsPage() {
  const { activeOrg, orgId, onboardingRequired, apiOffline } = useEnterprise();
  const [gateways, setGateways] = useState<EdgeGateway[]>([]);
  const [connectors, setConnectors] = useState<UniversalConnector[]>([]);
  const [signals, setSignals] = useState<SignalRow[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Real Register Gateway form
  const [gwName, setGwName] = useState("");
  const [gwEndpoint, setGwEndpoint] = useState("http://127.0.0.1:8040");
  const [gwCapacity, setGwCapacity] = useState(50000);
  const [showGwForm, setShowGwForm] = useState(false);

  // Real Add Connector form
  const [connName, setConnName] = useState("");
  const [connProto, setConnProto] = useState("modbus_tcp");
  const [connEndpoint, setConnEndpoint] = useState("");
  const [connGatewayId, setConnGatewayId] = useState("");
  const [showConnForm, setShowConnForm] = useState(false);

  const refresh = useCallback(async () => {
    if (!orgId || onboardingRequired || apiOffline) {
      setGateways([]);
      setConnectors([]);
      return;
    }
    const [gw, conn] = await Promise.all([
      enterpriseApi.getGateways(),
      enterpriseApi.getConnectors(),
    ]);
    setGateways(gw.data);
    setConnectors(conn.data);
    if (!connGatewayId && gw.data[0]?.id) {
      setConnGatewayId(gw.data[0].id);
    }
  }, [orgId, onboardingRequired, apiOffline, connGatewayId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onChanged = () => refresh();
    window.addEventListener(ORG_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(ORG_CHANGED_EVENT, onChanged);
  }, [refresh]);

  async function handleCreateGateway(e: React.FormEvent) {
    e.preventDefault();
    if (!gwName.trim()) return;
    setErrorMsg(null);
    setNotice(null);
    try {
      await enterpriseApi.createGateway({
        name: gwName.trim(),
        endpoint_url: gwEndpoint.trim() || "http://127.0.0.1:8040",
        buffer_capacity: Number(gwCapacity) || 50000,
      });
      setNotice(`Registered Edge Gateway '${gwName.trim()}'.`);
      setGwName("");
      setShowGwForm(false);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to register gateway.");
    }
  }

  async function handleCreateConnector(e: React.FormEvent) {
    e.preventDefault();
    if (!connName.trim() || !connEndpoint.trim()) return;
    setErrorMsg(null);
    setNotice(null);
    try {
      await enterpriseApi.createConnector({
        name: connName.trim(),
        gateway_id: connGatewayId || gateways[0]?.id,
        protocol: connProto,
        endpoint: connEndpoint.trim(),
        mode: "live",
      });
      setNotice(`Registered connector '${connName.trim()}' (${connProto}).`);
      setConnName("");
      setConnEndpoint("");
      setShowConnForm(false);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create connector.");
    }
  }

  async function handleTest(conn: UniversalConnector) {
    setBusyId(conn.id);
    setNotice(null);
    setErrorMsg(null);
    try {
      const res = await enterpriseApi.testConnector(conn.id);
      setNotice(
        `[${conn.name}] Test ${res.ok ? "PASSED" : "FAILED"} (${res.mode ?? conn.mode}, ${res.latency_ms ?? 0}ms). ${res.message ?? ""}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Test failed for ${conn.name}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDiscover(conn: UniversalConnector) {
    setBusyId(conn.id);
    setNotice(null);
    setErrorMsg(null);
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
        setNotice(`[${conn.name}] Discovery returned ${rawAssets.length} asset(s).`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Discovery failed for ${conn.name}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function simulateOutage(gw: EdgeGateway) {
    const nextState = !(gw.buffer?.outage_simulated ?? false);
    setErrorMsg(null);
    try {
      const res = await fetch(`${EDGE_BASE}/simulate-outage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextState }),
      });
      if (!res.ok) throw new Error(`Edge Gateway HTTP ${res.status}`);
      setNotice(`Edge gateway ${gw.name}: outage simulation ${nextState ? "ENABLED" : "CLEARED"}.`);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Edge Gateway (:8040) unreachable.");
    }
  }

  async function flushBuffer(gw: EdgeGateway) {
    setErrorMsg(null);
    try {
      const res = await fetch(`${EDGE_BASE}/sync/flush`, { method: "POST" });
      if (!res.ok) throw new Error(`Edge Gateway HTTP ${res.status}`);
      setNotice(`Flushed SQLite WAL buffer on ${gw.name} → Core API ingest.`);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Edge Gateway (:8040) unreachable.");
    }
  }

  return (
    <SpatialSurfaceGate surface="integrations">
    <div className="ent-page">
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg?.name ?? "NO ORGANISATION"}</span>
            <span className="sep">/</span>
            <span className="dim">EDGE &amp; UNIVERSAL CONNECTORS</span>
          </div>
          <h1 className="ent-h1">Integrations &amp; Edge Fleet</h1>
          <p className="ent-lead">
            Register real store-and-forward Edge Gateways and read-only Universal Connectors across
            all 10 industrial and ERP protocols.
          </p>
        </div>
        <div className="ent-header-actions">
          <button type="button" className="ent-btn" onClick={() => setShowGwForm((v) => !v)} disabled={!orgId}>
            <Plus size={13} /> Register Gateway
          </button>
          <button type="button" className="ent-btn primary" onClick={() => setShowConnForm((v) => !v)} disabled={!orgId}>
            <Plus size={13} /> Add Connector
          </button>
          <button type="button" className="ent-btn" onClick={refresh}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </header>

      {notice && (
        <div className="ent-notice ok" style={{ marginBottom: 14 }}>
          <CheckCircle2 size={14} /> <span>{notice}</span>
        </div>
      )}
      {errorMsg && (
        <div className="ent-notice crit" style={{ marginBottom: 14 }}>
          <span>{errorMsg}</span>
        </div>
      )}

      {onboardingRequired && (
        <div className="ent-panel" style={{ padding: "28px 24px", textAlign: "center", marginBottom: 18 }}>
          <PlugZap size={24} style={{ color: "var(--muted)" }} />
          <h2 style={{ marginTop: 10 }}>Complete Onboarding First</h2>
          <p className="ent-sm ent-muted" style={{ marginTop: 6 }}>
            Create your organisation before registering Edge Gateways and industrial connectors.
          </p>
          <Link href="/organisation?mode=onboarding" className="ent-btn accent" style={{ marginTop: 14 }}>
            Launch Onboarding Wizard
          </Link>
        </div>
      )}

      {showGwForm && (
        <form onSubmit={handleCreateGateway} className="ent-panel ent-stack" style={{ marginBottom: 18 }}>
          <div className="ent-panel-title">Register Edge Gateway</div>
          <div className="ent-cols-4" style={{ gap: 10, alignItems: "end" }}>
            <label className="ent-field">
              <span className="ent-label">Gateway Name</span>
              <input className="ent-input" value={gwName} onChange={(e) => setGwName(e.target.value)} placeholder="e.g., Shop Floor Edge 01" required />
            </label>
            <label className="ent-field">
              <span className="ent-label">Control Plane URL</span>
              <input className="ent-input" value={gwEndpoint} onChange={(e) => setGwEndpoint(e.target.value)} />
            </label>
            <label className="ent-field">
              <span className="ent-label">WAL Capacity</span>
              <input className="ent-input" type="number" min={1000} value={gwCapacity} onChange={(e) => setGwCapacity(Number(e.target.value))} />
            </label>
            <button type="submit" className="ent-btn primary">Persist Gateway</button>
          </div>
        </form>
      )}

      {showConnForm && (
        <form onSubmit={handleCreateConnector} className="ent-panel ent-stack" style={{ marginBottom: 18 }}>
          <div className="ent-panel-title">Add Read-Only Connector</div>
          <div className="ent-cols-4" style={{ gap: 10, alignItems: "end" }}>
            <label className="ent-field">
              <span className="ent-label">Connector Name</span>
              <input className="ent-input" value={connName} onChange={(e) => setConnName(e.target.value)} placeholder="e.g., Press PLC Modbus" required />
            </label>
            <label className="ent-field">
              <span className="ent-label">Protocol</span>
              <select className="ent-select" value={connProto} onChange={(e) => setConnProto(e.target.value)}>
                {PROTOCOL_CATALOG.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} (:{p.defaultPort})</option>
                ))}
              </select>
            </label>
            <label className="ent-field">
              <span className="ent-label">Endpoint</span>
              <input className="ent-input" value={connEndpoint} onChange={(e) => setConnEndpoint(e.target.value)} placeholder="tcp://127.0.0.1:5020" required />
            </label>
            <button type="submit" className="ent-btn primary">Persist Connector</button>
          </div>
        </form>
      )}

      {/* Edge Gateway Fleet */}
      <section id="gateways">
        {gateways.length === 0 ? (
          <div className="ent-panel" style={{ padding: "24px 20px", textAlign: "center" }}>
            <p className="ent-sm ent-muted">No Edge Gateways registered yet for this organisation.</p>
          </div>
        ) : (
          <div className="ent-cols-2">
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
                        {buf.buffered_rows} / {buf.max_rows} rows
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
          </div>
        )}
      </section>

      {/* 10-Protocol Catalog */}
      <section id="connectors" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 12 }}>
          <span className="ent-label">Supported Protocol Adapters · 10 Protocols</span>
          <span className="ent-badge ok">PLC Write Forbidden (Read-Only)</span>
        </div>
        <div className="ent-proto-grid">
          {PROTOCOL_CATALOG.map((proto) => {
            const count = connectors.filter((c) => c.protocol === proto.id).length;
            return (
              <div key={proto.id} className="ent-proto-card">
                <div className="ent-between">
                  <PlugZap size={14} />
                  <span className="ent-mono ent-xs ent-muted">:{proto.defaultPort}</span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{proto.name}</div>
                <div className="ent-xs ent-muted">{proto.category}</div>
                <div className="ent-row" style={{ marginTop: "auto" }}>
                  <span className={`ent-badge ${count > 0 ? "ok" : ""}`}>
                    {count > 0 ? `${count} active` : "available"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Configured Connectors Table */}
      <section className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Configured Connectors ({connectors.length})</span>
        </div>
        {connectors.length === 0 ? (
          <div className="ent-panel" style={{ padding: "24px 20px", textAlign: "center" }}>
            <p className="ent-sm ent-muted">No connectors configured yet. Click &ldquo;Add Connector&rdquo; to bind a PLC, broker, or ERP endpoint.</p>
          </div>
        ) : (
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
                    <td><span className="ent-badge">{c.protocol}</span></td>
                    <td className="ent-mono ent-xs">{c.endpoint}</td>
                    <td><span className={`ent-badge ${c.mode === "live" ? "ok" : "warn"}`}>{c.mode}</span></td>
                    <td className="ent-mono">{c.signals_mapped}</td>
                    <td className="ent-mono">{c.poll_interval_ms}</td>
                    <td>
                      <div className="ent-row" style={{ gap: 5, flexWrap: "nowrap" }}>
                        <button type="button" className="ent-btn sm" disabled={busyId === c.id} onClick={() => handleTest(c)}>
                          Test
                        </button>
                        <button type="button" className="ent-btn sm" disabled={busyId === c.id} onClick={() => handleDiscover(c)}>
                          <Radar size={11} /> Discover
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Discovered Signal Mapping Table */}
      <section id="signals" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Discovered Signals ({signals.length})</span>
        </div>
        {signals.length === 0 ? (
          <div className="ent-panel" style={{ padding: "18px 20px" }}>
            <p className="ent-xs ent-muted">Click &ldquo;Discover&rdquo; on any connector above to inspect live signal tags.</p>
          </div>
        ) : (
          <div className="ent-table-wrap">
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Signal Name</th>
                  <th>Target Asset</th>
                  <th>Connector</th>
                  <th>Address</th>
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
                    <td><span className="ent-badge ok">{s.mode}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
    </SpatialSurfaceGate>
  );
}
