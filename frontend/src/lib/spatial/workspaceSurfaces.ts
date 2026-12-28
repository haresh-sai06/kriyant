/**
 * Phase 16 — Remaining workspace surfaces, pre-auth boundary, governance,
 * inventory provenance, integration security, navigation consolidation,
 * and safe classic recovery for 404 / error / global-error boundaries.
 *
 * Pure TypeScript module: no network requests, no timers, no DOM globals required.
 */

import type { KeyValueStore, PreviewPreference } from "./preview";

const SPATIAL_PARAM = "spatial";
const SPATIAL_STORAGE_PREFIX = "kriyant.spatial.";

export type WorkspaceSurfaceKind =
  | "overview"
  | "administration"
  | "inventory"
  | "process"
  | "process-twin"
  | "integrations"
  | "organisation";

export type RoutePreviewSupport =
  | "spatial-preview-mounted"
  | "spatial-frame-mounted"
  | "classic-boundary-preserved"
  | "classic-studio-preserved"
  | "classic-ops-preserved"
  | "safe-classic-recovery";

export interface RouteDisposition {
  route: string;
  group: "auth" | "enterprise" | "studio" | "operations" | "shell-chrome" | "error-boundary";
  owner: "Shyam" | "Operations" | "Shared";
  previewSupport: RoutePreviewSupport;
  primaryTaskParity: boolean;
  disposition: string;
  notes: string;
}

/**
 * Explicit disposition for every route in the Phase 00 route matrix plus
 * pre-auth, command palette, terminal, and error boundaries.
 */
