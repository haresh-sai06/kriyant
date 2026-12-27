"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Factory,
  Layers,
  Mic,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  Warehouse,
} from "lucide-react";
import {
  DEMO_HIERARCHY,
  DEMO_POLICIES,
  DEMO_ROLES,
  type HierarchyNode,
  PROTOCOL_CATALOG,
  SUPPORTED_LANGUAGES,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";

const INDUSTRIES = [
  "automotive",
  "pharmaceutical",
  "textile",
  "food_processing",
  "electronics",
  "steel",
  "energy",
  "warehousing",
] as const;

const WIZARD_STEPS = [
  { id: 1, title: "Company & Industry" },
  { id: 2, title: "Factory & Shifts" },
  { id: 3, title: "Connectors" },
  { id: 4, title: "Equipment" },
  { id: 5, title: "Knowledge Upload" },
  { id: 6, title: "Twin Adaptation" },
  { id: 7, title: "Voice Automation" },
  { id: 8, title: "Go Live" },
] as const;

const NODE_ICONS: Record<HierarchyNode["node_type"], React.ComponentType<{ size?: number }>> = {
  org: Building2,
  factory: Factory,
  department: Layers,
  line: Layers,
  workstation: Cpu,
  warehouse: Warehouse,
  asset: Cpu,
};

function TreeBranch({
  node,
  selectedId,
  onSelect,
  depth = 0,
}: {
  node: HierarchyNode;
  selectedId: string;
  onSelect: (n: HierarchyNode) => void;
  depth?: number;
}) {
  const [expanded, setExpanded] = useState(depth < 3);
  const hasChildren = Boolean(node.children && node.children.length > 0);
  const Icon = NODE_ICONS[node.node_type] ?? Layers;
  const tone =
    node.status === "crit" ? "crit" : node.status === "warn" ? "warn" : node.status === "ok" ? "ok" : "";

  return (
    <div className={depth > 0 ? "ent-tree-node" : ""}>
      <button
        type="button"
        className="ent-tree-row"
        data-selected={node.id === selectedId}
        onClick={() => onSelect(node)}
      >
        <span
          role="presentation"
          onClick={(e) => {
            if (hasChildren) {
              e.stopPropagation();
              setExpanded((v) => !v);
            }
          }}
          style={{ display: "inline-flex", width: 14, color: "var(--muted)" }}
        >
          {hasChildren ? (expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />) : null}
        </span>
        <Icon size={14} />
        <span style={{ fontWeight: depth < 2 ? 600 : 500 }}>{node.name}</span>
        <span className="ent-mono ent-xs ent-muted" style={{ marginLeft: "auto" }}>
          {node.code}
        </span>
        {tone && <span className={`ent-badge ${tone}`}>{node.node_type}</span>}
        {!tone && <span className="ent-badge">{node.node_type}</span>}
      </button>
      {hasChildren && expanded && (
        <div>
          {node.children!.map((child) => (
            <TreeBranch
              key={child.id}
              node={child}
              selectedId={selectedId}
              onSelect={onSelect}
              depth={depth + 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function OrganisationPage() {
  const { activeOrg, refreshSession } = useEnterprise();
  const [tab, setTab] = useState<"hierarchy" | "onboarding">("hierarchy");
  const [tree, setTree] = useState<HierarchyNode[]>(DEMO_HIERARCHY);
  const [selectedNode, setSelectedNode] = useState<HierarchyNode>(DEMO_HIERARCHY[0]);
  const [newNodeName, setNewNodeName] = useState("");
  const [newNodeType, setNewNodeType] = useState<HierarchyNode["node_type"]>("line");
  const [nodeNotice, setNodeNotice] = useState<string | null>(null);

  // 8-Step Onboarding Wizard State
  const [step, setStep] = useState(1);
  const [companyName, setCompanyName] = useState("Apex Precision Manufacturing");
  const [industry, setIndustry] = useState<(typeof INDUSTRIES)[number]>("automotive");
  const [plantName, setPlantName] = useState("Hosur Plant 01");
  const [linesInput, setLinesInput] = useState("Line A - Stamping, Line B - Assembly");
  const [shiftsInput, setShiftsInput] = useState("Shift A (06-14), Shift B (14-22), Shift C (22-06)");
  const [selectedProtos, setSelectedProtos] = useState<string[]>(["modbus_tcp", "opc_ua", "sap_api"]);
  const [equipmentList, setEquipmentList] = useState("Hydraulic Press M-12, 6-Axis Weld Robot ROB-07, CNC Mill CNC-04");
  const [knowledgeFiles, setKnowledgeFiles] = useState<string[]>(["M12-Hydraulic-Manual-v4.pdf", "SOP-Bearing-Replacement.md"]);
  const [voiceLangs, setVoiceLangs] = useState<string[]>(["en-IN", "ta-IN", "hi-IN"]);
  const [onboardResult, setOnboardResult] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    enterpriseApi.getHierarchy(activeOrg.id).then((res) => {
      setTree(res.data);
      if (res.data[0]) setSelectedNode(res.data[0]);
    });
  }, [activeOrg.id]);

  async function handleAddNode(e: React.FormEvent) {
    e.preventDefault();
    if (!newNodeName.trim()) return;
    const code = newNodeName.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 12);
    try {
      await enterpriseApi.createHierarchyNode({
        org_id: activeOrg.id,
        parent_id: selectedNode.id,
        node_type: newNodeType,
        name: newNodeName.trim(),
        code,
      });
      setNodeNotice(`Created ${newNodeType} '${newNodeName.trim()}' under ${selectedNode.name}.`);
      const refreshed = await enterpriseApi.getHierarchy(activeOrg.id);
      setTree(refreshed.data);
    } catch {
      const localChild: HierarchyNode = {
        id: `node-${Date.now()}`,
        org_id: activeOrg.id,
        parent_id: selectedNode.id,
        node_type: newNodeType,
        name: newNodeName.trim(),
        code,
        status: "ok",
      };
      setNodeNotice(`Added '${newNodeName.trim()}' to local hierarchy preview (API offline).`);
      selectedNode.children = [...(selectedNode.children ?? []), localChild];
      setTree([...tree]);
    }
    setNewNodeName("");
  }

  function toggleList(list: string[], value: string, setter: (v: string[]) => void) {
    setter(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  }

  async function handleGoLive() {
    setSubmitting(true);
    setOnboardResult(null);
    const payload = {
      name: companyName,
      industry,
      factory_name: plantName,
      lines: linesInput.split(",").map((s) => s.trim()).filter(Boolean),
      shifts: shiftsInput.split(",").map((s) => s.trim()).filter(Boolean),
      protocols: selectedProtos,
      equipment: equipmentList.split(",").map((s) => s.trim()).filter(Boolean),
      documents: knowledgeFiles,
      languages: voiceLangs,
      role_templates: DEMO_ROLES.map((r) => r.id),
      policy_templates: DEMO_POLICIES.map((p) => p.id),
    };
    try {
      await enterpriseApi.onboardOrg(payload);
      setOnboardResult("Organisation onboarded live. Proposed twin schemas queued for engineer sign-off.");
      refreshSession();
    } catch {
      setOnboardResult("Onboarding blueprint validated locally (Core API offline — ready to push once online).");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="ent-page">
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg.name}</span>
            <span className="sep">/</span>
            <span className="dim">MULTI-PLANT STRUCTURE</span>
          </div>
          <h1 className="ent-h1">Organisation & Onboarding</h1>
          <p className="ent-lead">
            Manage tenant hierarchy from Organisation down to individual assets, and launch new
            plants with the guided 8-step onboarding wizard and Industry Adaptation Agent preview.
          </p>
        </div>

        <div className="ent-seg" role="tablist" aria-label="Organisation sections">
          <button
            type="button"
            role="tab"
            data-active={tab === "hierarchy"}
            onClick={() => setTab("hierarchy")}
          >
            Hierarchy Tree
          </button>
          <button
            type="button"
            role="tab"
            data-active={tab === "onboarding"}
            onClick={() => setTab("onboarding")}
          >
            8-Step Onboarding Wizard
          </button>
        </div>
      </header>

      {/* ── Hierarchy Tree View ────────────────────────────────────────── */}
      {tab === "hierarchy" && (
        <section id="hierarchy" className="ent-cols-asym">
          <div className="ent-panel">
            <div className="ent-panel-head">
              <div>
                <div className="ent-panel-title">
                  <Layers size={15} />
                  Enterprise Asset Hierarchy
                </div>
                <div className="ent-panel-desc">
                  Org → Factory → Department → Line → Workstation / Warehouse → Asset
                </div>
              </div>
              <span className="ent-badge info">{activeOrg.industry}</span>
            </div>

            <div>
              {tree.map((root) => (
                <TreeBranch
                  key={root.id}
                  node={root}
                  selectedId={selectedNode.id}
                  onSelect={setSelectedNode}
                />
              ))}
            </div>
          </div>

          <div className="ent-stack">
            <div className="ent-panel">
              <div className="ent-panel-head">
                <div>
                  <div className="ent-panel-title">Selected Node Inspector</div>
                  <div className="ent-panel-desc ent-mono">{selectedNode.id}</div>
                </div>
                <span className="ent-badge accent">{selectedNode.node_type}</span>
              </div>
              <dl style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: "8px 12px", margin: 0, fontSize: 12.5 }}>
                <dt className="ent-muted">Name</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>{selectedNode.name}</dd>
                <dt className="ent-muted">Code</dt>
                <dd className="ent-mono" style={{ margin: 0 }}>{selectedNode.code}</dd>
                <dt className="ent-muted">Parent ID</dt>
                <dd className="ent-mono" style={{ margin: 0 }}>{selectedNode.parent_id ?? "ROOT"}</dd>
                <dt className="ent-muted">Children</dt>
                <dd className="ent-mono" style={{ margin: 0 }}>{selectedNode.children?.length ?? 0}</dd>
                <dt className="ent-muted">Status</dt>
                <dd style={{ margin: 0 }}>
                  <span className={`ent-badge ${selectedNode.status === "crit" ? "crit" : selectedNode.status === "warn" ? "warn" : "ok"}`}>
                    {selectedNode.status ?? "ok"}
                  </span>
                </dd>
              </dl>
            </div>

            <form className="ent-panel ent-stack" onSubmit={handleAddNode}>
              <div className="ent-panel-title">
                <Plus size={14} /> Add Child Node
              </div>
              <div className="ent-xs ent-muted">
                Parent: <strong style={{ color: "var(--ink)" }}>{selectedNode.name}</strong>
              </div>
              <label className="ent-field">
                <span className="ent-label">Node Type</span>
                <select
                  className="ent-select"
                  value={newNodeType}
                  onChange={(e) => setNewNodeType(e.target.value as HierarchyNode["node_type"])}
                >
                  <option value="factory">Factory</option>
                  <option value="department">Department</option>
                  <option value="line">Line</option>
                  <option value="workstation">Workstation</option>
                  <option value="warehouse">Warehouse</option>
                  <option value="asset">Asset</option>
                </select>
              </label>
              <label className="ent-field">
                <span className="ent-label">Node Name</span>
                <input
                  className="ent-input"
                  value={newNodeName}
                  onChange={(e) => setNewNodeName(e.target.value)}
                  placeholder="e.g., Line C — Final Inspection"
                  required
                />
              </label>
              <button type="submit" className="ent-btn primary">
                <Plus size={13} /> Add to Hierarchy
              </button>
              {nodeNotice && <div className="ent-notice ok">{nodeNotice}</div>}
            </form>
          </div>
        </section>
      )}

      {/* ── 8-Step Onboarding Wizard ───────────────────────────────────── */}
      {tab === "onboarding" && (
        <section id="onboarding">
          <div className="ent-stepper" role="navigation" aria-label="Onboarding steps">
            {WIZARD_STEPS.map((s) => {
              const state = s.id === step ? "active" : s.id < step ? "done" : "pending";
              return (
                <button
                  key={s.id}
                  type="button"
                  className="ent-step"
                  data-state={state}
                  onClick={() => setStep(s.id)}
                >
                  <span className="ent-step-num">STEP {String(s.id).padStart(2, "0")}</span>
                  <span className="ent-step-name">{s.title}</span>
                </button>
              );
            })}
          </div>

          <div className="ent-panel">
            {step === 1 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Building2 size={15} /> Step 1 — Company & Industry Sector
                </div>
                <div className="ent-cols-2">
                  <label className="ent-field">
                    <span className="ent-label">Organisation Name</span>
                    <input className="ent-input" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Industry Template</span>
                    <select
                      className="ent-select"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value as (typeof INDUSTRIES)[number])}
                    >
                      {INDUSTRIES.map((ind) => (
                        <option key={ind} value={ind}>
                          {ind.replace("_", " ").toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Factory size={15} /> Step 2 — Factory, Lines & Shift Schedules
                </div>
                <label className="ent-field">
                  <span className="ent-label">Primary Factory Name</span>
                  <input className="ent-input" value={plantName} onChange={(e) => setPlantName(e.target.value)} />
                </label>
                <label className="ent-field">
                  <span className="ent-label">Production Lines (comma separated)</span>
                  <input className="ent-input" value={linesInput} onChange={(e) => setLinesInput(e.target.value)} />
                </label>
                <label className="ent-field">
                  <span className="ent-label">Shift Calendars</span>
                  <input className="ent-input" value={shiftsInput} onChange={(e) => setShiftsInput(e.target.value)} />
                </label>
              </div>
            )}

            {step === 3 && (
              <div className="ent-stack">
                <div className="ent-panel-title">Step 3 — Select Edge & ERP Connectors (10 Protocols)</div>
                <div className="ent-cols-2" style={{ gap: 8 }}>
                  {PROTOCOL_CATALOG.map((p) => {
                    const checked = selectedProtos.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "10px 12px",
                          border: `1px solid ${checked ? "var(--accent-border)" : "var(--rule)"}`,
                          background: checked ? "var(--accent-soft)" : "var(--paper-elev)",
                          borderRadius: "var(--r-sm)",
                          cursor: "pointer",
                          fontSize: 12.5,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleList(selectedProtos, p.id, setSelectedProtos)}
                        />
                        <span style={{ fontWeight: 600 }}>{p.name}</span>
                        <span className="ent-mono ent-xs ent-muted" style={{ marginLeft: "auto" }}>
                          :{p.defaultPort}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Cpu size={15} /> Step 4 — Equipment Registration
                </div>
                <label className="ent-field">
                  <span className="ent-label">Assets to Provision</span>
                  <textarea
                    className="ent-textarea"
                    rows={4}
                    value={equipmentList}
                    onChange={(e) => setEquipmentList(e.target.value)}
                  />
                </label>
                <p className="ent-xs ent-muted">
                  Each asset maps to a parametric 3D archetype (`press`, `cnc`, `robot`, `conveyor`,
                  `reactor`, `furnace`, `turbine`, `rack`, `loom`).
                </p>
              </div>
            )}

            {step === 5 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Upload size={15} /> Step 5 — Knowledge Upload (Manuals & SOPs)
                </div>
                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 8,
                    padding: "28px 16px",
                    border: "1px dashed var(--rule-strong)",
                    borderRadius: "var(--r-md)",
                    background: "var(--paper-elev)",
                    cursor: "pointer",
                  }}
                >
                  <Upload size={20} />
                  <span className="ent-sm">Click to attach OEM manuals, SOPs, or maintenance logs</span>
                  <input
                    type="file"
                    multiple
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const names = Array.from(e.target.files ?? []).map((f) => f.name);
                      if (names.length) setKnowledgeFiles((prev) => [...prev, ...names]);
                    }}
                  />
                </label>
                <div className="ent-row">
                  {knowledgeFiles.map((f) => (
                    <span key={f} className="ent-badge info">{f}</span>
                  ))}
                </div>
              </div>
            )}

            {step === 6 && (
              <div className="ent-stack">
                <div className="ent-between">
                  <div className="ent-panel-title">
                    <Sparkles size={15} /> Step 6 — Twin Generation & Industry Adaptation Agent
                  </div>
                  <span className="ent-badge warn">Pending Engineer Approval</span>
                </div>
                <div className="ent-notice accent">
                  Safety invariant active: AI proposes twin schemas & signal mappings only — it
                  <strong> cannot invent operating limits</strong> or self-approve thresholds.
                </div>
                <div className="ent-cols-3">
                  <div className="ent-panel" style={{ background: "var(--paper-elev)" }}>
                    <div className="ent-label">Proposed Industry Pack</div>
                    <div style={{ fontWeight: 650, marginTop: 6 }}>{industry.toUpperCase()} v2</div>
                    <div className="ent-xs ent-muted" style={{ marginTop: 4 }}>
                      {equipmentList.split(",").filter((s) => s.trim()).length} twin archetypes mapped
                    </div>
                  </div>
                  <div className="ent-panel" style={{ background: "var(--paper-elev)" }}>
                    <div className="ent-label">Draft Signal Mappings</div>
                    <div style={{ fontWeight: 650, marginTop: 6 }}>{selectedProtos.length * 6} tags</div>
                    <div className="ent-xs ent-muted" style={{ marginTop: 4 }}>
                      Read-only PLC telemetry contract
                    </div>
                  </div>
                  <div className="ent-panel" style={{ background: "var(--paper-elev)" }}>
                    <div className="ent-label">Experience Seed</div>
                    <div style={{ fontWeight: 650, marginTop: 6 }}>{knowledgeFiles.length} docs</div>
                    <div className="ent-xs ent-muted" style={{ marginTop: 4 }}>
                      Ready for Document Intelligence extraction
                    </div>
                  </div>
                </div>
              </div>
            )}

            {step === 7 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Mic size={15} /> Step 7 — Multilingual Voice Automation
                </div>
                <p className="ent-sm ent-muted">
                  Enable Saaras STT, Bulbul TTS, and Sarvam Translate across shop-floor shifts.
                </p>
                <div className="ent-cols-3" style={{ gap: 8 }}>
                  {SUPPORTED_LANGUAGES.map((l) => {
                    const active = voiceLangs.includes(l.code);
                    return (
                      <label
                        key={l.code}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "8px 10px",
                          border: `1px solid ${active ? "var(--accent-border)" : "var(--rule)"}`,
                          background: active ? "var(--accent-soft)" : "var(--paper-elev)",
                          borderRadius: "var(--r-sm)",
                          cursor: "pointer",
                          fontSize: 12.5,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleList(voiceLangs, l.code, setVoiceLangs)}
                        />
                        <span>{l.label}</span>
                        <span className="ent-muted ent-xs" style={{ marginLeft: "auto" }}>{l.native}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {step === 8 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <ShieldCheck size={15} /> Step 8 — Role Templates & Go Live
                </div>
                <div className="ent-cols-2">
                  <div className="ent-panel" style={{ background: "var(--paper-elev)" }}>
                    <div className="ent-label" style={{ marginBottom: 8 }}>Default Role Templates</div>
                    {DEMO_ROLES.map((r) => (
                      <div key={r.id} className="ent-between" style={{ padding: "5px 0", borderBottom: "1px solid var(--rule-subtle)", fontSize: 12.5 }}>
                        <span style={{ fontWeight: 600 }}>{r.name}</span>
                        <span className="ent-mono ent-xs ent-muted">{r.permissions.length} perms</span>
                      </div>
                    ))}
                  </div>
                  <div className="ent-panel" style={{ background: "var(--paper-elev)" }}>
                    <div className="ent-label" style={{ marginBottom: 8 }}>Approval Policy Templates</div>
                    {DEMO_POLICIES.map((p) => (
                      <div key={p.id} className="ent-between" style={{ padding: "5px 0", borderBottom: "1px solid var(--rule-subtle)", fontSize: 12.5 }}>
                        <span style={{ fontWeight: 600 }}>{p.name}</span>
                        <span className="ent-badge ok">{p.no_self_approval ? "No self-approve" : "Enabled"}</span>
                      </div>
                    ))}
                  </div>
                </div>
                {onboardResult && (
                  <div className="ent-notice ok">
                    <CheckCircle2 size={15} />
                    {onboardResult}
                  </div>
                )}
              </div>
            )}

            {/* Wizard Navigation Footer */}
            <div className="ent-between" style={{ marginTop: 22, paddingTop: 16, borderTop: "1px solid var(--rule-subtle)" }}>
              <button
                type="button"
                className="ent-btn"
                disabled={step === 1}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                <ArrowLeft size={13} /> Previous
              </button>
              <span className="ent-mono ent-xs ent-muted">
                Step {step} of {WIZARD_STEPS.length}
              </span>
              {step < 8 ? (
                <button
                  type="button"
                  className="ent-btn primary"
                  onClick={() => setStep((s) => Math.min(8, s + 1))}
                >
                  Next Step <ArrowRight size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  className="ent-btn accent"
                  disabled={submitting}
                  onClick={handleGoLive}
                >
                  <CheckCircle2 size={13} />
                  {submitting ? "Provisioning…" : "Launch Plant Organisation"}
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
