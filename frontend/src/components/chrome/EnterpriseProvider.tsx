"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  DEMO_ORGS,
  type DevRoleId,
  type LanguageCode,
  type OrganisationRecord,
  type SessionInfo,
  enterpriseApi,
} from "@/lib/enterpriseApi";

export type ThemeMode = "light" | "dark";

export interface SystemStatus {
  coreApi: "ok" | "warn" | "offline";
  edge: "ok" | "warn" | "offline";
  ai: "ok" | "warn" | "offline";
  sap: "ok" | "warn" | "offline";
}

interface EnterpriseContextValue {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  orgId: string;
  setOrgId: (id: string) => void;
  orgs: OrganisationRecord[];
  activeOrg: OrganisationRecord;
  devRole: DevRoleId;
  setDevRole: (role: DevRoleId) => void;
  session: SessionInfo | null;
  apiSource: "live" | "demo";
  status: SystemStatus;
  ribbonCollapsed: boolean;
  setRibbonCollapsed: (v: boolean) => void;
  toggleRibbon: () => void;
  commandOpen: boolean;
  setCommandOpen: (v: boolean) => void;
  terminalOpen: boolean;
  setTerminalOpen: (v: boolean) => void;
  toggleTerminal: () => void;
  refreshSession: () => Promise<void>;
}

const EnterpriseContext = createContext<EnterpriseContextValue | null>(null);

export function useEnterprise(): EnterpriseContextValue {
  const ctx = useContext(EnterpriseContext);
  if (!ctx) {
    throw new Error("useEnterprise must be used inside <EnterpriseProvider>");
  }
  return ctx;
}

export function EnterpriseProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("light");
  const [language, setLanguageState] = useState<LanguageCode>("en-IN");
  const [orgId, setOrgIdState] = useState<string>("org-chennai-auto");
  const [orgs, setOrgs] = useState<OrganisationRecord[]>(DEMO_ORGS);
  const [devRole, setDevRoleState] = useState<DevRoleId>("org_admin");
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [apiSource, setApiSource] = useState<"live" | "demo">("demo");
  const [ribbonCollapsed, setRibbonCollapsed] = useState<boolean>(false);
  const [commandOpen, setCommandOpen] = useState<boolean>(false);
  const [terminalOpen, setTerminalOpen] = useState<boolean>(false);
  const [status, setStatus] = useState<SystemStatus>({
    coreApi: "warn",
    edge: "warn",
    ai: "warn",
    sap: "warn",
  });

  // Hydrate persisted client preferences
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem("kriyant-theme");
      if (savedTheme === "dark" || savedTheme === "light") {
        setThemeState(savedTheme);
        document.documentElement.dataset.theme = savedTheme;
      } else {
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        const initial: ThemeMode = prefersDark ? "dark" : "light";
        setThemeState(initial);
        document.documentElement.dataset.theme = initial;
      }
      const savedLang = window.localStorage.getItem("kriyant-lang") as LanguageCode | null;
      if (savedLang) setLanguageState(savedLang);
      const savedOrg = window.localStorage.getItem("kriyant-org-id");
      if (savedOrg) setOrgIdState(savedOrg);
      const savedRole = window.localStorage.getItem("kriyant-dev-role") as DevRoleId | null;
      if (savedRole) setDevRoleState(savedRole);
      const savedRibbon = window.localStorage.getItem("kriyant-ribbon-collapsed");
      if (savedRibbon === "1") setRibbonCollapsed(true);
    } catch {
      // ignore storage failures
    }
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = next;
    }
    try {
      window.localStorage.setItem("kriyant-theme", next);
    } catch {
      // ignore
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  const setLanguage = useCallback((lang: LanguageCode) => {
    setLanguageState(lang);
    try {
      window.localStorage.setItem("kriyant-lang", lang);
    } catch {
      // ignore
    }
  }, []);

  const setOrgId = useCallback((id: string) => {
    setOrgIdState(id);
    try {
      window.localStorage.setItem("kriyant-org-id", id);
    } catch {
      // ignore
    }
  }, []);

  const setDevRole = useCallback((role: DevRoleId) => {
    setDevRoleState(role);
    try {
      window.localStorage.setItem("kriyant-dev-role", role);
    } catch {
      // ignore
    }
  }, []);

  const toggleRibbon = useCallback(() => {
    setRibbonCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("kriyant-ribbon-collapsed", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleTerminal = useCallback(() => {
    setTerminalOpen((prev) => !prev);
  }, []);

  const refreshSession = useCallback(async () => {
    const [sessRes, orgRes] = await Promise.all([
      enterpriseApi.getSession(orgId, devRole),
      enterpriseApi.getOrgs(),
    ]);
    setSession(sessRes.data);
    setApiSource(sessRes.source);
    if (orgRes.data.length > 0) setOrgs(orgRes.data);

    if (sessRes.source === "live") {
      const svc = sessRes.data.services;
      setStatus({
        coreApi: "ok",
        edge: svc?.edge_gateway ?? "ok",
        ai: svc?.agent_service ?? "ok",
        sap: svc?.sap_odata ?? "ok",
      });
    } else {
      setStatus({
        coreApi: "offline",
        edge: "warn",
        ai: "warn",
        sap: "warn",
      });
    }
  }, [orgId, devRole]);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  // Global keyboard shortcuts: Ctrl+K (palette), Ctrl+` (terminal)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((open) => !open);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "`") {
        e.preventDefault();
        setTerminalOpen((open) => !open);
      } else if (e.key === "Escape" && commandOpen) {
        setCommandOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandOpen]);

  const activeOrg = orgs.find((o) => o.id === orgId) ?? orgs[0] ?? DEMO_ORGS[0];

  return (
    <EnterpriseContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        language,
        setLanguage,
        orgId,
        setOrgId,
        orgs,
        activeOrg,
        devRole,
        setDevRole,
        session,
        apiSource,
        status,
        ribbonCollapsed,
        setRibbonCollapsed,
        toggleRibbon,
        commandOpen,
        setCommandOpen,
        terminalOpen,
        setTerminalOpen,
        toggleTerminal,
        refreshSession,
      }}
    >
      {children}
    </EnterpriseContext.Provider>
  );
}