export const PHASE_00_ROUTE_DISPOSITIONS: readonly RouteDisposition[] = [
  {
    route: "(pre-auth) Sign-in & Registration",
    group: "auth",
    owner: "Shyam",
    previewSupport: "classic-boundary-preserved",
    primaryTaskParity: true,
    disposition: "Keep classic SessionGate before auth; zero private asset fetches before authorization.",
    notes: "Registration remains gated by GET /api/auth/options; error privacy and password flows unchanged.",
  },
  {
    route: "/",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialHomeSlot (Phase 08) & RuleSentenceSlot (Phase 11); classic default OFF.",
    notes: "Covers workspace setup (?view=new), connect (?view=connect), draft/rules, incidents, and members.",
  },
  {
    route: "/overview",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in WorkspaceSurfaceSlot with consolidated Studio & Operations links; classic default OFF.",
    notes: "No duplicate sidebar added; retains voice dispatch and simulator controls.",
  },
  {
    route: "/factory",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialPreviewSlot (Phases 02–07) with 3D floor, focus, evidence inspector & voice dock.",
    notes: "Classic 3D/Graph factory view remains default.",
  },
  {
    route: "/machine-twin",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in InspectionRegion (Phase 09) for deep machine inspection & adaptive industry views.",
    notes: "Classic machine twin list & detail preserved.",
  },
  {
    route: "/experience-twin",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in KnowledgeSlot (Phase 14) for contextual lessons, consent & dependency impact.",
    notes: "Classic SOP/experience library preserved.",
  },
  {
    route: "/process-twin",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in WorkspaceSurfaceSlot preserving Enterprise process shifts/orders separation from Studio /process.",
    notes: "Classic shift & production order forms preserved.",
  },
  {
    route: "/agent-studio",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in AutomationSlot (Phase 12) separating Enterprise monitors, workflows & Ops pipelines.",
    notes: "Classic workflow designer & trace viewer preserved.",
  },
  {
    route: "/organisation",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialSurfaceGate (Phase 08) around hierarchy tree and 8-step onboarding.",
    notes: "Org switch clears org-keyed main content cleanly with no cross-org data flash.",
  },
  {
    route: "/operations",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in IncidentSlot (Phase 13) for Enterprise incidents & handovers without merging Ops store.",
    notes: "Classic enterprise operations view preserved.",
  },
  {
    route: "/inventory",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in WorkspaceSurfaceSlot highlighting part identity, availability, linkage, source & SAP guard.",
    notes: "Selecting a model never triggers automatic SAP or supplier requests.",
  },
  {
    route: "/integrations",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialSurfaceGate (Phase 08) + Phase 16 server-side credential & terminal restrictions.",
    notes: "Addresses and credentials remain server-side; terminal excluded from voice intents.",
  },
  {
    route: "/intelligence",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in ForecastSlot (Phase 10) for defensible forecasts and confidence bands.",
    notes: "Classic intelligence & predictions view preserved.",
  },
  {
    route: "/administration",
    group: "enterprise",
    owner: "Shyam",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in WorkspaceSurfaceSlot prioritizing org, server-enforced effective role, membership & audit impact.",
    notes: "Client is never presented as authority for granted permissions; existing role IDs intact.",
  },
  {
    route: "/agent",
    group: "studio",
    owner: "Shared",
    previewSupport: "classic-studio-preserved",
    primaryTaskParity: true,
    disposition: "Original Studio Agent route preserved unchanged as first-class classic path.",
    notes: "Direct navigation kept via consolidated links and command palette.",
  },
  {
    route: "/machine",
    group: "studio",
    owner: "Shared",
    previewSupport: "classic-studio-preserved",
    primaryTaskParity: true,
    disposition: "Original Studio Machine route preserved unchanged as first-class classic path.",
    notes: "Distinct from Enterprise /machine-twin.",
  },
  {
    route: "/experience",
    group: "studio",
    owner: "Shared",
    previewSupport: "classic-studio-preserved",
    primaryTaskParity: true,
    disposition: "Original Studio Experience route preserved unchanged; preview-gated in knowledge.ts.",
    notes: "Distinct from Enterprise /experience-twin.",
  },
  {
    route: "/process",
    group: "studio",
    owner: "Shared",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Original Studio Process workspace preserved with opt-in framing; distinct from /process-twin.",
    notes: "Respects integrated-mode /api/handovers boundary.",
  },
  {
    route: "/ops",
    group: "operations",
    owner: "Operations",
    previewSupport: "classic-ops-preserved",
    primaryTaskParity: true,
    disposition: "Operations Attention Board preserved unchanged as first-class path.",
    notes: "Uses /v1/ops client with persona headers and scope generation.",
  },
  {
    route: "/ops/plant",
    group: "operations",
    owner: "Operations",
    previewSupport: "classic-ops-preserved",
    primaryTaskParity: true,
    disposition: "Operations Plant Board preserved unchanged.",
    notes: "No silent merge with Enterprise /factory.",
  },
  {
    route: "/ops/machines",
    group: "operations",
    owner: "Operations",
    previewSupport: "classic-ops-preserved",
    primaryTaskParity: true,
    disposition: "Operations Machines list preserved unchanged.",
    notes: "Distinct from Enterprise /machine-twin.",
  },
  {
    route: "/ops/machines/[id]",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in InspectionRegion (Phase 09) on MachineDesk; classic default OFF.",
    notes: "Preserves Operations machine detail & telemetry.",
  },
  {
    route: "/ops/connections",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialSurfaceGate (Phase 08); classic connections preserved.",
    notes: "Keeps Operations /v1/ops connection authority separate.",
  },
  {
    route: "/ops/connections/[id]",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialSurfaceGate (Phase 08); classic connection detail preserved.",
    notes: "Preserves deep-link and connection test controls.",
  },
  {
    route: "/ops/onboard",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialSurfaceGate (Phase 08); classic onboarding wizard preserved.",
    notes: "Preserves discovery and activation sequence.",
  },
  {
    route: "/ops/onboard/[connectionId]",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-frame-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in SpatialSurfaceGate (Phase 08); classic per-connection onboarding preserved.",
    notes: "Preserves connection-scoped onboarding state.",
  },
  {
    route: "/ops/pipelines",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in AutomationSlot (Phase 12) on PipelineBoard; classic default OFF.",
    notes: "Preserves two-person review and separate approve/activate.",
  },
  {
    route: "/ops/pipelines/[id]",
    group: "operations",
    owner: "Operations",
    previewSupport: "classic-ops-preserved",
    primaryTaskParity: true,
    disposition: "Operations Pipeline Editor preserved unchanged.",
    notes: "Direct link from AutomationOverview back to native editor.",
  },
  {
    route: "/ops/predictions",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in ForecastSlot (Phase 10) on PredictionsBoard; classic default OFF.",
    notes: "Preserves advisory prediction semantics.",
  },
  {
    route: "/incidents",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in IncidentSlot (Phase 13) on IncidentQueue; classic default OFF.",
    notes: "Preserves Operations incident records separate from Enterprise /operations.",
  },
  {
    route: "/incidents/[id]",
    group: "operations",
    owner: "Operations",
    previewSupport: "classic-ops-preserved",
    primaryTaskParity: true,
    disposition: "Operations Incident Detail preserved unchanged; preview-gated in incidents.ts.",
    notes: "Preserves technician-only closure and ERP ticket controls.",
  },
  {
    route: "/handover",
    group: "operations",
    owner: "Operations",
    previewSupport: "spatial-preview-mounted",
    primaryTaskParity: true,
    disposition: "Opt-in ShiftReplaySlot (Phase 15) on HandoverDesk; classic default OFF.",
    notes: "Preserves intentional shift acceptance and frozen handover snapshots.",
  },
  {
    route: "CommandPalette & WebTerminalDrawer",
    group: "shell-chrome",
    owner: "Shyam",
    previewSupport: "classic-boundary-preserved",
    primaryTaskParity: true,
    disposition: "Single EnterpriseShell instance preserved; palette shortcuts validate org scope; terminal blocked from voice.",
    notes: "No duplicate palette, terminal, or sidebar; Mod+K and Mod+` remain owned by EnterpriseProvider.",
  },
  {
    route: "error.tsx / global-error.tsx / not-found.tsx",
    group: "error-boundary",
    owner: "Shyam",
    previewSupport: "safe-classic-recovery",
    primaryTaskParity: true,
    disposition: "Safe return to classic (/?spatial=0) clearing kriyant.spatial.* session keys without re-triggering scene.",
    notes: "Preserves native error message and trace digest while never exposing stack traces.",
  },
] as const;

