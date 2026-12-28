"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PackageCheck, Plus, RefreshCw, ShoppingCart } from "lucide-react";
import {
  checkSapStock,
  createSapNotification,
  createSparePart,
  fetchInventory,
  formatInr,
  subscribeOrgChanged,
  type DataSourceMode,
  type SparePartRecord,
} from "@/lib/twinApi";
import {TwinMark} from "@/components/twins/TwinMark";
import styles from "@/components/twins/twins.module.css";
import { WorkspaceSurfaceSlot } from "@/components/spatial/WorkspaceSurfaceSlot";
import { normalizeInventoryOverview } from "@/lib/spatial/workspaceSurfaces";

export default function InventoryPage() {
  const [parts, setParts] = useState<SparePartRecord[]>([]);
  const [source, setSource] = useState<DataSourceMode>("LIVE");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("mechanical");
  const [qty, setQty] = useState("0");
  const [minQty, setMinQty] = useState("2");
  const [cost, setCost] = useState("0");
  const [sapMat, setSapMat] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await fetchInventory();
    setParts(res.parts);
    setSource(res.source);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeOrgChanged(() => { void loadData(); });
  }, [loadData]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createSparePart({
      sku: sku.trim(),
      name: name.trim(),
      category,
      quantity_on_hand: Number(qty) || 0,
      reorder_point: Number(minQty) || 0,
      lead_time_days: 5,
      unit_cost_inr: Number(cost) || 0,
      sap_material_no: sapMat.trim() || undefined,
    });
    if (!res.ok) {
      setNotice(`Could not add spare part: ${res.error}`);
      return;
    }
    setSku("");
    setName("");
    setSapMat("");
    setShowAdd(false);
    setNotice("Spare part persisted to database.");
    void loadData();
  };

  const handleCheckSap = async (part: SparePartRecord) => {
    setBusyId(part.id);
    const out = await checkSapStock([part.sapMaterialId !== "—" ? part.sapMaterialId : part.sku]);
    setNotice(out.ok ? out.message : `SAP stock check failed: ${out.message}`);
    setBusyId(null);
  };

  const handleDraftPo = async (part: SparePartRecord) => {
    setBusyId(part.id);
    const out = await createSapNotification({
      asset_id: part.linkedAssetIds[0] ?? "inventory",
      title: `Procurement request: ${part.sku}`,
      description: `Draft reorder of ${part.reorderQty}x ${part.name}`,
      notification_type: "M2",
    });
    setNotice(out.ok ? `Draft SAP notification created (${out.id ?? "queued"}).` : `Draft failed: ${out.error}`);
    setBusyId(null);
  };

  const [search,setSearch]=useState("");
  const [status,setStatus]=useState("");
  const matches=parts.filter(p=>(!status||(status==="short"?(p.status==="low"||p.status==="critical"):p.status===status))&&
    [p.sku,p.name,p.category,p.sapMaterialId,...p.linkedAssetIds].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const lowCount = parts.filter((p) => p.status === "low" || p.status === "critical").length;
  const stockValue = parts.reduce((sum, p) => sum + p.inStock * p.unitCostInr, 0);

  const inventoryModel = normalizeInventoryOverview(
    parts.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      quantityOnHand: p.inStock,
      minQuantity: p.minStock,
      linkedAssetId: p.linkedAssetIds?.[0] ?? null,
      sapMaterialNo: p.sapMaterialId || null,
      updatedAt: p.lastChecked || null,
      isDraft: p.sapSyncStatus === "draft_po" || p.sapSyncStatus === "pending",
    })),
    source === "LIVE" ? "LIVE" : "OFFLINE",
  );

  return (
    <div className={styles.page} data-studio="inventory">
      <WorkspaceSurfaceSlot
        surface="inventory"
        title="Spare Parts Inventory & Procurement"
        subtitle="Part identity, availability, equipment linkage, source provenance, and explicit SAP stock guard."
        inventoryModel={inventoryModel}
      >
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>SPARES & SAP S/4HANA STOCK</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>{source}</span>
          </div>
          <h1 className={styles.title}>Spare parts</h1>
          <p className={styles.subtitle}>Check stock against minimums and find parts linked to equipment.</p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setShowAdd((v) => !v)}>
            <Plus size={13} /> Add Spare Part
          </button>
        </div>
        <TwinMark surface="inventory"/>
      </header>

      {notice && (
        <div className={styles.notice} style={{ marginBottom: 14 }}>
          <PackageCheck size={14} color="var(--t-accent)" />
          <span>{notice}</span>
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAdd} className={`${styles.panel} ${styles.mbMd}`}>
          <div className={styles.panelHead}><h3 className={styles.panelTitle}>Add Spare Part</h3></div>
          <div className={styles.panelBody}>
            <div className={styles.grid3}>
              <div><label className={styles.label}>SKU</label><input className={styles.input} value={sku} onChange={(e) => setSku(e.target.value)} placeholder="e.g. BRG-6208" required /></div>
              <div><label className={styles.label}>Part Name</label><input className={styles.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Part description" required /></div>
              <div><label className={styles.label}>Category</label><input className={styles.input} value={category} onChange={(e) => setCategory(e.target.value)} /></div>
              <div><label className={styles.label}>On-Hand Qty</label><input type="number" className={styles.input} value={qty} onChange={(e) => setQty(e.target.value)} /></div>
              <div><label className={styles.label}>Reorder Point</label><input type="number" className={styles.input} value={minQty} onChange={(e) => setMinQty(e.target.value)} /></div>
              <div><label className={styles.label}>Unit Cost (INR)</label><input type="number" className={styles.input} value={cost} onChange={(e) => setCost(e.target.value)} /></div>
              <div><label className={styles.label}>SAP Material No (opt.)</label><input className={styles.input} value={sapMat} onChange={(e) => setSapMat(e.target.value)} placeholder="MAT-..." /></div>
            </div>
            <div className={`${styles.row} ${styles.mtSm}`}>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`}>Save Part</button>
              <button type="button" className={styles.btn} onClick={() => setShowAdd(false)}>Discard Part</button>
            </div>
          </div>
        </form>
      )}

      <div className={styles.kpiRow}>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Tracked SKUs</div><div className={styles.kpiValue}>{parts.length}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Low / Critical</div><div className={`${styles.kpiValue} ${lowCount > 0 ? styles.accentValue : ""}`}>{lowCount}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>On-Hand Value</div><div className={styles.kpiValue}>{stockValue > 0 ? formatInr(stockValue) : "—"}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>SAP Linked</div><div className={styles.kpiValue}>{parts.filter((p) => p.sapSyncStatus === "synced").length}</div></div>
      </div>

      <div className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>Spare Parts Matrix</h2>
          <span className={styles.badge}>SAP S/4HANA</span>
        </div>
        <div className={styles.reviewBar}>
          <input type="search" className={styles.input} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find part, SKU or machine" aria-label="Find part, SKU or machine"/>
          <select className={styles.select} value={status} onChange={e=>setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option><option value="short">Low or critical</option><option value="critical">Critical</option><option value="low">Low</option>
          </select>
          <small role="status">{matches.length} of {parts.length}</small>
          {(status||search)&&<button className={styles.btn} onClick={()=>{setSearch("");setStatus("")}}>Reset filters</button>}
        </div>
        {!loading && parts.length === 0 ? (
          <div className={styles.panelBody} style={{ padding: "36px 18px", textAlign: "center" }}>
            <div className={styles.muted}>No spare parts registered yet. Click <strong>Add Spare Part</strong> to track warehouse inventory.</div>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>SKU / Material</th><th>Category</th><th>Stock / Min</th><th>Linked Assets</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {!matches.length&&!loading&&<tr><td colSpan={6}>No matching parts.</td></tr>}
                {matches.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.name}</div>
                      <div className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 11 }}>{p.sku} · {p.sapMaterialId}</div>
                    </td>
                    <td>{p.category}</td>
                    <td><strong className={styles.num} style={{ color: p.inStock < p.minStock ? "var(--t-accent)" : undefined }}>{p.inStock}</strong> <span className={styles.muted}>/ {p.minStock} min</span></td>
                    <td><div className={styles.row} style={{ gap: 4 }}>{p.linkedAssetIds.map((aid) => <span key={aid} className={styles.badge}>{aid}</span>)}</div></td>
                    <td><span className={`${styles.badge} ${p.status === "critical" ? styles.badgeCritical : p.status === "low" ? styles.badgeAccent : styles.badgeLive}`}>{p.status}</span></td>
                    <td>
                      <div className={styles.row} style={{ gap: 5 }}>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={busyId === p.id} onClick={() => handleCheckSap(p)}><RefreshCw size={10} /> Check SAP</button>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={busyId === p.id} onClick={() => handleDraftPo(p)}><ShoppingCart size={10} /> Draft PR</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </WorkspaceSurfaceSlot>
    </div>
  );
}
