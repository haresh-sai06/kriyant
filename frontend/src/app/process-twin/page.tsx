"use client";

import {TwinVoice} from "@/components/chrome/TwinVoice";
import { TwinMark } from "@/components/twins/TwinMark";
import { DemoScenario } from "@/components/twins/DemoScenario";

import React, { useCallback, useEffect, useState } from "react";
import { ClipboardList, Clock, Plus, Workflow } from "lucide-react";
import {
  SUPPORTED_LANGUAGES,
  createProcessOrder,
  createProcessShift,
  fetchProcessTwin,
  formatInr,
  subscribeOrgChanged,
  type ProcessTwinData,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";
import { WorkspaceSurfaceSlot } from "@/components/spatial/WorkspaceSurfaceSlot";

export default function ProcessTwinPage() {
  const [data, setData] = useState<ProcessTwinData>({
    shifts: [],
    orders: [],
    calendarNotes: [],
    responsibilities: [],
    source: "LIVE",
  });
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [showShiftForm, setShowShiftForm] = useState(false);
  const [showOrderForm, setShowOrderForm] = useState(false);

  const [shiftName, setShiftName] = useState("");
  const [shiftStart, setShiftStart] = useState("06:00");
  const [shiftEnd, setShiftEnd] = useState("14:00");
  const [shiftLead, setShiftLead] = useState("");
  const [shiftLang, setShiftLang] = useState("en-IN");

  const [orderNo, setOrderNo] = useState("");
  const [orderProduct, setOrderProduct] = useState("");
  const [orderSku, setOrderSku] = useState("");
  const [orderLine, setOrderLine] = useState("");
  const [orderQty, setOrderQty] = useState("100");
  const [orderDue, setOrderDue] = useState("");
  const [orderValue, setOrderValue] = useState("0");

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await fetchProcessTwin();
    setData(res);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeOrgChanged(() => { void loadData(); });
  }, [loadData]);

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createProcessShift({
      name: shiftName.trim(),
      start_time: shiftStart,
      end_time: shiftEnd,
      lead: shiftLead.trim() || "Unassigned",
      language_code: shiftLang,
    });
    if (!res.ok) {
      setNotice(`Failed to add shift: ${res.error}`);
      return;
    }
    setShiftName("");
    setShiftLead("");
    setShowShiftForm(false);
    setNotice("Shift schedule persisted.");
    void loadData();
  };

  const handleAddOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createProcessOrder({
      order_no: orderNo.trim(),
      sku: orderSku.trim() || orderNo.trim(),
      product: orderProduct.trim(),
      line_id: orderLine.trim() || "main-line",
      quantity: Number(orderQty) || 1,
      due_date: orderDue.trim(),
      priority: "standard",
      value_inr: Number(orderValue) || 0,
    });
    if (!res.ok) {
      setNotice(`Failed to create order: ${res.error}`);
      return;
    }
    setOrderNo("");
    setOrderProduct("");
    setOrderSku("");
    setShowOrderForm(false);
    setNotice("Production order persisted.");
    void loadData();
  };

  const atRiskOrders = data.orders.filter((o) => o.status === "at_risk");
  const totalValue = data.orders.reduce((acc, o) => acc + o.valueInr, 0);

  return (
    <div className={styles.page} data-studio="process">
      <WorkspaceSurfaceSlot
        surface="process-twin"
        title="Enterprise Process Twin"
        subtitle="Shift schedules and production orders scoped to the active Enterprise organisation (distinct from Studio /process)."
      >
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>OPERATIONAL CONTEXT</span>
            <span className={`${styles.badge} ${data.source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>{data.source}</span>
          </div>
          <h1 className={styles.title}>Shifts & production</h1>
          <p className={styles.subtitle}>Plan coverage and track orders across production lines.</p>
        </div>
        <TwinMark surface="process"/>
        <div className={styles.headerActions}>
          <TwinVoice className={styles.btn} snapshot={{view:"Process Twin",shiftCount:data.shifts.length,orderCount:data.orders.length,shifts:data.shifts.slice(0,6).map(s=>[s.name,s.window]),orders:data.orders.slice(0,8).map(o=>({id:o.id,product:o.product,line:o.line,completed:o.completed,quantity:o.quantity,status:o.status}))}}/>
          <button type="button" className={styles.btn} onClick={() => setShowShiftForm((v) => !v)}>
            <Plus size={13} /> Add Shift
          </button>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setShowOrderForm((v) => !v)}>
            <Plus size={13} /> Add Production Order
          </button>
        </div>
      </header>
      <DemoScenario onLoad={() => void loadData()} />

      {notice && <div className={`${styles.notice} ${styles.mbMd}`}><span>{notice}</span></div>}
      {data.error && <div className={`${styles.notice} ${styles.mbMd}`}><span>Backend error: {data.error}</span></div>}

      {showShiftForm && (
        <form onSubmit={handleAddShift} className={`${styles.panel} ${styles.mbMd}`}>
          <div className={styles.panelHead}><h3 className={styles.panelTitle}>New Shift Schedule</h3></div>
          <div className={styles.panelBody}>
            <div className={styles.grid3}>
              <div><label className={styles.label}>Shift Name</label><input className={styles.input} value={shiftName} onChange={(e) => setShiftName(e.target.value)} placeholder="e.g. Shift A" required /></div>
              <div className={styles.grid2}>
                <div><label className={styles.label}>Start</label><input type="time" className={styles.input} value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} /></div>
                <div><label className={styles.label}>End</label><input type="time" className={styles.input} value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} /></div>
              </div>
              <div className={styles.grid2}>
                <div><label className={styles.label}>Supervisor</label><input className={styles.input} value={shiftLead} onChange={(e) => setShiftLead(e.target.value)} placeholder="Lead name" /></div>
                <div><label className={styles.label}>Language</label><select className={styles.select} value={shiftLang} onChange={(e) => setShiftLang(e.target.value)}>{SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></div>
              </div>
            </div>
            <div className={`${styles.row} ${styles.mtSm}`}>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`}>Save Shift</button>
              <button type="button" className={styles.btn} onClick={() => setShowShiftForm(false)}>Discard Shift</button>
            </div>
          </div>
        </form>
      )}

      {showOrderForm && (
        <form onSubmit={handleAddOrder} className={`${styles.panel} ${styles.mbMd}`}>
          <div className={styles.panelHead}><h3 className={styles.panelTitle}>New Production Order</h3></div>
          <div className={styles.panelBody}>
            <div className={styles.grid3}>
              <div><label className={styles.label}>Order No</label><input className={styles.input} value={orderNo} onChange={(e) => setOrderNo(e.target.value)} placeholder="e.g. PO-1001" required /></div>
              <div><label className={styles.label}>Product</label><input className={styles.input} value={orderProduct} onChange={(e) => setOrderProduct(e.target.value)} placeholder="Product description" required /></div>
              <div><label className={styles.label}>Line ID</label><input className={styles.input} value={orderLine} onChange={(e) => setOrderLine(e.target.value)} placeholder="e.g. line-a" /></div>
              <div><label className={styles.label}>Quantity</label><input type="number" className={styles.input} value={orderQty} onChange={(e) => setOrderQty(e.target.value)} /></div>
              <div><label className={styles.label}>Due Date</label><input className={styles.input} value={orderDue} onChange={(e) => setOrderDue(e.target.value)} placeholder="YYYY-MM-DD" /></div>
              <div><label className={styles.label}>Value (INR)</label><input type="number" className={styles.input} value={orderValue} onChange={(e) => setOrderValue(e.target.value)} /></div>
            </div>
            <div className={`${styles.row} ${styles.mtSm}`}>
              <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`}>Save Order</button>
              <button type="button" className={styles.btn} onClick={() => setShowOrderForm(false)}>Discard Order</button>
            </div>
          </div>
        </form>
      )}

      <div className={styles.kpiRow}>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Shifts</div><div className={styles.kpiValue}>{data.shifts.length}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Orders</div><div className={styles.kpiValue}>{data.orders.length}</div><div className={styles.kpiSub}>{totalValue > 0 ? formatInr(totalValue) : "—"}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Orders At Risk</div><div className={`${styles.kpiValue} ${atRiskOrders.length > 0 ? styles.accentValue : ""}`}>{atRiskOrders.length}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Headcount</div><div className={styles.kpiValue}>{data.shifts.reduce((a, b) => a + b.headcount, 0)}</div></div>
      </div>

      <div className={styles.grid2}>
        <div className={styles.panel}>
          <div className={styles.panelHead}><h2 className={styles.panelTitle}><Clock size={13} /> Shift Schedules</h2></div>
          {!loading && data.shifts.length === 0 ? (
            <div className={styles.panelBody}><div className={styles.muted}>No shifts configured yet. Click <strong>Add Shift</strong> to create one.</div></div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Shift</th><th>Window</th><th>Supervisor</th><th>Lang</th><th>Workflows</th></tr></thead>
                <tbody>
                  {data.shifts.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong></td>
                      <td className={styles.num}>{s.window}</td>
                      <td>{s.supervisor}</td>
                      <td><span className={styles.badge}>{s.language}</span></td>
                      <td>{s.linkedWorkflowIds.map((wf) => <span key={wf} className={styles.badge}><Workflow size={9} /> {wf}</span>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}><h2 id="orders" className={styles.panelTitle}><ClipboardList size={13} /> Production Orders</h2></div>
          {!loading && data.orders.length === 0 ? (
            <div className={styles.panelBody}><div className={styles.muted}>No production orders scheduled yet. Click <strong>Add Production Order</strong> to create one.</div></div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead><tr><th>Order</th><th>Product</th><th>Line</th><th>Qty</th><th>Status</th></tr></thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.id}>
                      <td className={styles.num}><strong>{o.id}</strong></td>
                      <td>{o.product}</td>
                      <td>{o.line}</td>
                      <td className={styles.num}>{o.completed}/{o.quantity}
                        {o.quantity>0&&<progress className={styles.orderProgress} aria-label={"Completion for "+o.id} value={o.completed} max={o.quantity}/>}
                      </td>
                      <td><span className={`${styles.badge} ${o.status === "at_risk" ? styles.badgeCritical : styles.badgeLive}`}>{o.status.replace("_", " ")}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      </WorkspaceSurfaceSlot>
    </div>
  );
}