export const WORKSPACE_SURFACE_PATHS: Record<string, WorkspaceSurfaceKind> = {
  "/overview": "overview",
  "/administration": "administration",
  "/inventory": "inventory",
  "/process": "process",
  "/process-twin": "process-twin",
};

export function shouldMountWorkspaceSurface(
  pathname: string,
  preference: PreviewPreference,
): boolean {
  if (preference !== "preview") return false;
  return Object.prototype.hasOwnProperty.call(WORKSPACE_SURFACE_PATHS, pathname);
}

/* -------------------------------------------------------------------------- */
/* 1. Pre-auth boundary                                                        */
/* -------------------------------------------------------------------------- */

export const AUTH_BOUNDARY = {
  classicLoginOnlyBeforeAuth: true,
  privateAssetFetchesBeforeAuth: 0,
  registrationGatedByServerOptions: true,
  errorPrivacyPreserved: true,
  clearsOrgFlashOnSwitch: true,
  boundaryNote:
    "Sign-in and registration render inside SessionGate before EnterpriseShell mounts. Spatial preview stays inactive before auth and never fetches private org or asset data while signed out.",
} as const;

export interface AuthBoundaryInput {
  sessionAuthorized: boolean;
  loginRejected?: boolean;
  registrationAllowedByServer?: boolean;
  activeOrgId?: string | null;
  switchingOrg?: boolean;
}

export interface AuthBoundaryDecision {
  allowPrivateAssetFetch: boolean;
  allowSpatialPreview: boolean;
  showRegistration: boolean;
  showOrgData: boolean;
  userFacingMessage: string | null;
}

