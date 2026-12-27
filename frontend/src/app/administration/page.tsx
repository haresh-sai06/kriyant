"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  ALL_PERMISSIONS,
  type ApprovalPolicy,
  type AuditEntry,
  DEMO_AUDIT,
  DEMO_POLICIES,
  DEMO_ROLES,
  type RoleRecord,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";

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
    desc: "All industrial protocol adapters operate strictly read-only. Autonomous actuation against shop-floor equipment is blocked at code & policy layers.",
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
  const { activeOrg, session, devRole } = useEnterprise();
  const [roles, setRoles] = useState<RoleRecord[]>(DEMO_ROLES);
  const [policies, setPolicies] = useState<ApprovalPolicy[]>(DEMO_POLICIES);
  const [audit, setAudit] = useState<AuditEntry[]>(DEMO_AUDIT);
  const [auditFilter, setAuditFilter] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<"all" | "allowed" | "blocked" | "pending">("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      enterpriseApi.getRoles(),
      enterpriseApi.getPolicies(),
      enterpriseApi.getAudit(),
    ]).then(([r, p, a]) => {
      setRoles(r.data);
      setPolicies(p.data);
      setAudit(a.data);
    });
  }, [activeOrg.id]);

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

  function togglePolicyField(policyId: string, field: "enabled" | "no_self_approval") {
    setPolicies((prev) =>
      prev.map((pol) => (pol.id === policyId ? { ...pol, [field]: !pol[field] } : pol))
    );
  }

  async function saveGovernance() {
    setSaving(true);
    setNotice(null);
    try {
      await Promise.all([
        enterpriseApi.saveRoles(roles),
        enterpriseApi.savePolicies(policies),
      ]);
      setNotice("Saved role permission matrix and approval policies to Core API.");
    } catch {
      setNotice("Updated governance matrix locally (Core API offline — changes staged in browser session).");
    } finally {
      setSaving(false);
    }
  }

  const filteredAudit = audit.filter((entry) => {
    if (outcomeFilter !== "all" && entry.outcome !== outcomeFilter) return false;
    const q = auditFilter.trim().toLowerCase();
    if (!q) return true;
    const detailText = formatAuditDetails(entry.details).toLowerCase();
    return (
      String(entry.actor ?? "").toLowerCase().includes(q) ||
      String(entry.action ?? "").toLowerCase().includes(q) ||
      String(entry.resource ?? "").toLowerCase().includes(q) ||
      detailText.includes(q)
    );
  });

  return (
    <div className="ent-page">
      <header className="ent-header">
        <div>
          <div className="ent-eyebrow">
            <span>{activeOrg.name}</span>
            <span className="sep">/</span>
            <span className="dim">GOVERNANCE &amp; SECURITY</span>
          </div>
          <h1 className="ent-h1">Administration &amp; Audit</h1>
          <p className="ent-lead">
            Configure data-driven organisation roles, independent approval gates, OIDC/SSO
            operating mode, and inspect the immutable platform audit log.
          </p>
        </div>

        <button type="button" className="ent-btn primary" disabled={saving} onClick={saveGovernance}>
          <Save size={13} />
          {saving ? "Saving…" : "Save Governance Matrix"}
        </button>
      </header>

      {notice && (
        <div className="ent-notice ok" style={{ marginBottom: 18 }}>
          <CheckCircle2 size={14} /> {notice}
        </div>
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
                <span className="ent-mono ent-xs" style={{ color: "var(--accent)", fontWeight: 650 }}>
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

      {/* Operating Mode & OIDC/SSO Auth Panel */}
      <section className="ent-section ent-cols-3">
        <div className="ent-panel">
          <div className="ent-label">Operating Mode</div>
          <div style={{ fontSize: 18, fontWeight: 650, marginTop: 6 }}>
            {session?.mode === "enterprise" ? "Enterprise RBAC" : "Local Dev Mode"}
          </div>
          <p className="ent-xs ent-muted" style={{ marginTop: 6 }}>
            Active header override: <span className="ent-mono">X-Dev-Role: {devRole}</span>.
            Enterprise mode enforces Argon2 sessions / Bearer JWT + Postgres RLS (`app.current_org_id`).
          </p>
        </div>
        <div className="ent-panel">
          <div className="ent-label">Identity Provider (OIDC / SSO)</div>
          <div className="ent-row" style={{ marginTop: 8 }}>
            <KeyRound size={16} />
            <span style={{ fontWeight: 650 }}>
              {session?.auth_provider === "oidc" ? "OIDC Connected" : "Ready for SAML / OIDC"}
            </span>
          </div>
          <p className="ent-xs ent-muted" style={{ marginTop: 6 }}>
            Supports Microsoft Entra ID, Okta, and Keycloak group-to-role claims.
          </p>
        </div>
        <div className="ent-panel">
          <div className="ent-label">Tenant Isolation</div>
          <div className="ent-row" style={{ marginTop: 8 }}>
            <ShieldCheck size={16} style={{ color: "var(--ok)" }} />
            <span className="ent-mono" style={{ fontWeight: 650 }}>{activeOrg.id}</span>
          </div>
          <p className="ent-xs ent-muted" style={{ marginTop: 6 }}>
            Every query, Knowledge Graph edge, and audit record is scoped by `org_id`.
          </p>
        </div>
      </section>

      {/* Data-Driven Role & Permission Matrix */}
      <section id="roles" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Data-Driven Role &amp; Permission Matrix</span>
          <span className="ent-xs ent-muted">Click cells to toggle permissions</span>
        </div>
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
                  <td className="ent-mono" style={{ fontSize: 11.5, fontWeight: 550 }}>{perm}</td>
                  {roles.map((r) => {
                    const granted = r.permissions.includes(perm);
                    return (
                      <td key={`${r.id}-${perm}`} style={{ textAlign: "center" }}>
                        <input
                          type="checkbox"
                          checked={granted}
                          aria-label={`${r.name} ${perm}`}
                          onChange={() => togglePermission(r.id, perm)}
                          style={{ width: 15, height: 15, cursor: "pointer", accentColor: "var(--accent)" }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Approval Policy Builder */}
      <section id="policies" className="ent-section">
        <div className="ent-between" style={{ marginBottom: 10 }}>
          <span className="ent-label">Approval Policy Builder</span>
        </div>
        <div className="ent-cols-3">
          {policies.map((pol) => (
            <div key={pol.id} className="ent-panel ent-stack">
              <div className="ent-between">
                <span style={{ fontWeight: 650, fontSize: 13.5 }}>{pol.name}</span>
                <span className={`ent-badge ${pol.enabled ? "ok" : ""}`}>
                  {pol.enabled ? "active" : "paused"}
                </span>
              </div>
              <div className="ent-mono ent-xs ent-muted">{pol.resource}</div>
              <p className="ent-xs ent-muted" style={{ lineHeight: 1.45 }}>{pol.description}</p>
              <div className="ent-row">
                {pol.required_roles.map((role) => (
                  <span key={role} className="ent-badge info">{role}</span>
                ))}
              </div>
              <div className="ent-between" style={{ paddingTop: 10, borderTop: "1px solid var(--rule-subtle)", fontSize: 12 }}>
                <label className="ent-row" style={{ gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={pol.enabled}
                    onChange={() => togglePolicyField(pol.id, "enabled")}
                  />
                  Enabled
                </label>
                <label className="ent-row" style={{ gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={pol.no_self_approval}
                    onChange={() => togglePolicyField(pol.id, "no_self_approval")}
                  />
                  No self-approval
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Filterable Immutable Audit Trail */}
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
                style={{
                  position: "absolute",
                  left: 9,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--muted)",
                }}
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
                    {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : "—"}
                  </td>
                  <td className="ent-mono ent-xs" style={{ fontWeight: 600 }}>{entry.actor}</td>
                  <td><span className="ent-badge">{entry.role}</span></td>
                  <td className="ent-mono ent-xs">{entry.action}</td>
                  <td className="ent-mono ent-xs">{entry.resource}</td>
                  <td>
                    <span
                      className={`ent-badge ${
                        entry.outcome === "allowed"
                          ? "ok"
                          : entry.outcome === "blocked"
                          ? "crit"
                          : "warn"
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
      </section>
    </div>
  );
}
