"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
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
  Trash2,
  Upload,
  Warehouse,
} from "lucide-react";
import {
  ALL_PERMISSIONS,
  type ApprovalPolicy,
  DEFAULT_POLICY_TEMPLATES,
  DEFAULT_ROLE_TEMPLATES,
  type HierarchyNode,
  INDUSTRY_OPTIONS,
  ORG_CHANGED_EVENT,
  PROTOCOL_CATALOG,
  type RoleRecord,
  SUPPORTED_LANGUAGES,
  type VoiceCommandResponse,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { SpatialSurfaceGate } from "@/components/spatial/SpatialSurfaceGate";

const WIZARD_STEPS = [
  { id: 1, title: "Company & Industry" },
  { id: 2, title: "Factory & Shifts" },
  { id: 3, title: "Gateway & Connectors" },
  { id: 4, title: "Equipment & 3D Twins" },
  { id: 5, title: "Knowledge Upload" },
  { id: 6, title: "Adaptation Agent" },
  { id: 7, title: "Voice Automation" },
  { id: 8, title: "Roles & Go Live" },
] as const;

interface ShiftDraft {
  name: string;
  start_time: string;
  end_time: string;
  lead: string;
}

interface ConnectorDraft {
  name: string;
  protocol: string;
  endpoint: string;
  mode: "live" | "simulated";
}

interface AssetDraft {
  id?: string;
  name: string;
  line: string;
  archetype: string;
  geometry_spec?: Record<string, unknown> | null;
  signals?: Array<{ name: string; unit: string; proposed_limit?: number | null }>;
}

interface DocumentDraft {
  title: string;
  doc_type: string;
  content: string;
  language: string;
  extraction_preview?: string;
}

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
        <span className={`ent-badge ${tone}`}>{node.node_type}</span>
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

function OrganisationContent() {
  const searchParams = useSearchParams();
  const forceWizard = searchParams.get("mode") === "onboarding";

  const { activeOrg, orgId, onboardingRequired, selectOrg, refreshSession } = useEnterprise();
  const [tab, setTab] = useState<"hierarchy" | "onboarding">(forceWizard ? "onboarding" : "hierarchy");
  const [tree, setTree] = useState<HierarchyNode[]>([]);
  const [selectedNode, setSelectedNode] = useState<HierarchyNode | null>(null);
  const [newNodeName, setNewNodeName] = useState("");
  const [newNodeType, setNewNodeType] = useState<HierarchyNode["node_type"]>("line");
  const [nodeNotice, setNodeNotice] = useState<string | null>(null);
  const [nodeError, setNodeError] = useState<string | null>(null);

  // Auto-open wizard when DB has 0 orgs or ?mode=onboarding
  useEffect(() => {
    if (onboardingRequired || forceWizard) {
      setTab("onboarding");
    }
  }, [onboardingRequired, forceWizard]);

  const loadHierarchy = useCallback(async () => {
    if (!orgId) {
      setTree([]);
      setSelectedNode(null);
      return;
    }
    const res = await enterpriseApi.getHierarchy(orgId);
    setTree(res.data);
    setSelectedNode((prev) => prev ?? res.data[0] ?? null);
  }, [orgId]);

  useEffect(() => {
    loadHierarchy();
  }, [loadHierarchy]);

  useEffect(() => {
    const onChanged = () => loadHierarchy();
    window.addEventListener(ORG_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(ORG_CHANGED_EVENT, onChanged);
  }, [loadHierarchy]);

  async function handleAddNode(e: React.FormEvent) {
    e.preventDefault();
    if (!newNodeName.trim() || !orgId) return;
    setNodeNotice(null);
    setNodeError(null);
    try {
      await enterpriseApi.createHierarchyNode({
        node_type: newNodeType,
        label: newNodeName.trim(),
        site_id: selectedNode?.id,
      });
      setNodeNotice(`Created ${newNodeType} '${newNodeName.trim()}'.`);
      setNewNodeName("");
      await loadHierarchy();
    } catch (err) {
      setNodeError(err instanceof Error ? err.message : "Failed to create hierarchy node.");
    }
  }

  // ── 8-Step Real Onboarding Wizard State (BLANK defaults, no fake data!) ────
  const [step, setStep] = useState(1);
  // Step 1
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState<(typeof INDUSTRY_OPTIONS)[number]>("automotive");
  const [region, setRegion] = useState("");
  const [defaultLanguage, setDefaultLanguage] = useState("en-IN");
  // Step 2
  const [factoryName, setFactoryName] = useState("");
  const [departmentsInput, setDepartmentsInput] = useState("");
  const [linesInput, setLinesInput] = useState("");
  const [workstationsInput, setWorkstationsInput] = useState("");
  const [warehousesInput, setWarehousesInput] = useState("");
  const [shifts, setShifts] = useState<ShiftDraft[]>([
    { name: "Shift A", start_time: "06:00", end_time: "14:00", lead: "" },
  ]);
  // Step 3
  const [gatewayName, setGatewayName] = useState("");
  const [gatewaySiteLabel, setGatewaySiteLabel] = useState("");
  const [bufferCapacity, setBufferCapacity] = useState(50000);
  const [connectors, setConnectors] = useState<ConnectorDraft[]>([]);
  const [connDraft, setConnDraft] = useState<ConnectorDraft>({
    name: "",
    protocol: "modbus_tcp",
    endpoint: "",
    mode: "live",
  });
  // Step 4
  const [assets, setAssets] = useState<AssetDraft[]>([]);
  const [assetDraft, setAssetDraft] = useState({ name: "", line: "", archetype: "press" });
  const [bulkText, setBulkText] = useState("");
  const [synthDesc, setSynthDesc] = useState("");
  const [synthImageB64, setSynthImageB64] = useState<string | undefined>(undefined);
  const [synthImageName, setSynthImageName] = useState<string>("");
  const [synthBusy, setSynthBusy] = useState(false);
  const [synthMsg, setSynthMsg] = useState<string | null>(null);
  // Step 5
  const [documents, setDocuments] = useState<DocumentDraft[]>([]);
  const [docTitle, setDocTitle] = useState("");
  const [docContent, setDocContent] = useState("");
  const [docBusy, setDocBusy] = useState(false);
  const [docMsg, setDocMsg] = useState<string | null>(null);
  // Step 6
  const [adaptResult, setAdaptResult] = useState<Record<string, unknown> | null>(null);
  const [adaptBusy, setAdaptBusy] = useState(false);
  const [adaptError, setAdaptError] = useState<string | null>(null);
  const [adaptationApproved, setAdaptationApproved] = useState(false);
  // Step 7
  const [voiceLangs, setVoiceLangs] = useState<string[]>(["en-IN"]);
  const [initialInstruction, setInitialInstruction] = useState("");
  const [compiledWorkflow, setCompiledWorkflow] = useState<VoiceCommandResponse | null>(null);
  const [compileBusy, setCompileBusy] = useState(false);
  const [compileError, setCompileError] = useState<string | null>(null);
  // Step 8
  const [roles, setRoles] = useState<RoleRecord[]>(() =>
    DEFAULT_ROLE_TEMPLATES.map((r) => ({ ...r, permissions: [...r.permissions] }))
  );
  const [policies, setPolicies] = useState<ApprovalPolicy[]>(() =>
    DEFAULT_POLICY_TEMPLATES.map((p) => ({ ...p, required_roles: [...p.required_roles] }))
  );
  const [submitting, setSubmitting] = useState(false);
  const [onboardError, setOnboardError] = useState<string | null>(null);
  const [onboardSuccess, setOnboardSuccess] = useState<{ org_id: string; name: string } | null>(null);

  function parseCsvList(raw: string): string[] {
    return raw.split(",").map((s) => s.trim()).filter(Boolean);
  }

  function addConnectorDraft() {
    if (!connDraft.name.trim() || !connDraft.endpoint.trim()) return;
    setConnectors((prev) => [...prev, { ...connDraft, name: connDraft.name.trim(), endpoint: connDraft.endpoint.trim() }]);
    setConnDraft({ name: "", protocol: connDraft.protocol, endpoint: "", mode: "live" });
  }

  function addAssetManual() {
    if (!assetDraft.name.trim()) return;
    setAssets((prev) => [...prev, { ...assetDraft, name: assetDraft.name.trim(), line: assetDraft.line.trim() }]);
    setAssetDraft({ name: "", line: assetDraft.line, archetype: "press" });
  }

  function importBulkAssets() {
    const raw = bulkText.trim();
    if (!raw) return;
    try {
      if (raw.startsWith("[")) {
        const parsed = JSON.parse(raw) as Array<Record<string, unknown>>;
        const next: AssetDraft[] = parsed.map((item) => ({
          name: String(item.name ?? item.id ?? "Asset"),
          line: String(item.line ?? ""),
          archetype: String(item.archetype ?? "press"),
          geometry_spec: (item.geometry_spec as Record<string, unknown>) ?? null,
        }));
        setAssets((prev) => [...prev, ...next]);
        setSynthMsg(`Imported ${next.length} asset(s) from JSON.`);
      } else {
        const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const next: AssetDraft[] = lines.map((line) => {
          const [name, lineName = "", archetype = "press"] = line.split(",").map((p) => p.trim());
          return { name, line: lineName, archetype: archetype || "press" };
        });
        setAssets((prev) => [...prev, ...next]);
        setSynthMsg(`Imported ${next.length} asset(s) from CSV.`);
      }
      setBulkText("");
    } catch (err) {
      setSynthMsg(err instanceof Error ? err.message : "Invalid JSON/CSV format.");
    }
  }

  async function handleSynthesize3D() {
    if (!synthDesc.trim() && !synthImageB64) return;
    setSynthBusy(true);
    setSynthMsg(null);
    try {
      const res = await enterpriseApi.synthesizeTwin({
        description: synthDesc.trim() || undefined,
        language: defaultLanguage,
        image_base64: synthImageB64,
        image_filename: synthImageName || undefined,
        industry,
      });
      const synthesized = res.machines ?? [];
      if (synthesized.length === 0) {
        setSynthMsg("Synthesizer returned no machines. Try adding more detail.");
      } else {
        setAssets((prev) => [
          ...prev,
          ...synthesized.map((m) => ({
            id: m.asset_code,
            name: m.name,
            line: parseCsvList(linesInput)[0] ?? "",
            archetype: m.archetype || "press",
            geometry_spec: m.geometry_spec ?? null,
            signals: (m.recommended_signals ?? []).map((s) => ({
              name: s.name,
              unit: s.unit,
              proposed_limit: typeof s.proposed_limit === "number" ? s.proposed_limit : null,
            })),
          })),
        ]);
        setSynthMsg(`Synthesized ${synthesized.length} 3D twin(s) via ${res.provider ?? "agent_service"} (limits marked pending engineer approval).`);
        setSynthDesc("");
        setSynthImageB64(undefined);
        setSynthImageName("");
      }
    } catch (err) {
      setSynthMsg(err instanceof Error ? err.message : "3D Twin synthesis failed.");
    } finally {
      setSynthBusy(false);
    }
  }

  async function handleAddKnowledgeDoc() {
    if (!docTitle.trim() || !docContent.trim()) return;
    setDocBusy(true);
    setDocMsg(null);
    const entry: DocumentDraft = {
      title: docTitle.trim(),
      doc_type: "sop",
      content: docContent.trim(),
      language: defaultLanguage,
    };
    try {
      const extracted = await enterpriseApi.extractDocument({
        title: entry.title,
        content: entry.content,
        language: entry.language,
        doc_type: entry.doc_type,
      });
      entry.extraction_preview = JSON.stringify(extracted).slice(0, 320);
      setDocMsg(`Extracted insights from '${entry.title}' via Document Intelligence.`);
    } catch (err) {
      setDocMsg(`Attached '${entry.title}' (live extraction unavailable: ${err instanceof Error ? err.message : "error"}).`);
    } finally {
      setDocuments((prev) => [...prev, entry]);
      setDocTitle("");
      setDocContent("");
      setDocBusy(false);
    }
  }

  function handleDocFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocTitle(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      setDocContent(text.slice(0, 12000));
    };
    reader.readAsText(file);
  }

  async function handleRunAdaptation() {
    setAdaptBusy(true);
    setAdaptError(null);
    try {
      const res = await enterpriseApi.proposeAdaptation({
        organisation_name: companyName.trim(),
        industry,
        lines: parseCsvList(linesInput),
        equipment: assets.map((a) => ({ name: a.name, archetype: a.archetype, line: a.line })),
        protocols: connectors.map((c) => c.protocol),
        documents: documents.map((d) => ({ title: d.title })),
      });
      setAdaptResult(res);
    } catch (err) {
      setAdaptError(err instanceof Error ? err.message : "Adaptation Agent call failed.");
    } finally {
      setAdaptBusy(false);
    }
  }

  async function handleCompileWorkflow() {
    if (!initialInstruction.trim()) return;
    setCompileBusy(true);
    setCompileError(null);
    try {
      const res = await enterpriseApi.voiceCommand({
        text: initialInstruction.trim(),
        language: defaultLanguage,
        asset_id: assets[0]?.id ?? assets[0]?.name,
      });
      setCompiledWorkflow(res);
    } catch (err) {
      setCompileError(err instanceof Error ? err.message : "Voice compiler call failed.");
    } finally {
      setCompileBusy(false);
    }
  }

  function toggleRolePerm(roleId: string, perm: string) {
    setRoles((prev) =>
      prev.map((r) =>
        r.id !== roleId
          ? r
          : {
              ...r,
              permissions: r.permissions.includes(perm)
                ? r.permissions.filter((p) => p !== perm)
                : [...r.permissions, perm],
            }
      )
    );
  }

  async function handleGoLive() {
    if (!companyName.trim()) {
      setOnboardError("Company Name (Step 1) is required.");
      setStep(1);
      return;
    }
    setSubmitting(true);
    setOnboardError(null);
    setOnboardSuccess(null);

    const payload = {
      organisation: {
        name: companyName.trim(),
        industry,
        region: region.trim() || "India",
        default_language: defaultLanguage,
        languages: voiceLangs,
        deployment_mode: "local_dev",
      },
      factory: {
        name: factoryName.trim() || `${companyName.trim()} Plant`,
        departments: parseCsvList(departmentsInput),
        lines: parseCsvList(linesInput),
        workstations: parseCsvList(workstationsInput),
        warehouses: parseCsvList(warehousesInput),
        shifts: shifts.filter((s) => s.name.trim()),
      },
      gateway: {
        name: gatewayName.trim() || "Primary Edge Gateway",
        site_label: gatewaySiteLabel.trim() || factoryName.trim() || "Primary Site",
        buffer_capacity: Number(bufferCapacity) || 50000,
      },
      connectors: connectors.map((c) => ({
        name: c.name,
        protocol: c.protocol,
        endpoint: c.endpoint,
        mode: c.mode,
      })),
      assets: assets.map((a) => ({
        id: a.id,
        name: a.name,
        line: a.line,
        archetype: a.archetype,
        geometry_spec: a.geometry_spec ?? undefined,
        signals: a.signals,
      })),
      documents: documents.map((d) => ({
        title: d.title,
        doc_type: d.doc_type,
        content: d.content,
        language: d.language,
      })),
      adaptation_approved: adaptationApproved,
      initial_workflow: initialInstruction.trim()
        ? {
            name: `${companyName.trim()} Starter Rule`,
            instruction: initialInstruction.trim(),
            language: defaultLanguage,
            dag: compiledWorkflow?.dag,
            rule_spec: compiledWorkflow?.rule_spec,
          }
        : undefined,
      roles: roles.map((r) => ({
        name: r.name,
        slug: r.id,
        description: r.description,
        permissions: r.permissions,
      })),
      policies: policies.map((p) => ({
        name: p.name,
        action_type: p.resource,
        required_roles: p.required_roles,
        min_approvals: p.min_approvers,
        no_self_approval: p.no_self_approval,
        enabled: p.enabled,
      })),
    };

    try {
      const created = await enterpriseApi.onboardOrg(payload);
      const createdOrgId = String(created.org_id ?? created.id ?? "");
      if (!createdOrgId) {
        throw new Error("Onboarding response did not include org_id.");
      }
      selectOrg(createdOrgId);
      await refreshSession(createdOrgId);
      setOnboardSuccess({
        org_id: createdOrgId,
        name: String(created.name ?? companyName.trim()),
      });
    } catch (err) {
      setOnboardError(
        err instanceof Error ? err.message : "Onboarding failed — check backend logs."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="ent-page">
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg?.name ?? "NEW ORGANISATION"}</span>
            <span className="sep">/</span>
            <span className="dim">MULTI-PLANT STRUCTURE</span>
          </div>
          <h1 className="ent-h1">Organisation &amp; Onboarding</h1>
          <p className="ent-lead">
            Provision real organisations, factories, edge gateways, industrial connectors, 3D
            equipment twins, SOP knowledge, multilingual voice rules, and RBAC governance atomically.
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
        <section id="hierarchy">
          {!orgId || tree.length === 0 ? (
            <div className="ent-panel" style={{ padding: "32px 24px", textAlign: "center" }}>
              <Building2 size={24} style={{ color: "var(--muted)" }} />
              <h2 style={{ marginTop: 10 }}>No Organisation Configured Yet</h2>
              <p className="ent-sm ent-muted" style={{ marginTop: 6 }}>
                Launch the 8-step Onboarding Wizard to create your real plant hierarchy.
              </p>
              <button
                type="button"
                className="ent-btn accent"
                style={{ marginTop: 16 }}
                onClick={() => setTab("onboarding")}
              >
                <Sparkles size={13} /> Open Onboarding Wizard
              </button>
            </div>
          ) : (
            <div className="ent-cols-asym">
              <div className="ent-panel">
                <div className="ent-panel-head">
                  <div>
                    <div className="ent-panel-title">
                      <Layers size={15} /> Enterprise Asset Hierarchy
                    </div>
                    <div className="ent-panel-desc">
                      Live database tree for {activeOrg?.name}
                    </div>
                  </div>
                  <span className="ent-badge info">{activeOrg?.industry}</span>
                </div>
                {tree.map((root) => (
                  <TreeBranch
                    key={root.id}
                    node={root}
                    selectedId={selectedNode?.id ?? ""}
                    onSelect={setSelectedNode}
                  />
                ))}
              </div>

              <div className="ent-stack">
                {selectedNode && (
                  <div className="ent-panel">
                    <div className="ent-panel-head">
                      <div>
                        <div className="ent-panel-title">Selected Node Inspector</div>
                        <div className="ent-panel-desc ent-mono">{selectedNode.id}</div>
                      </div>
                      <span className="ent-badge accent">{selectedNode.node_type}</span>
                    </div>
                    <dl style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: "8px 12px", margin: 0, fontSize: 13 }}>
                      <dt className="ent-muted">Name</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>{selectedNode.name}</dd>
                      <dt className="ent-muted">Code</dt>
                      <dd className="ent-mono" style={{ margin: 0 }}>{selectedNode.code}</dd>
                      <dt className="ent-muted">Children</dt>
                      <dd className="ent-mono" style={{ margin: 0 }}>{selectedNode.children?.length ?? 0}</dd>
                    </dl>
                  </div>
                )}

                <form className="ent-panel ent-stack" onSubmit={handleAddNode}>
                  <div className="ent-panel-title">
                    <Plus size={14} /> Add Hierarchy Node
                  </div>
                  <label className="ent-field">
                    <span className="ent-label">Node Type</span>
                    <select
                      className="ent-select"
                      value={newNodeType}
                      onChange={(e) => setNewNodeType(e.target.value as HierarchyNode["node_type"])}
                    >
                      <option value="department">Department</option>
                      <option value="line">Line</option>
                      <option value="workstation">Workstation</option>
                      <option value="warehouse">Warehouse</option>
                    </select>
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Node Name</span>
                    <input
                      className="ent-input"
                      value={newNodeName}
                      onChange={(e) => setNewNodeName(e.target.value)}
                      placeholder="e.g., Assembly Line 2 or Press Bay B"
                      required
                    />
                  </label>
                  <button type="submit" className="ent-btn primary">
                    <Plus size={13} /> Persist Node
                  </button>
                  {nodeNotice && <div className="ent-notice ok">{nodeNotice}</div>}
                  {nodeError && <div className="ent-notice crit">{nodeError}</div>}
                </form>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ── 100% Real 8-Step Onboarding Wizard ─────────────────────────── */}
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
            {/* Step 1 */}
            {step === 1 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Building2 size={15} /> Step 1 — Company &amp; Industry Sector
                </div>
                <div className="ent-cols-2">
                  <label className="ent-field">
                    <span className="ent-label">Company / Organisation Name *</span>
                    <input
                      className="ent-input"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="e.g., Bharat Precision Motors Pvt Ltd"
                      required
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Industry Sector</span>
                    <select
                      className="ent-select"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value as (typeof INDUSTRY_OPTIONS)[number])}
                    >
                      {INDUSTRY_OPTIONS.map((ind) => (
                        <option key={ind} value={ind}>
                          {ind.replace("_", " ").toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Region / Location</span>
                    <input
                      className="ent-input"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                      placeholder="e.g., Tamil Nadu, India"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Default Language</span>
                    <select
                      className="ent-select"
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value)}
                    >
                      {SUPPORTED_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label} ({l.native})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {/* Step 2 */}
            {step === 2 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Factory size={15} /> Step 2 — Factory, Departments, Lines &amp; Shifts
                </div>
                <div className="ent-cols-2">
                  <label className="ent-field">
                    <span className="ent-label">Factory / Site Name</span>
                    <input
                      className="ent-input"
                      value={factoryName}
                      onChange={(e) => setFactoryName(e.target.value)}
                      placeholder="e.g., Sriperumbudur Plant 01"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Departments (comma separated)</span>
                    <input
                      className="ent-input"
                      value={departmentsInput}
                      onChange={(e) => setDepartmentsInput(e.target.value)}
                      placeholder="e.g., Stamping, Welding, Quality"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Production Lines (comma separated)</span>
                    <input
                      className="ent-input"
                      value={linesInput}
                      onChange={(e) => setLinesInput(e.target.value)}
                      placeholder="e.g., Line A, Line B"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Workstations (comma separated)</span>
                    <input
                      className="ent-input"
                      value={workstationsInput}
                      onChange={(e) => setWorkstationsInput(e.target.value)}
                      placeholder="e.g., Bay 1, Bay 2"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Warehouses / Stores (comma separated)</span>
                    <input
                      className="ent-input"
                      value={warehousesInput}
                      onChange={(e) => setWarehousesInput(e.target.value)}
                      placeholder="e.g., Central MRO Store"
                    />
                  </label>
                </div>

                <div style={{ marginTop: 8 }}>
                  <div className="ent-between" style={{ marginBottom: 8 }}>
                    <span className="ent-label">Shift Schedules</span>
                    <button
                      type="button"
                      className="ent-btn sm"
                      onClick={() =>
                        setShifts((prev) => [...prev, { name: "", start_time: "14:00", end_time: "22:00", lead: "" }])
                      }
                    >
                      <Plus size={12} /> Add Shift
                    </button>
                  </div>
                  <div className="ent-stack" style={{ gap: 8 }}>
                    {shifts.map((sh, i) => (
                      <div key={i} className="ent-cols-4" style={{ gap: 8, alignItems: "end" }}>
                        <input
                          className="ent-input"
                          placeholder="Shift name"
                          value={sh.name}
                          onChange={(e) =>
                            setShifts((prev) => prev.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)))
                          }
                        />
                        <input
                          className="ent-input"
                          type="time"
                          value={sh.start_time}
                          onChange={(e) =>
                            setShifts((prev) => prev.map((x, idx) => (idx === i ? { ...x, start_time: e.target.value } : x)))
                          }
                        />
                        <input
                          className="ent-input"
                          type="time"
                          value={sh.end_time}
                          onChange={(e) =>
                            setShifts((prev) => prev.map((x, idx) => (idx === i ? { ...x, end_time: e.target.value } : x)))
                          }
                        />
                        <div className="ent-row" style={{ flexWrap: "nowrap" }}>
                          <input
                            className="ent-input"
                            placeholder="Lead (optional)"
                            value={sh.lead}
                            onChange={(e) =>
                              setShifts((prev) => prev.map((x, idx) => (idx === i ? { ...x, lead: e.target.value } : x)))
                            }
                          />
                          <button
                            type="button"
                            className="ent-btn sm danger"
                            onClick={() => setShifts((prev) => prev.filter((_, idx) => idx !== i))}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Step 3 */}
            {step === 3 && (
              <div className="ent-stack">
                <div className="ent-panel-title">Step 3 — Edge Gateway &amp; Universal Connectors</div>
                <div className="ent-cols-3">
                  <label className="ent-field">
                    <span className="ent-label">Edge Gateway Name</span>
                    <input
                      className="ent-input"
                      value={gatewayName}
                      onChange={(e) => setGatewayName(e.target.value)}
                      placeholder="e.g., Plant Edge Box 01"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Zone / Site Label</span>
                    <input
                      className="ent-input"
                      value={gatewaySiteLabel}
                      onChange={(e) => setGatewaySiteLabel(e.target.value)}
                      placeholder="e.g., Shop Floor LAN"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">SQLite WAL Buffer Capacity</span>
                    <input
                      className="ent-input"
                      type="number"
                      min={1000}
                      value={bufferCapacity}
                      onChange={(e) => setBufferCapacity(Number(e.target.value))}
                    />
                  </label>
                </div>

                <div className="ent-panel" style={{ background: "var(--paper-elev)" }}>
                  <div className="ent-label" style={{ marginBottom: 8 }}>Add Read-Only Connector</div>
                  <div className="ent-cols-4" style={{ gap: 8 }}>
                    <input
                      className="ent-input"
                      placeholder="Connector name"
                      value={connDraft.name}
                      onChange={(e) => setConnDraft({ ...connDraft, name: e.target.value })}
                    />
                    <select
                      className="ent-select"
                      value={connDraft.protocol}
                      onChange={(e) => setConnDraft({ ...connDraft, protocol: e.target.value })}
                    >
                      {PROTOCOL_CATALOG.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (:{p.defaultPort})
                        </option>
                      ))}
                    </select>
                    <input
                      className="ent-input"
                      placeholder="Endpoint (e.g., tcp://127.0.0.1:5020)"
                      value={connDraft.endpoint}
                      onChange={(e) => setConnDraft({ ...connDraft, endpoint: e.target.value })}
                    />
                    <button type="button" className="ent-btn primary" onClick={addConnectorDraft}>
                      <Plus size={13} /> Add Connector
                    </button>
                  </div>
                </div>

                {connectors.length === 0 ? (
                  <p className="ent-sm ent-muted">No connectors added yet — you can add them now or later in Integrations.</p>
                ) : (
                  <div className="ent-table-wrap">
                    <table className="ent-table">
                      <thead>
                        <tr><th>Name</th><th>Protocol</th><th>Endpoint</th><th /></tr>
                      </thead>
                      <tbody>
                        {connectors.map((c, idx) => (
                          <tr key={idx}>
                            <td style={{ fontWeight: 600 }}>{c.name}</td>
                            <td><span className="ent-badge">{c.protocol}</span></td>
                            <td className="ent-mono ent-xs">{c.endpoint}</td>
                            <td style={{ textAlign: "right" }}>
                              <button
                                type="button"
                                className="ent-btn sm danger"
                                onClick={() => setConnectors((prev) => prev.filter((_, i) => i !== idx))}
                              >
                                <Trash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Step 4 */}
            {step === 4 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Cpu size={15} /> Step 4 — Equipment &amp; AI 3D Twin Synthesis
                </div>

                <div className="ent-panel" style={{ background: "var(--paper-elev)" }}>
                  <div className="ent-label" style={{ marginBottom: 8 }}>Manual Asset Entry</div>
                  <div className="ent-cols-4" style={{ gap: 8 }}>
                    <input
                      className="ent-input"
                      placeholder="Machine name"
                      value={assetDraft.name}
                      onChange={(e) => setAssetDraft({ ...assetDraft, name: e.target.value })}
                    />
                    <input
                      className="ent-input"
                      placeholder="Line name"
                      value={assetDraft.line}
                      onChange={(e) => setAssetDraft({ ...assetDraft, line: e.target.value })}
                    />
                    <select
                      className="ent-select"
                      value={assetDraft.archetype}
                      onChange={(e) => setAssetDraft({ ...assetDraft, archetype: e.target.value })}
                    >
                      {["press", "cnc", "robot", "conveyor", "reactor", "furnace", "turbine", "rack", "loom"].map((a) => (
                        <option key={a} value={a}>{a.toUpperCase()}</option>
                      ))}
                    </select>
                    <button type="button" className="ent-btn primary" onClick={addAssetManual}>
                      <Plus size={13} /> Add Asset
                    </button>
                  </div>
                </div>

                <div className="ent-cols-2">
                  <div className="ent-panel ent-stack" style={{ background: "var(--paper-elev)" }}>
                    <div className="ent-panel-title" style={{ fontSize: 13 }}>
                      <Sparkles size={14} style={{ color: "var(--accent)" }} /> Sarvam AI 3D Twin Synthesis
                    </div>
                    <textarea
                      className="ent-textarea"
                      rows={3}
                      value={synthDesc}
                      onChange={(e) => setSynthDesc(e.target.value)}
                      placeholder="Describe machine(s) in English or any Indian language to generate declarative 3D geometry_spec…"
                    />
                    <div className="ent-between">
                      <label className="ent-btn sm" style={{ cursor: "pointer" }}>
                        <Upload size={12} /> {synthImageName || "Attach Photo / Diagram"}
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            setSynthImageName(f.name);
                            const r = new FileReader();
                            r.onload = () => {
                              const res = typeof r.result === "string" ? r.result : "";
                              setSynthImageB64(res.split(",")[1] ?? res);
                            };
                            r.readAsDataURL(f);
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        className="ent-btn accent sm"
                        disabled={synthBusy || (!synthDesc.trim() && !synthImageB64)}
                        onClick={handleSynthesize3D}
                      >
                        <Sparkles size={12} /> {synthBusy ? "Synthesizing…" : "Generate 3D Twin"}
                      </button>
                    </div>
                  </div>

                  <div className="ent-panel ent-stack" style={{ background: "var(--paper-elev)" }}>
                    <div className="ent-label">Bulk CSV / JSON Paste</div>
                    <textarea
                      className="ent-textarea"
                      rows={3}
                      value={bulkText}
                      onChange={(e) => setBulkText(e.target.value)}
                      placeholder="name,line,archetype  (one per line) OR JSON array"
                    />
                    <button type="button" className="ent-btn sm" onClick={importBulkAssets} disabled={!bulkText.trim()}>
                      Import Assets
                    </button>
                  </div>
                </div>

                {synthMsg && <div className="ent-notice accent">{synthMsg}</div>}

                {assets.length > 0 && (
                  <div className="ent-table-wrap">
                    <table className="ent-table">
                      <thead>
                        <tr><th>Name</th><th>Line</th><th>Archetype</th><th>3D Spec</th><th /></tr>
                      </thead>
                      <tbody>
                        {assets.map((a, idx) => (
                          <tr key={idx}>
                            <td style={{ fontWeight: 600 }}>{a.name}</td>
                            <td>{a.line || "—"}</td>
                            <td><span className="ent-badge">{a.archetype}</span></td>
                            <td>
                              {a.geometry_spec ? (
                                <span className="ent-badge ok">AI 3D Attached</span>
                              ) : (
                                <span className="ent-badge">Archetype</span>
                              )}
                            </td>
                            <td style={{ textAlign: "right" }}>
                              <button
                                type="button"
                                className="ent-btn sm danger"
                                onClick={() => setAssets((prev) => prev.filter((_, i) => i !== idx))}
                              >
                                <Trash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* Step 5 */}
            {step === 5 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Upload size={15} /> Step 5 — Real Knowledge Upload (SOPs &amp; Manuals)
                </div>
                <div className="ent-cols-2">
                  <label className="ent-field">
                    <span className="ent-label">Document Title</span>
                    <input
                      className="ent-input"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="e.g., Press Maintenance SOP"
                    />
                  </label>
                  <label className="ent-field">
                    <span className="ent-label">Upload File (.txt, .md, .csv, .pdf)</span>
                    <input className="ent-input" type="file" accept=".txt,.md,.csv,.pdf,.json" onChange={handleDocFileUpload} />
                  </label>
                </div>
                <label className="ent-field">
                  <span className="ent-label">SOP / Manual Text Content</span>
                  <textarea
                    className="ent-textarea"
                    rows={4}
                    value={docContent}
                    onChange={(e) => setDocContent(e.target.value)}
                    placeholder="Paste maintenance instructions, fault codes, or safety steps…"
                  />
                </label>
                <div className="ent-row">
                  <button
                    type="button"
                    className="ent-btn primary"
                    disabled={docBusy || !docTitle.trim() || !docContent.trim()}
                    onClick={handleAddKnowledgeDoc}
                  >
                    <Upload size={13} /> {docBusy ? "Extracting…" : "Attach & Extract via AI"}
                  </button>
                </div>
                {docMsg && <div className="ent-notice info">{docMsg}</div>}
                {documents.length > 0 && (
                  <div className="ent-stack" style={{ gap: 8 }}>
                    {documents.map((d, i) => (
                      <div key={i} className="ent-panel" style={{ background: "var(--paper-elev)", padding: 12 }}>
                        <div className="ent-between">
                          <strong>{d.title}</strong>
                          <button
                            type="button"
                            className="ent-btn sm danger"
                            onClick={() => setDocuments((prev) => prev.filter((_, idx) => idx !== i))}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                        {d.extraction_preview && (
                          <pre className="ent-mono ent-xs ent-muted" style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>
                            {d.extraction_preview}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Step 6 */}
            {step === 6 && (
              <div className="ent-stack">
                <div className="ent-between">
                  <div className="ent-panel-title">
                    <Sparkles size={15} /> Step 6 — Industry Adaptation Agent
                  </div>
                  <span className="ent-badge warn">Pending Engineer Review</span>
                </div>
                <p className="ent-sm ent-muted">
                  Calls the live isolated Agent Service with your Steps 1–5 configuration to propose
                  twin schemas and signal mappings. AI cannot invent operating limits or self-approve.
                </p>
                <div className="ent-row">
                  <button type="button" className="ent-btn accent" disabled={adaptBusy} onClick={handleRunAdaptation}>
                    <Sparkles size={13} /> {adaptBusy ? "Generating Proposal…" : "Run Industry Adaptation Agent"}
                  </button>
                </div>
                {adaptError && <div className="ent-notice crit">{adaptError}</div>}
                {adaptResult && (
                  <pre
                    className="ent-mono ent-xs"
                    style={{
                      padding: 14,
                      background: "var(--paper-elev)",
                      border: "1px solid var(--rule)",
                      borderRadius: "var(--r-sm)",
                      overflowX: "auto",
                      maxHeight: 260,
                    }}
                  >
                    {JSON.stringify(adaptResult, null, 2)}
                  </pre>
                )}
                <label className="ent-row" style={{ cursor: "pointer", fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={adaptationApproved}
                    onChange={(e) => setAdaptationApproved(e.target.checked)}
                  />
                  <span>I acknowledge proposed limits remain unapproved until signed off by a qualified engineer.</span>
                </label>
              </div>
            )}

            {/* Step 7 */}
            {step === 7 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <Mic size={15} /> Step 7 — Multilingual Voice Automation
                </div>
                <div className="ent-cols-3" style={{ gap: 8 }}>
                  {SUPPORTED_LANGUAGES.map((l) => {
                    const active = voiceLangs.includes(l.code);
                    return (
                      <label
                        key={l.code}
                        className="ent-row"
                        style={{
                          padding: "8px 10px",
                          border: `1px solid ${active ? "var(--accent-border)" : "var(--rule)"}`,
                          background: active ? "var(--accent-soft)" : "var(--paper-elev)",
                          borderRadius: "var(--r-sm)",
                          cursor: "pointer",
                          fontSize: 13,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() =>
                            setVoiceLangs((prev) =>
                              prev.includes(l.code) ? prev.filter((x) => x !== l.code) : [...prev, l.code]
                            )
                          }
                        />
                        <span>{l.label}</span>
                        <span className="ent-muted ent-xs" style={{ marginLeft: "auto" }}>{l.native}</span>
                      </label>
                    );
                  })}
                </div>
                <label className="ent-field" style={{ marginTop: 8 }}>
                  <span className="ent-label">Optional First Automation Instruction</span>
                  <textarea
                    className="ent-textarea"
                    rows={3}
                    value={initialInstruction}
                    onChange={(e) => setInitialInstruction(e.target.value)}
                    placeholder="Type an optional monitoring rule in English, Tamil, Hindi, etc.…"
                  />
                </label>
                <div className="ent-row">
                  <button
                    type="button"
                    className="ent-btn primary"
                    disabled={compileBusy || !initialInstruction.trim()}
                    onClick={handleCompileWorkflow}
                  >
                    <Sparkles size={13} /> {compileBusy ? "Compiling…" : "Compile via Voice Agent"}
                  </button>
                </div>
                {compileError && <div className="ent-notice crit">{compileError}</div>}
                {compiledWorkflow && (
                  <div className="ent-notice ok">
                    Compiled draft ({compiledWorkflow.provider}): {compiledWorkflow.readback}
                  </div>
                )}
              </div>
            )}

            {/* Step 8 */}
            {step === 8 && (
              <div className="ent-stack">
                <div className="ent-panel-title">
                  <ShieldCheck size={15} /> Step 8 — Custom Roles, Policies &amp; Go Live
                </div>

                <div className="ent-table-wrap">
                  <table className="ent-table">
                    <thead>
                      <tr>
                        <th>Permission</th>
                        {roles.map((r) => (
                          <th key={r.id} style={{ textAlign: "center" }}>{r.name}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {ALL_PERMISSIONS.map((perm) => (
                        <tr key={perm}>
                          <td className="ent-mono ent-xs">{perm}</td>
                          {roles.map((r) => (
                            <td key={`${r.id}-${perm}`} style={{ textAlign: "center" }}>
                              <input
                                type="checkbox"
                                checked={r.permissions.includes(perm)}
                                onChange={() => toggleRolePerm(r.id, perm)}
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="ent-cols-3">
                  {policies.map((p) => (
                    <div key={p.id} className="ent-panel" style={{ background: "var(--paper-elev)", padding: 12 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                      <div className="ent-mono ent-xs ent-muted" style={{ marginTop: 4 }}>{p.resource}</div>
                      <label className="ent-row" style={{ marginTop: 8, fontSize: 12, cursor: "pointer" }}>
                        <input
                          type="checkbox"
                          checked={p.enabled}
                          onChange={() =>
                            setPolicies((prev) =>
                              prev.map((x) => (x.id === p.id ? { ...x, enabled: !x.enabled } : x))
                            )
                          }
                        />
                        Enabled
                      </label>
                    </div>
                  ))}
                </div>

                {onboardError && <div className="ent-notice crit">{onboardError}</div>}
                {onboardSuccess && (
                  <div className="ent-notice ok" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                    <span className="ent-row">
                      <CheckCircle2 size={15} />
                      Organisation <strong>{onboardSuccess.name}</strong> ({onboardSuccess.org_id}) launched live!
                    </span>
                    <span className="ent-row">
                      <Link href="/" className="ent-btn sm primary">Open Home</Link>
                      <Link href="/factory" className="ent-btn sm">Open 3D Factory</Link>
                    </span>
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
                  disabled={submitting || !companyName.trim()}
                  onClick={handleGoLive}
                >
                  <CheckCircle2 size={13} />
                  {submitting ? "Launching…" : "Launch Organisation"}
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default function OrganisationPage() {
  return (
    <SpatialSurfaceGate surface="organisation">
      <Suspense fallback={<div className="ent-page"><p className="ent-sm ent-muted">Loading workspace…</p></div>}>
        <OrganisationContent />
      </Suspense>
    </SpatialSurfaceGate>
  );
}