export function evaluateAuthBoundary(input: AuthBoundaryInput): AuthBoundaryDecision {
  if (!input.sessionAuthorized) {
    return {
      allowPrivateAssetFetch: false,
      allowSpatialPreview: false,
      showRegistration: Boolean(input.registrationAllowedByServer),
      showOrgData: false,
      userFacingMessage: input.loginRejected
        ? "Sign-in was rejected. Check your credentials and try again."
        : null,
    };
  }
  if (input.switchingOrg || !input.activeOrgId) {
    return {
      allowPrivateAssetFetch: false,
      allowSpatialPreview: false,
      showRegistration: false,
      showOrgData: false,
      userFacingMessage: input.switchingOrg
        ? "Switching organisation workspace. Previous organisation data has been cleared."
        : "Select or create an organisation to continue.",
    };
  }
  return {
    allowPrivateAssetFetch: true,
    allowSpatialPreview: true,
    showRegistration: false,
    showOrgData: true,
    userFacingMessage: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. Administration governance summary                                        */
/* -------------------------------------------------------------------------- */

export interface AdminRoleSummary {
  id: string;
  name: string;
  permissions: readonly string[];
  memberCount?: number;
}

export interface AdministrationSummaryInput {
  activeOrgId: string | null;
  activeOrgName: string | null;
  membershipPresent: boolean;
  roleId: string | null;
  effectivePermissions: readonly string[];
  roles: readonly AdminRoleSummary[];
  approvalPolicyCount: number;
  auditEntryCount: number;
}

export interface AdministrationSummary {
  orgLabel: string;
  membershipPresent: boolean;
  missingMembershipNotice: string | null;
  roleIdentifier: string;
  effectivePermissionCount: number;
  effectivePermissions: readonly string[];
  clientIsAuthority: false;
  authorityNotice: string;
  affectedRoleCount: number;
  affectedMemberCount: number;
  reviewConsequences: string;
  auditEntryCount: number;
}

export function buildAdministrationSummary(
  input: AdministrationSummaryInput,
): AdministrationSummary {
  const orgLabel = input.activeOrgName?.trim() || input.activeOrgId || "No active organisation";
  const affectedMemberCount = input.roles.reduce(
    (sum, role) => sum + (typeof role.memberCount === "number" && role.memberCount > 0 ? role.memberCount : 0),
    0,
  );
  const roleIdentifier = input.roleId?.trim() || "unassigned";

  return {
    orgLabel,
    membershipPresent: input.membershipPresent,
    missingMembershipNotice: input.membershipPresent
      ? null
      : "No active organisation membership was returned for this account. Restricted governance actions remain server-blocked until an organisation administrator grants membership.",
    roleIdentifier,
    effectivePermissionCount: input.effectivePermissions.length,
    effectivePermissions: [...input.effectivePermissions],
    clientIsAuthority: false,
    authorityNotice:
      "Displayed permissions reflect the last session snapshot only. The server enforces every role, membership, and approval gate on each request.",
    affectedRoleCount: input.roles.length,
    affectedMemberCount,
    reviewConsequences:
      input.approvalPolicyCount > 0
        ? `${input.approvalPolicyCount} approval ${input.approvalPolicyCount === 1 ? "policy" : "policies"} active: role or policy changes immediately affect pending workflow approvals and are recorded in the immutable audit log.`
        : "No custom approval policies loaded; default platform safety invariants and immutable audit logging still apply.",
    auditEntryCount: input.auditEntryCount,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. Inventory provenance & SAP selection guard                               */
/* -------------------------------------------------------------------------- */

export type InventoryInformationState =
  | "confirmed"
  | "draft"
  | "cached"
  | "simulated"
  | "unavailable";

export interface InventoryPartInput {
  id: string;
  sku: string;
  name: string;
  category?: string;
  quantityOnHand: number;
  minQuantity: number;
  linkedAssetId?: string | null;
  linkedAssetLabel?: string | null;
  sapMaterialNo?: string | null;
  updatedAt?: string | null;
  isDraft?: boolean;
  isSimulated?: boolean;
  isCached?: boolean;
}

export interface NormalizedInventoryItem {
  id: string;
  sku: string;
  name: string;
  availability: "in-stock" | "low-stock" | "out-of-stock" | "unavailable";
  quantityOnHand: number;
  minQuantity: number;
  equipmentLinkage: string;
  isLinkedToEquipment: boolean;
  timestampIso: string | null;
  sourceLabel: string;
  informationState: InventoryInformationState;
}

export interface InventoryOverviewModel {
  sourceMode: "LIVE" | "OFFLINE";
  informationState: InventoryInformationState;
  disconnectedNotice: string | null;
  totalParts: number;
  lowOrOutCount: number;
  linkedCount: number;
  items: NormalizedInventoryItem[];
  autoSapOnModelSelect: false;
  sapSelectionGuardNotice: string;
}

export function onModelSelectionInventoryGuard(): {
  autoSupplierRequest: false;
  autoSapRequest: false;
  requiresExplicitOperatorAction: true;
  reason: string;
} {
  return {
    autoSupplierRequest: false,
    autoSapRequest: false,
    requiresExplicitOperatorAction: true,
    reason:
      "Selecting a machine or 3D model never triggers an automatic SAP stock query or supplier procurement request. Operators must invoke stock checks or notifications explicitly.",
  };
}

export function normalizeInventoryOverview(
  parts: readonly InventoryPartInput[],
  sourceMode: "LIVE" | "OFFLINE",
  fetchedAtIso: string | null = null,
): InventoryOverviewModel {
  if (sourceMode === "OFFLINE") {
    const cachedItems: NormalizedInventoryItem[] = parts.map((p) => ({
      id: p.id,
      sku: p.sku,
      name: p.name,
      availability: "unavailable",
      quantityOnHand: p.quantityOnHand,
      minQuantity: p.minQuantity,
      equipmentLinkage: p.linkedAssetLabel || p.linkedAssetId || "Unlinked spare",
      isLinkedToEquipment: Boolean(p.linkedAssetId || p.linkedAssetLabel),
      timestampIso: p.updatedAt ?? fetchedAtIso,
      sourceLabel: "Disconnected warehouse feed (last cached snapshot)",
      informationState: parts.length > 0 ? "cached" : "unavailable",
    }));
    return {
      sourceMode,
      informationState: parts.length > 0 ? "cached" : "unavailable",
      disconnectedNotice:
        "Inventory service is disconnected (OFFLINE). Live warehouse counts and SAP S/4HANA stock cannot be confirmed right now.",
      totalParts: cachedItems.length,
      lowOrOutCount: 0,
      linkedCount: cachedItems.filter((i) => i.isLinkedToEquipment).length,
      items: cachedItems,
      autoSapOnModelSelect: false,
      sapSelectionGuardNotice: onModelSelectionInventoryGuard().reason,
    };
  }

  const items: NormalizedInventoryItem[] = parts.map((p) => {
    const state: InventoryInformationState = p.isSimulated
      ? "simulated"
      : p.isDraft
        ? "draft"
        : p.isCached
          ? "cached"
          : "confirmed";
    const availability =
      p.quantityOnHand <= 0
        ? "out-of-stock"
        : p.quantityOnHand <= p.minQuantity
          ? "low-stock"
          : "in-stock";
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      availability,
      quantityOnHand: p.quantityOnHand,
      minQuantity: p.minQuantity,
      equipmentLinkage: p.linkedAssetLabel || p.linkedAssetId || "Unlinked spare",
      isLinkedToEquipment: Boolean(p.linkedAssetId || p.linkedAssetLabel),
      timestampIso: p.updatedAt ?? fetchedAtIso,
      sourceLabel:
        state === "confirmed"
          ? "Enterprise warehouse record"
          : state === "draft"
            ? "Unconfirmed draft"
            : state === "simulated"
              ? "Simulated stock figure"
              : "Cached snapshot",
      informationState: state,
    };
  });

  return {
    sourceMode,
    informationState: items.length > 0 ? "confirmed" : "unavailable",
    disconnectedNotice: null,
    totalParts: items.length,
    lowOrOutCount: items.filter((i) => i.availability === "low-stock" || i.availability === "out-of-stock").length,
    linkedCount: items.filter((i) => i.isLinkedToEquipment).length,
    items,
    autoSapOnModelSelect: false,
    sapSelectionGuardNotice: onModelSelectionInventoryGuard().reason,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. Integrations security, terminal voice restriction & native error safety  */
/* -------------------------------------------------------------------------- */

export interface RawIntegrationConnection {
  id: string;
  name: string;
  protocol: string;
  status: "connected" | "degraded" | "offline" | "unknown";
  lastSuccessfulContactIso?: string | null;
  lastReadingIso?: string | null;
  capabilities?: readonly string[];
  /** Sensitive fields that must NEVER be surfaced in preview cards */
  endpointUrl?: string | null;
  ipAddress?: string | null;
  credentialToken?: string | null;
  password?: string | null;
}

export interface SafeIntegrationSummary {
  id: string;
  name: string;
  protocol: string;
  status: "connected" | "degraded" | "offline" | "unknown";
  lastSuccessfulContactIso: string | null;
  lastReadingIso: string | null;
  capabilities: readonly string[];
  credentialsServerSideOnly: true;
}

export function sanitizeIntegrationConnection(
  conn: RawIntegrationConnection,
): SafeIntegrationSummary {
  return {
    id: conn.id,
    name: conn.name,
    protocol: conn.protocol,
    status: conn.status,
    lastSuccessfulContactIso: conn.lastSuccessfulContactIso ?? null,
    lastReadingIso: conn.lastReadingIso ?? null,
    capabilities: conn.capabilities ? [...conn.capabilities] : [],
    credentialsServerSideOnly: true,
  };
}

export interface TerminalVoiceGateResult {
  allowed: false;
  reason: string;
}

/**
 * The WebTerminalDrawer is strictly excluded from the voice intent layer.
 * Only explicit authorized keyboard shortcuts (Mod+`) or UI controls may open it.
 */
export function isTerminalAllowedInVoiceIntent(_spokenOrParsedIntent: string): TerminalVoiceGateResult {
  return {
    allowed: false,
    reason:
      "Web terminal access is restricted from the voice intent layer. Use your authorized keyboard shortcut or toolbar control.",
  };
}

export interface SafeNativeError {
  message: string;
  traceId: string | null;
  stackStripped: boolean;
}

const STACK_LINE_RE = /^\s*(at\s+.+\(.+:\d+:\d+\)|at\s+https?:\/\/|Traceback \(most recent call last\)|File ".+", line \d+)/i;

export function sanitizeNativeError(
  rawMessage: string | null | undefined,
  traceId?: string | null,
): SafeNativeError {
  const input = (rawMessage ?? "").trim();
  if (!input) {
    return {
      message: "The workspace view could not finish loading. Your plant records remain intact.",
      traceId: traceId?.trim() || null,
      stackStripped: false,
    };
  }
  const lines = input.split(/\r?\n/);
  const kept: string[] = [];
  let stripped = false;
  for (const line of lines) {
    if (STACK_LINE_RE.test(line)) {
      stripped = true;
      continue;
    }
    kept.push(line.trim());
  }
  const cleanMessage = kept.filter(Boolean).join(" ").slice(0, 320);
  return {
    message: cleanMessage || "An unexpected error occurred while rendering this view.",
    traceId: traceId?.trim() || null,
    stackStripped: stripped,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. Command Palette scope validation & navigation consolidation              */
/* -------------------------------------------------------------------------- */

export interface PaletteShortcutCandidate {
  id: string;
  label: string;
  href: string;
  orgId?: string | null;
  requiredPermission?: string | null;
}

export interface PaletteScopeValidation {
  allowed: boolean;
  reason: string | null;
}

export function validatePaletteShortcut(
  shortcut: PaletteShortcutCandidate,
  activeOrgId: string | null,
  grantedPermissions: readonly string[],
): PaletteScopeValidation {
  if (shortcut.orgId && activeOrgId && shortcut.orgId !== activeOrgId) {
    return {
      allowed: false,
      reason: "Shortcut belongs to a different organisation and cannot open in the active scope.",
    };
  }
  if (shortcut.requiredPermission) {
    const hasWildcard = grantedPermissions.includes("*");
    if (!hasWildcard && !grantedPermissions.includes(shortcut.requiredPermission)) {
      return {
        allowed: false,
        reason: `Requires permission "${shortcut.requiredPermission}" (enforced server-side).`,
      };
    }
  }
  return { allowed: true, reason: null };
}

export const WORKSPACE_NAV_CONSOLIDATION = {
  singleRibbonOnly: true,
  noExtraSidebarBesideRibbon: true,
  compactMobileTopRow: true,
  accessibleMobileOverflow: true,
  preservesDirectLinksToStudioAndOps: true,
  directClassicLinks: [
    { label: "Enterprise Home", href: "/" },
    { label: "Factory Twin", href: "/factory" },
    { label: "Studio Agent", href: "/agent" },
    { label: "Studio Machine", href: "/machine" },
    { label: "Studio Experience", href: "/experience" },
    { label: "Studio Process", href: "/process" },
    { label: "Operations Attention", href: "/ops" },
    { label: "Operations Incidents", href: "/incidents" },
    { label: "Operations Handover", href: "/handover" },
  ] as const,
} as const;

/* -------------------------------------------------------------------------- */
/* 6. Safe Classic Recovery (404 / error / global-error)                       */
/* -------------------------------------------------------------------------- */

export function buildSafeClassicRecoveryUrl(currentPathname?: string | null): string {
  const path = currentPathname && currentPathname.startsWith("/") ? currentPathname : "/";
  const safePath = path === "/not-found" ? "/" : path;
  return `${safePath}?${SPATIAL_PARAM}=0`;
}

/**
 * Clears ONLY session keys under kriyant.spatial.* so a broken preview scene
 * is never re-triggered on recovery, while leaving org selection, auth, and
 * all domain records completely untouched.
 */
export function clearSpatialPreviewKeys(storage: KeyValueStore | null): {
  clearedKeys: string[];
  ok: boolean;
} {
  if (!storage) return { clearedKeys: [], ok: true };
  try {
    const keys: string[] = [];
    if (typeof storage.listKeys === "function") {
      keys.push(...storage.listKeys());
    } else if (typeof storage.length === "number" && typeof storage.key === "function") {
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k) keys.push(k);
      }
    }
    const spatialKeys = keys.filter((k) => k.startsWith(SPATIAL_STORAGE_PREFIX));
    for (const key of spatialKeys) {
      storage.removeItem(key);
    }
    return { clearedKeys: spatialKeys, ok: true };
  } catch {
    return { clearedKeys: [], ok: false };
  }
}

/* -------------------------------------------------------------------------- */
/* 7. Long translated label safety                                             */
/* -------------------------------------------------------------------------- */

export interface FormattedSurfaceLabel {
  displayText: string;
  fullText: string;
  truncated: boolean;
  wrapSafe: true;
}

export function formatSurfaceLabel(label: string, maxChars = 48): FormattedSurfaceLabel {
  const fullText = label.trim();
  if (fullText.length <= maxChars) {
    return { displayText: fullText, fullText, truncated: false, wrapSafe: true };
  }
  const sliceLen = Math.max(8, maxChars - 1);
  return {
    displayText: `${fullText.slice(0, sliceLen).trimEnd()}…`,
    fullText,
    truncated: true,
    wrapSafe: true,
  };
}
