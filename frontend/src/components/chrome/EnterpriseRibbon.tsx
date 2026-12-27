"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  AudioLines,
  BookOpen,
  Bot,
  Box,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Cpu,
  Factory,
  Gauge,
  GitBranch,
  Globe2,
  Home,
  Layers,
  Mic,
  Moon,
  Package,
  PlugZap,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Upload,
  Wrench,
  Zap,
} from "lucide-react";
import { DEV_ROLES, type DevRoleId, type LanguageCode, SUPPORTED_LANGUAGES } from "@/lib/enterpriseApi";
import { useEnterprise } from "./EnterpriseProvider";

export interface RibbonTab {
  id: string;
  label: string;
  href: string;
  matchPrefixes?: string[];
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  groups: Array<{
    label: string;
    items: Array<{
      label: string;
      href?: string;
      action?: "command" | "terminal" | "refresh" | "voice";
      icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
      accent?: boolean;
    }>;
  }>;
}

export const ENTERPRISE_TABS: RibbonTab[] = [
  {
    id: "home",
    label: "Home",
    href: "/",
    icon: Home,
    groups: [
      {
        label: "Command",
        items: [
          { label: "Executive View", href: "/", icon: Activity },
          { label: "Voice Command", action: "voice", icon: Mic, accent: true },
          { label: "Command Palette", action: "command", icon: Search },
        ],
      },
      {
        label: "Quick Jump",
        items: [
          { label: "3D Factory", href: "/factory", icon: Box },
          { label: "Agent Studio", href: "/agent-studio", icon: Bot },
          { label: "Intelligence", href: "/intelligence", icon: Sparkles },
        ],
      },
      {
        label: "Runtime",
        items: [
          { label: "Open Terminal", action: "terminal", icon: Terminal },
          { label: "Sync Status", action: "refresh", icon: RefreshCw },
        ],
      },
    ],
  },
  {
    id: "organisation",
    label: "Organisation",
    href: "/organisation",
    icon: Building2,
    groups: [
      {
        label: "Structure",
        items: [
          { label: "Hierarchy Tree", href: "/organisation#hierarchy", icon: Layers },
          { label: "8-Step Onboarding", href: "/organisation#onboarding", icon: Sparkles, accent: true },
        ],
      },
      {
        label: "Governance",
        items: [
          { label: "Role Templates", href: "/administration#roles", icon: ShieldCheck },
          { label: "Process Shifts", href: "/process-twin", icon: CalendarClock },
        ],
      },
    ],
  },
  {
    id: "factory",
    label: "Factory",
    href: "/factory",
    icon: Factory,
    groups: [
      {
        label: "Topology",
        items: [
          { label: "3D Floor View", href: "/factory", icon: Box, accent: true },
          { label: "Knowledge Graph", href: "/factory#graph", icon: GitBranch },
        ],
      },
      {
        label: "Inspection",
        items: [
          { label: "Machine Fleet", href: "/machine-twin", icon: Cpu },
          { label: "Blast Radius", href: "/intelligence#blast-radius", icon: Radar },
        ],
      },
    ],
  },
  {
    id: "machine-twin",
    label: "Machine Twin",
    href: "/machine-twin",
    matchPrefixes: ["/machine"],
    icon: Cpu,
    groups: [
      {
        label: "Diagnostics",
        items: [
          { label: "Health & RUL", href: "/machine-twin", icon: Gauge, accent: true },
          { label: "Drift Workbench", href: "/intelligence", icon: Activity },
        ],
      },
      {
        label: "Sources",
        items: [
          { label: "Connectors", href: "/integrations", icon: PlugZap },
          { label: "Spares Link", href: "/inventory", icon: Package },
        ],
      },
    ],
  },
  {
    id: "experience-twin",
    label: "Experience Twin",
    href: "/experience-twin",
    matchPrefixes: ["/experience"],
    icon: BookOpen,
    groups: [
      {
        label: "Memory",
        items: [
          { label: "Lessons Library", href: "/experience-twin", icon: BookOpen, accent: true },
          { label: "Upload SOP / Manual", href: "/experience-twin#upload", icon: Upload },
        ],
      },
      {
        label: "Multilingual",
        items: [
          { label: "10-Lang Translate", href: "/experience-twin#translate", icon: Globe2 },
          { label: "Shift Handover", href: "/operations", icon: AudioLines },
        ],
      },
    ],
  },
  {
    id: "process-twin",
    label: "Process Twin",
    href: "/process-twin",
    matchPrefixes: ["/process"],
    icon: CalendarClock,
    groups: [
      {
        label: "Operations",
        items: [
          { label: "Shift Calendars", href: "/process-twin", icon: CalendarClock, accent: true },
          { label: "Production Orders", href: "/process-twin#orders", icon: Layers },
        ],
      },
      {
        label: "Coordination",
        items: [
          { label: "Active Workflows", href: "/agent-studio", icon: GitBranch },
          { label: "Organisation", href: "/organisation", icon: Building2 },
        ],
      },
    ],
  },
  {
    id: "agent-studio",
    label: "Agent Studio",
    href: "/agent-studio",
    matchPrefixes: ["/agent"],
    icon: Bot,
    groups: [
      {
        label: "Authoring",
        items: [
          { label: "Voice Compiler", href: "/agent-studio", icon: Mic, accent: true },
          { label: "Workflow DAG", href: "/agent-studio#designer", icon: GitBranch },
        ],
      },
      {
        label: "Verification",
        items: [
          { label: "Replay Sandbox", href: "/agent-studio#simulation", icon: Zap },
          { label: "15-Agent Traces", href: "/agent-studio#traces", icon: Activity },
        ],
      },
    ],
  },
  {
    id: "integrations",
    label: "Integrations",
    href: "/integrations",
    matchPrefixes: ["/ops/connections"],
    icon: PlugZap,
    groups: [
      {
        label: "Edge",
        items: [
          { label: "Gateway Fleet", href: "/integrations#gateways", icon: Cpu, accent: true },
          { label: "Offline WAL Buffer", href: "/integrations#buffer", icon: Layers },
        ],
      },
      {
        label: "Protocols",
        items: [
          { label: "10-Protocol Hub", href: "/integrations#connectors", icon: PlugZap },
          { label: "Signal Mapping", href: "/integrations#signals", icon: GitBranch },
        ],
      },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    href: "/operations",
    matchPrefixes: ["/incidents", "/handover", "/ops"],
    icon: Wrench,
    groups: [
      {
        label: "Command",
        items: [
          { label: "Incidents", href: "/operations", icon: Wrench, accent: true },
          { label: "Spoken Handover", href: "/operations#handover", icon: AudioLines },
        ],
      },
      {
        label: "Escalation",
        items: [
          { label: "Spare Readiness", href: "/inventory", icon: Package },
          { label: "Impact Analysis", href: "/intelligence#blast-radius", icon: Radar },
        ],
      },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    href: "/inventory",
    icon: Package,
    groups: [
      {
        label: "Materials",
        items: [
          { label: "Spare Parts Stock", href: "/inventory", icon: Package, accent: true },
          { label: "SAP OData Sync", href: "/integrations#connectors", icon: RefreshCw },
        ],
      },
      {
        label: "Links",
        items: [
          { label: "Asset Mapping", href: "/factory#graph", icon: GitBranch },
          { label: "Open Incidents", href: "/operations", icon: Wrench },
        ],
      },
    ],
  },
  {
    id: "intelligence",
    label: "Intelligence",
    href: "/intelligence",
    icon: Sparkles,
    groups: [
      {
        label: "Predictive",
        items: [
          { label: "Fleet RUL Ranks", href: "/intelligence", icon: Gauge, accent: true },
          { label: "Drift Workbench", href: "/intelligence#drift", icon: Activity },
        ],
      },
      {
        label: "Simulation",
        items: [
          { label: "What-If Blast Radius", href: "/intelligence#blast-radius", icon: Radar },
          { label: "Industry Adaptation", href: "/intelligence#adapt", icon: Bot },
        ],
      },
    ],
  },
  {
    id: "administration",
    label: "Administration",
    href: "/administration",
    icon: ShieldCheck,
    groups: [
      {
        label: "Access",
        items: [
          { label: "Role Matrix", href: "/administration#roles", icon: ShieldCheck, accent: true },
          { label: "Approval Policies", href: "/administration#policies", icon: Layers },
        ],
      },
      {
        label: "Assurance",
        items: [
          { label: "Safety Invariants", href: "/administration#invariants", icon: Cpu },
          { label: "Audit Trail", href: "/administration#audit", icon: BookOpen },
        ],
      },
    ],
  },
];

function isTabActive(pathname: string, tab: RibbonTab): boolean {
  if (tab.href === "/") return pathname === "/";
  if (pathname === tab.href || pathname.startsWith(`${tab.href}/`)) return true;
  if (tab.matchPrefixes) {
    return tab.matchPrefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }
  return false;
}

export function EnterpriseRibbon() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const {
    theme,
    toggleTheme,
    language,
    setLanguage,
    orgId,
    selectOrg,
    orgs,
    devRole,
    setDevRole,
    session,
    apiOffline,
    onboardingRequired,
    status,
    ribbonCollapsed,
    toggleRibbon,
    setCommandOpen,
    terminalOpen,
    toggleTerminal,
    refreshSession,
  } = useEnterprise();

  const activeTab = ENTERPRISE_TABS.find((t) => isTabActive(pathname, t)) ?? ENTERPRISE_TABS[0];

  function handleStripAction(action: "command" | "terminal" | "refresh" | "voice") {
    if (action === "command") setCommandOpen(true);
    else if (action === "terminal") toggleTerminal();
    else if (action === "refresh") refreshSession();
    else if (action === "voice") {
      if (pathname === "/") {
        document.getElementById("quick-voice-input")?.focus();
      } else {
        router.push("/agent-studio");
      }
    }
  }

  return (
    <header className="ent-chrome" role="banner">
      {/* Top Carbon Utility Bar */}
      <div className="ent-titlebar">
        <Link href="/" className="ent-brand" aria-label="Kriyant Enterprise Home">
          <span className="ent-brand-mark" aria-hidden="true">
            <AudioLines size={14} strokeWidth={2.2} />
          </span>
          <span>Kriyant</span>
          <span className="ent-brand-sub">Industrial Intelligence OS</span>
        </Link>

        {/* Org / Site Switcher or Honest Setup Required CTA */}
        {orgs.length > 0 ? (
          <label className="ent-site-pill" title="Active Organisation">
            <Building2 size={12} />
            <select
              aria-label="Active organisation"
              value={orgId}
              onChange={(e) => selectOrg(e.target.value)}
            >
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        ) : apiOffline ? (
          <span className="ent-site-pill" style={{ borderColor: "rgba(224,108,108,0.45)", color: "#ff9d9d" }}>
            <Building2 size={12} />
            <span>API Offline</span>
          </span>
        ) : (
          <Link
            href="/organisation?mode=onboarding"
            className="ent-site-pill"
            style={{ borderColor: "rgba(255,149,98,0.5)", color: "#ffb18b", textDecoration: "none" }}
          >
            <Sparkles size={12} />
            <span>Setup Required</span>
          </Link>
        )}

        {/* Live Service Dots */}
        <div className="ent-titlebar-status" aria-label="Subsystem health">
          <span className="ent-status-dot" data-state={status.edge} title="Edge Gateway Telemetry">
            <i />
            EDGE
          </span>
          <span className="ent-status-dot" data-state={status.ai} title="Isolated Agent Service">
            <i />
            AI
          </span>
          <span className="ent-status-dot" data-state={status.sap} title="SAP S/4HANA OData">
            <i />
            SAP
          </span>
        </div>

        {/* Right Controls */}
        <div className="ent-titlebar-actions">
          <button
            type="button"
            className="ent-tb-btn cmdk"
            onClick={() => setCommandOpen(true)}
            aria-label="Open command palette"
          >
            <span className="ent-row" style={{ gap: 6, flexWrap: "nowrap" }}>
              <Search size={12} />
              <span className="ent-cmdk-text">Search or jump…</span>
            </span>
            <span className="ent-kbd">Ctrl K</span>
          </button>

          <button
            type="button"
            className="ent-tb-btn"
            onClick={() => router.push("/agent-studio")}
            title="Quick Voice Command Studio"
            aria-label="Quick Voice Command"
          >
            <Mic size={13} />
          </button>

          {/* Language Selector (10 Indian languages + English) */}
          <label className="ent-tb-select-wrap" title="Interface & Voice Language">
            <Globe2 size={12} />
            <select
              aria-label="Select language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label} ({l.native})
                </option>
              ))}
            </select>
          </label>

          {/* Local Dev Role Switcher */}
          <label className="ent-tb-select-wrap" title="Active Role (Local Dev Mode)">
            <ShieldCheck size={12} />
            <select
              aria-label="Switch active role"
              value={devRole}
              onChange={(e) => setDevRole(e.target.value as DevRoleId)}
            >
              {DEV_ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          {/* Web Terminal Toggle */}
          <button
            type="button"
            className="ent-tb-btn"
            data-active={terminalOpen}
            onClick={toggleTerminal}
            title="Toggle Interactive Terminal (Ctrl+`)"
            aria-label="Toggle interactive terminal"
          >
            <Terminal size={13} />
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            className="ent-tb-btn"
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            aria-label="Toggle color theme"
          >
            {theme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
          </button>
        </div>
      </div>

      {/* 12-Tab Monochromatic PowerPoint-Style Ribbon Bar */}
      <nav className="ent-tabs-bar" aria-label="Enterprise modules">
        <div className="ent-tabs-list">
          {ENTERPRISE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tab.id === activeTab.id;
            return (
              <Link
                key={tab.id}
                href={tab.href}
                className="ent-tab"
                aria-current={active ? "page" : undefined}
              >
                <Icon size={13} strokeWidth={active ? 2.1 : 1.7} />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </div>
        <button
          type="button"
          className="ent-tab-collapse"
          onClick={toggleRibbon}
          title={ribbonCollapsed ? "Expand command ribbon" : "Collapse command ribbon"}
          aria-label={ribbonCollapsed ? "Expand command ribbon" : "Collapse command ribbon"}
        >
          {ribbonCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </nav>

      {/* Contextual Command Strip */}
      {!ribbonCollapsed && (
        <div className="ent-strip" role="toolbar" aria-label={`${activeTab.label} commands`}>
          {activeTab.groups.map((group) => (
            <div key={group.label} className="ent-strip-group">
              <div className="ent-strip-items">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  if (item.href) {
                    return (
                      <Link
                        key={item.label}
                        href={item.href}
                        className={`ent-strip-btn${item.accent ? " accent" : ""}`}
                      >
                        <Icon size={13} strokeWidth={1.8} />
                        <span>{item.label}</span>
                      </Link>
                    );
                  }
                  return (
                    <button
                      key={item.label}
                      type="button"
                      className={`ent-strip-btn${item.accent ? " accent" : ""}`}
                      onClick={() => item.action && handleStripAction(item.action)}
                    >
                      <Icon size={13} strokeWidth={1.8} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <span className="ent-strip-label">{group.label}</span>
            </div>
          ))}
          <div className="ent-strip-meta">
            <span className={`ent-badge ${apiOffline ? "crit" : onboardingRequired ? "warn" : "ok"}`}>
              {apiOffline ? "API OFFLINE" : onboardingRequired ? "SETUP REQUIRED" : "LIVE API"}
            </span>
            <span>{session?.mode === "enterprise" ? "ENTERPRISE RBAC" : "LOCAL DEV"}</span>
          </div>
        </div>
      )}
    </header>
  );
}
