"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Plus,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  ALL_PERMISSIONS,
  type ApprovalPolicy,
  type AuditEntry,
  ORG_CHANGED_EVENT,
  type RoleRecord,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { WorkspaceSurfaceSlot } from "@/components/spatial/WorkspaceSurfaceSlot";
import { buildAdministrationSummary } from "@/lib/spatial/workspaceSurfaces";

const SAFETY_INVARIANTS = [
  {
    key: "ai_cannot_self_approve",
    title: "AI Cannot Self-Approve Workflows",
    desc: "Every AI-drafted workflow enters `pending_approval` and requires independent human sign-off after replay verification.",
  },
  {
    key: "ai_cannot_invent_limits",
    title: "AI Cannot Invent Operating Limits",
    desc: "Threshold proposals from Industry Adaptation or Voice agents are flagged `requires_engineer_limit_approval: true`.",
  },
  {
    key: "plc_write_forbidden",
    title: "PLC Write Commands Forbidden",
    desc: "All industrial protocol adapters operate strictly read-only. Autonomous actuation against equipment is blocked.",
  },
] as const;

function formatAuditDetails(details: unknown): string {
  if (typeof details === "string") return details;
  if (details == null) return "";
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
}

export default function AdministrationPage() {
  const { activeOrg, orgId, onboardingRequired, apiOffline, session, devRole } = useEnterprise();
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [policies, setPolicies] = useState<ApprovalPolicy[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<"all" | "allowed" | "blocked" | "pending">("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Add Role Form
  const [showRoleForm, setShowRoleForm] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");

  const loadGovernance = useCallback(async () => {
    if (!orgId || onboardingRequired || apiOffline) {
      setRoles([]);
      setPolicies([]);
      setAudit([]);
      return;
    }
    const [r, p, a] = await Promise.all([
      enterpriseApi.getRoles(),
      enterpriseApi.getPolicies(),
      enterpriseApi.getAudit(),
    ]);
    setRoles(r.data);
    setPolicies(p.data);
    setAudit(a.data);
  }, [orgId, onboardingRequired, apiOffline]);

  useEffect(() => {
    loadGovernance();
  }, [loadGovernance]);

  useEffect(() => {
    const onChanged = () => loadGovernance();
    window.addEventListener(ORG_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(ORG_CHANGED_EVENT, onChanged);
  }, [loadGovernance]);

  function togglePermission(roleId: string, perm: string) {
    setRoles((prev) =>
      prev.map((role) => {
        if (role.id !== roleId) return role;
        const has = role.permissions.includes(perm);
        return {
          ...role,
          permissions: has
            ? role.permissions.filter((p) => p !== perm)
            : [...role.permissions, perm],
        };
      })
    );
  }

  function handleAddRoleLocal(e: React.FormEvent) {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    const slug = newRoleName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
    setRoles((prev) => [
      ...prev,
      {
        id: slug,
        name: newRoleName.trim(),
        description: newRoleDesc.trim() || "Custom organisation role.",
        permissions: ["twins:read"],
      },
    ]);
    setNewRoleName("");
    setNewRoleDesc("");
    setShowRoleForm(false);
    setNotice("Role staged — click 'Save Governance Matrix' to persist to database.");
  }

  function togglePolicyField(policyId: string, field: "enabled" | "no_self_approval") {
    setPolicies((prev) =>
      prev.map((pol) => (pol.id === policyId ? { ...pol, [field]: !pol[field] } : pol))
    );
  }

  async function saveGovernance() {
    setSaving(true);
    setNotice(null);
    setErrorMsg(null);
    try {
      await Promise.all([
        enterpriseApi.saveRoles(roles),
        enterpriseApi.savePolicies(policies),
      ]);
      setNotice("Saved role permission matrix and approval policies to live database.");
      await loadGovernance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save governance matrix.");
    } finally {
      setSaving(false);
    }
  }

  const filteredAudit = audit.filter((entry) => {
    if (outcomeFilter !== "all" && entry.outcome !== outcomeFilter) return false;
    const q = auditFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      String(entry.actor ?? "").toLowerCase().includes(q) ||
      String(entry.action ?? "").toLowerCase().includes(q) ||
      String(entry.resource ?? "").toLowerCase().includes(q) ||
      formatAuditDetails(entry.details).toLowerCase().includes(q)
    );
  });

  const adminSummary = buildAdministrationSummary({
    activeOrgId: orgId ?? null,
    activeOrgName: activeOrg?.name ?? null,
    membershipPresent: Boolean(orgId && activeOrg),
    roleId: session?.role ?? devRole ?? null,
    effectivePermissions: session?.permissions ?? [],
    roles: roles.map((r) => ({ id: r.id, name: r.name, permissions: r.permissions })),
    approvalPolicyCount: policies.length,
    auditEntryCount: audit.length,
  });

  return (
    <div className="ent-page">
      <WorkspaceSurfaceSlot
        surface="administration"
        title="Administration & Governance"
        subtitle="Current organisation scope, server-enforced effective role, membership status, and audit consequences."
        adminSummary={adminSummary}
      >
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg?.name ?? "NO ORGANISATION"}</span>
            <span className="sep">/</span>
            <span className="dim">GOVERNANCE &amp; SECURITY</span>
          </div>
          <h1 className="ent-h1">Administration &amp; Audit</h1>
          <p className="ent-lead">
            Manage data-driven colon-delimited RBAC permissions, independent approval gates,
            platform safety invariants, and the immutable audit trail.
          </p>
        </div>

        <div className="ent-header-actions">
          <button
            type="button"
            className="ent-btn"
            disabled={!orgId}
            onClick={() => setShowRoleForm((v) => !v)}
          >
            <Plus size={13} /> Add Role
          </button>
          <button
            type="button"
            className="ent-btn primary"
            disabled={saving || !orgId || roles.length === 0}
            onClick={saveGovernance}
          >
            <Save size={13} />
            {saving ? "Saving…" : "Save Governance Matrix"}
          </button>
        </div>
      </header>

      {notice && (
        <div className="ent-notice ok" style={{ marginBottom: 14 }}>
          <CheckCircle2 size={14} /> {notice}
        </div>
      )}
      {errorMsg && (
        <div className="ent-notice crit" style={{ marginBottom: 14 }}>
          {errorMsg}
        </div>
      )}

      {onboardingRequired && (
        <div className="ent-panel" style={{ padding: "28px 24px", textAlign: "center", marginBottom: 18 }}>
          <ShieldCheck size={24} style={{ color: "var(--muted)" }} />
          <h2 style={{ marginTop: 10 }}>No Organisation Configured</h2>
          <p className="ent-sm ent-muted" style={{ marginTop: 6 }}>
            Complete Onboarding to initialize roles, policies, and audit logging.
          </p>
          <Link href="/organisation?mode=onboarding" className="ent-btn accent" style={{ marginTop: 14 }}>
            Launch Onboarding Wizard
          </Link>
        </div>
      )}

      {showRoleForm && (
        <form onSubmit={handleAddRoleLocal} className="ent-panel ent-stack" style={{ marginBottom: 18 }}>
          <div className="ent-panel-title">Add Custom Organisation Role</div>
          <div className="ent-cols-3" style={{ gap: 10, alignItems: "end" }}>
            <label className="ent-field">
              <span className="ent-label">Role Name</span>
              <input className="ent-input" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="e.g., Quality Auditor" required />
            </label>
            <label className="ent-field">
              <span className="ent-label">Description</span>
              <input className="ent-input" value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} placeholder="Optional scope description" />
            </label>
            <button type="submit" className="ent-btn primary">Add to Matrix</button>
          </div>
        </form>
      )}

      {/* Read-Only Platform Safety Invariants Lockbox */}
      <section id="invariants" className="ent-lockbox">
        <div className="ent-between" style={{ marginBottom: 12 }}>
          <div className="ent-panel-title">
            <Lock size={15} style={{ color: "var(--accent)" }} />
            Platform Safety Invariants Lockbox
          </div>
          <span className="ent-badge accent">Non-Overridable · Read-Only</span>
        </div>
        <div className="ent-cols-3">
          {SAFETY_INVARIANTS.map((inv) => (
            <div
              key={inv.key}
              style={{
                padding: "12px 14px",
                background: "var(--tile)",
                border: "1px solid var(--rule)",
                borderRadius: "var(--r-sm)",
              }}
            >
              <div className="ent-between">
                <span className="ent-mono ent-xs" style={{ color: "var(--accent)", fontWeight: 600 }}>
                  {inv.key}
                </span>
                <span className="ent-badge ok">ENFORCED</span>
              </div>
              <div style={{ fontWeight: 600, fontSize: 13, marginTop: 6 }}>{inv.title}</div>
              <p className="ent-xs ent-muted" style={{ marginTop: 4, lineHeight: 1.45 }}>
                {inv.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Operating Mode & Tenant Context */}
      <section className="ent-section ent-cols-3">
        <div className="ent-panel">
          <div className="ent-label">Operating Mode</div>
          <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>
            {session?.mode === "enterprise" ? "Enterprise RBAC" : "Local Dev Mode"}
          </div>
          <p className="ent-xs ent-muted" style={{ marginTop: 6 }}>
            Active header: <span className="ent-mono">X-Dev-Role: {devRole}</span>.
          </p>
        </div>
        <div className="ent-panel">
          <div className="ent-label">Identity Provider</div>
          <div className="ent-row" style={{ marginTop: 8 }}>
            <KeyRound size={16} />
            <span style={{ fontWeight: 600 }}>
              {session?.auth_provider === "oidc" ? "OIDC Connected" : "Ready for SAML / OIDC"}
            </span>
          </div>
        </div>
        <div className="ent-panel">
          <div className="ent-label">Active Tenant Scope</div>
          <div className="ent-row" style={{ marginTop: 8 }}>
            <ShieldCheck size={16} style={{ color: "var(--ok)" }} />
            <span className="ent-mono" style={{ fontWeight: 600 }}>{activeOrg?.id ?? "—"}</span>
          </div>
        </div>
      </section>

      {/* Data-Driven Role & Permission Matrix (Canonical Colon Keys) */}
      <section id="roles" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Role &amp; Permission Matrix ({roles.length} roles)</span>
        </div>
        {roles.length === 0 ? (
          <div className="ent-panel" style={{ padding: "20px", textAlign: "center" }}>
            <p className="ent-sm ent-muted">No roles loaded for this organisation yet.</p>
          </div>
        ) : (
          <div className="ent-table-wrap">
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Permission</th>
                  {roles.map((r) => (
                    <th key={r.id} style={{ textAlign: "center" }}>
                      {r.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ALL_PERMISSIONS.map((perm) => (
                  <tr key={perm}>
                    <td className="ent-mono" style={{ fontSize: 12, fontWeight: 500 }}>{perm}</td>
                    {roles.map((r) => (
                      <td key={`${r.id}-${perm}`} style={{ textAlign: "center" }}>
                        <input
                          type="checkbox"
                          checked={r.permissions.includes(perm)}
                          aria-label={`${r.name} ${perm}`}
                          onChange={() => togglePermission(r.id, perm)}
                          style={{ width: 15, height: 15, cursor: "pointer", accentColor: "var(--accent)" }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Approval Policy Builder */}
      <section id="policies" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Approval Policies ({policies.length})</span>
        </div>
        {policies.length === 0 ? (
          <div className="ent-panel" style={{ padding: "20px", textAlign: "center" }}>
            <p className="ent-sm ent-muted">No approval policies configured yet.</p>
          </div>
        ) : (
          <div className="ent-cols-3">
            {policies.map((pol) => (
              <div key={pol.id} className="ent-panel ent-stack">
                <div className="ent-between">
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{pol.name}</span>
                  <span className={`ent-badge ${pol.enabled ? "ok" : ""}`}>
                    {pol.enabled ? "active" : "paused"}
                  </span>
                </div>
                <div className="ent-mono ent-xs ent-muted">{pol.resource}</div>
                <div className="ent-row">
                  {pol.required_roles.map((role) => (
                    <span key={role} className="ent-badge info">{role}</span>
                  ))}
                </div>
                <div className="ent-between" style={{ paddingTop: 10, borderTop: "1px solid var(--rule-subtle)", fontSize: 12 }}>
                  <label className="ent-row" style={{ gap: 6, cursor: "pointer" }}>
                    <input type="checkbox" checked={pol.enabled} onChange={() => togglePolicyField(pol.id, "enabled")} />
                    Enabled
                  </label>
                  <label className="ent-row" style={{ gap: 6, cursor: "pointer" }}>
                    <input type="checkbox" checked={pol.no_self_approval} onChange={() => togglePolicyField(pol.id, "no_self_approval")} />
                    No self-approval
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Immutable Audit Trail */}
      <section id="audit" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 12 }}>
          <div className="ent-row">
            <ShieldAlert size={15} />
            <span className="ent-label">Immutable Audit Trail ({filteredAudit.length})</span>
          </div>
          <div className="ent-row">
            <div style={{ position: "relative", minWidth: 240 }}>
              <Search
                size={13}
                style={{ position: "absolute", left: 9, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }}
              />
              <input
                className="ent-input"
                style={{ paddingLeft: 28, height: 32, fontSize: 12 }}
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                placeholder="Filter actor, action, resource…"
              />
            </div>
            <select
              className="ent-select"
              style={{ width: "auto", height: 32, fontSize: 12 }}
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value as typeof outcomeFilter)}
            >
              <option value="all">All outcomes</option>
              <option value="allowed">Allowed</option>
              <option value="blocked">Blocked</option>
              <option value="pending">Pending</option>
            </select>
          </div>
        </div>

        {filteredAudit.length === 0 ? (
          <div className="ent-panel" style={{ padding: "20px", textAlign: "center" }}>
            <p className="ent-sm ent-muted">No audit log entries recorded yet.</p>
          </div>
        ) : (
          <div className="ent-table-wrap">
            <table className="ent-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Role</th>
                  <th>Action</th>
                  <th>Resource</th>
                  <th>Outcome</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {filteredAudit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="ent-mono ent-xs ent-nowrap" suppressHydrationWarning>
                      {entry.timestamp ? new Date(entry.timestamp).toISOString().replace("T", " ").slice(0, 19) : "—"}
                    </td>
                    <td className="ent-mono ent-xs" style={{ fontWeight: 600 }}>{entry.actor}</td>
                    <td><span className="ent-badge">{entry.role}</span></td>
                    <td className="ent-mono ent-xs">{entry.action}</td>
                    <td className="ent-mono ent-xs">{entry.resource}</td>
                    <td>
                      <span
                        className={`ent-badge ${
                          entry.outcome === "allowed" ? "ok" : entry.outcome === "blocked" ? "crit" : "warn"
                        }`}
                      >
                        {entry.outcome}
                      </span>
                    </td>
                    <td className="ent-xs ent-muted">{formatAuditDetails(entry.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </WorkspaceSurfaceSlot>
    </div>
  );
}
