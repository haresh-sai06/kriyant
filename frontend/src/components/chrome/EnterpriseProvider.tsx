"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  ACTIVE_ORG_STORAGE_KEY,
  DEV_ROLE_STORAGE_KEY,
  type DevRoleId,
  type LanguageCode,
  type OrganisationRecord,
  type SessionInfo,
  dispatchOrgChanged,
  enterpriseApi,
  getStoredOrgId,
  getStoredRole,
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
  selectOrg: (id: string) => void;
  orgs: OrganisationRecord[];
  activeOrg: OrganisationRecord | null;
  devRole: DevRoleId;
  setDevRole: (role: DevRoleId) => void;
  session: SessionInfo | null;
  apiOffline: boolean;
  apiError: string | null;
  onboardingRequired: boolean;
  loadingSession: boolean;
  status: SystemStatus;
  ribbonCollapsed: boolean;
  setRibbonCollapsed: (v: boolean) => void;
  toggleRibbon: () => void;
  commandOpen: boolean;
  setCommandOpen: (v: boolean) => void;
  terminalOpen: boolean;
  setTerminalOpen: (v: boolean) => void;
  toggleTerminal: () => void;
  refreshSession: (overrideOrgId?: string) => Promise<void>;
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
  const [orgId, setOrgIdState] = useState<string>("");
  const [orgs, setOrgs] = useState<OrganisationRecord[]>([]);
  const [devRole, setDevRoleState] = useState<DevRoleId>("org_admin");
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [apiOffline, setApiOffline] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [loadingSession, setLoadingSession] = useState<boolean>(true);
  const [ribbonCollapsed, setRibbonCollapsed] = useState<boolean>(false);
  const [commandOpen, setCommandOpen] = useState<boolean>(false);
  const [terminalOpen, setTerminalOpen] = useState<boolean>(false);
  const [hydrated, setHydrated] = useState<boolean>(false);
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
      const savedOrg = getStoredOrgId();
      if (savedOrg) setOrgIdState(savedOrg);
      setDevRoleState(getStoredRole());
      const savedRibbon = window.localStorage.getItem("kriyant-ribbon-collapsed");
      if (savedRibbon === "1") setRibbonCollapsed(true);
    } catch {
      // ignore storage failures
    } finally {
      setHydrated(true);
    }
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    if (typeof document !== "undefined") {
      const root = document.documentElement;
      root.classList.add("theme-switching");
      root.dataset.theme = next;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          root.classList.remove("theme-switching");
        });
      });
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

  const selectOrg = useCallback(
    (id: string) => {
      setOrgIdState(id);
      try {
        if (id) window.localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, id);
        else window.localStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
      } catch {
        // ignore
      }
      dispatchOrgChanged(id, getStoredRole());
    },
    []
  );

  const setDevRole = useCallback(
    (role: DevRoleId) => {
      setDevRoleState(role);
      try {
        window.localStorage.setItem(DEV_ROLE_STORAGE_KEY, role);
      } catch {
        // ignore
      }
      dispatchOrgChanged(getStoredOrgId(), role);
    },
    []
  );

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

  const refreshSession = useCallback(
    async (overrideOrgId?: string) => {
      const requestedOrg = overrideOrgId !== undefined ? overrideOrgId : getStoredOrgId();
      const requestedRole = getStoredRole();
      setLoadingSession(true);
      const [sessRes, orgRes] = await Promise.all([
        enterpriseApi.getSession(requestedOrg, requestedRole),
        enterpriseApi.getOrgs(),
      ]);

      const offline = sessRes.offline || orgRes.offline;
      setApiOffline(offline);
      setApiError(sessRes.error ?? orgRes.error ?? null);

      if (offline) {
        setSession(null);
        setOrgs([]);
        setStatus({
          coreApi: "offline",
          edge: "offline",
          ai: "offline",
          sap: "offline",
        });
        setLoadingSession(false);
        return;
      }

      const liveOrgs = orgRes.data;
      setOrgs(liveOrgs);
      setSession(sessRes.data);

      // Reconcile stored org id strictly against real backend orgs
      let resolvedOrgId = requestedOrg;
      if (liveOrgs.length === 0) {
        resolvedOrgId = "";
        try {
          window.localStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
        } catch {
          // ignore
        }
      } else if (!resolvedOrgId || !liveOrgs.some((o) => o.id === resolvedOrgId)) {
        resolvedOrgId = liveOrgs[0].id;
        try {
          window.localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, resolvedOrgId);
        } catch {
          // ignore
        }
      }
      setOrgIdState(resolvedOrgId);

      const svc = sessRes.data?.services;
      setStatus({
        coreApi: "ok",
        edge: svc?.edge_gateway === "offline" ? "offline" : "ok",
        ai: svc?.agent_service === "offline" ? "offline" : "ok",
        sap: svc?.sap_sandbox === true || svc?.sap_odata === "ok" ? "ok" : "warn",
      });
      setLoadingSession(false);
    },
    []
  );

  useEffect(() => {
    if (!hydrated) return;
    refreshSession();
  }, [hydrated, refreshSession]);

  // Re-fetch session whenever role or active org is changed anywhere
  useEffect(() => {
    function onOrgChanged(e: Event) {
      const detail = (e as CustomEvent<{ orgId?: string; role?: string }>).detail;
      if (detail?.role && detail.role !== devRole) {
        setDevRoleState(detail.role as DevRoleId);
      }
      if (detail?.orgId !== undefined && detail.orgId !== orgId) {
        setOrgIdState(detail.orgId);
      }
      refreshSession(detail?.orgId);
    }
    window.addEventListener("kriyant-org-changed", onOrgChanged);
    return () => window.removeEventListener("kriyant-org-changed", onOrgChanged);
  }, [devRole, orgId, refreshSession]);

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

  useEffect(()=>{
    if(!session) return;
    const verify=()=>{ if(document.visibilityState==="visible") void enterpriseApi.getSession(orgId,devRole); };
    const timer=window.setInterval(verify,60000);
    document.addEventListener("visibilitychange",verify);
    return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",verify);};
  },[session,orgId,devRole]);

  const activeOrg = orgs.find((o) => o.id === orgId) ?? orgs[0] ?? null;
  const onboardingRequired =
    hydrated && !loadingSession && !apiOffline && (session?.onboarding_required === true || orgs.length === 0);

  return (
    <EnterpriseContext.Provider
      value={{
        theme,
        setTheme,
        toggleTheme,
        language,
        setLanguage,
        orgId,
        selectOrg,
        orgs,
        activeOrg,
        devRole,
        setDevRole,
        session,
        apiOffline,
        apiError,
        onboardingRequired,
        loadingSession,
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
