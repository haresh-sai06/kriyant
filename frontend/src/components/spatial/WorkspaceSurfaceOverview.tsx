"use client";

import React from "react";
import Link from "next/link";
import {
  WORKSPACE_NAV_CONSOLIDATION,
  formatSurfaceLabel,
  type AdministrationSummary,
  type InventoryOverviewModel,
  type WorkspaceSurfaceKind,
} from "@/lib/spatial/workspaceSurfaces";

export interface WorkspaceSurfaceOverviewProps {
  surface: WorkspaceSurfaceKind;
  title: string;
  subtitle: string;
  notice?: string | null;
  adminSummary?: AdministrationSummary | null;
  inventoryModel?: InventoryOverviewModel | null;
  onClassic: () => void;
}

export function WorkspaceSurfaceOverview({
  surface,
  title,
  subtitle,
  notice,
  adminSummary,
  inventoryModel,
  onClassic,
}: WorkspaceSurfaceOverviewProps) {
  const safeTitle = formatSurfaceLabel(title, 64);

  return (
    <section
      aria-label={`${safeTitle.fullText} spatial workspace summary`}
      style={{
        border: "1px solid var(--line, #d4d8dc)",
        borderRadius: 8,
        padding: "14px 16px",
        marginBottom: 14,
        background: "var(--tile, #ffffff)",
        color: "var(--ink, #10272a)",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <div style={{ minWidth: 0, flex: "1 1 240px" }}>
          <div
            style={{
              fontSize: 11,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--muted, #535e65)",
            }}
          >
            SPATIAL WORKSPACE PREVIEW · {surface.toUpperCase()}
          </div>
          <h2
            title={safeTitle.fullText}
            style={{
              margin: "4px 0 2px",
              fontSize: 17,
              fontWeight: 600,
              overflowWrap: "anywhere",
            }}
          >
            {safeTitle.displayText}
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: "var(--muted, #535e65)", overflowWrap: "anywhere" }}>
            {subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={onClassic}
          style={{
            padding: "6px 12px",
            borderRadius: 5,
            border: "1px solid var(--line, #cbd5e1)",
            background: "transparent",
            color: "var(--ink, #10272a)",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          Return to classic view
        </button>
      </div>

      {notice && (
        <p role="status" style={{ margin: "10px 0 0", fontSize: 12, color: "var(--warn, #9a6700)" }}>
          {notice}
        </p>
      )}

      {surface === "administration" && adminSummary && (
        <div style={{ marginTop: 12, display: "grid", gap: 8, fontSize: 13 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <span>
              <strong>Organisation:</strong> {adminSummary.orgLabel}
            </span>
            <span>
              <strong>Role ID:</strong> <code>{adminSummary.roleIdentifier}</code>
            </span>
            <span>
              <strong>Snapshot permissions:</strong> {adminSummary.effectivePermissionCount}
            </span>
            <span>
              <strong>Roles:</strong> {adminSummary.affectedRoleCount}
            </span>
            <span>
              <strong>Audit records:</strong> {adminSummary.auditEntryCount}
            </span>
          </div>
          {adminSummary.missingMembershipNotice && (
            <div
              role="alert"
              style={{
                padding: "8px 10px",
                borderRadius: 6,
                border: "1px solid var(--crit, #b91c1c)",
                fontSize: 12,
              }}
            >
              {adminSummary.missingMembershipNotice}
            </div>
          )}
          <div style={{ fontSize: 12, color: "var(--muted, #535e65)" }}>
            {adminSummary.authorityNotice} {adminSummary.reviewConsequences}
          </div>
        </div>
      )}

      {surface === "inventory" && inventoryModel && (
        <div style={{ marginTop: 12, display: "grid", gap: 8, fontSize: 13 }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <span>
              <strong>Source:</strong> {inventoryModel.sourceMode} ({inventoryModel.informationState})
            </span>
            <span>
              <strong>Parts:</strong> {inventoryModel.totalParts}
            </span>
            <span>
              <strong>Low / out of stock:</strong> {inventoryModel.lowOrOutCount}
            </span>
            <span>
              <strong>Linked to equipment:</strong> {inventoryModel.linkedCount}
            </span>
          </div>
          {inventoryModel.disconnectedNotice && (
            <div
              role="alert"
              style={{
                padding: "8px 10px",
                borderRadius: 6,
                border: "1px solid var(--crit, #b91c1c)",
                fontSize: 12,
              }}
            >
              {inventoryModel.disconnectedNotice}
            </div>
          )}
          <div style={{ fontSize: 12, color: "var(--muted, #535e65)" }}>
            {inventoryModel.sapSelectionGuardNotice}
          </div>
        </div>
      )}

      {surface === "overview" && (
        <nav
          aria-label="Direct classic and operations links"
          style={{
            marginTop: 12,
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          {WORKSPACE_NAV_CONSOLIDATION.directClassicLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              style={{
                padding: "4px 9px",
                borderRadius: 4,
                border: "1px solid var(--line, #cbd5e1)",
                fontSize: 12,
                textDecoration: "none",
                color: "var(--ink, #10272a)",
              }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </section>
  );
}
