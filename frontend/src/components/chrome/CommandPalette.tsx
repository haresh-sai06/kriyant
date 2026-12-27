"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Globe2,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  Terminal,
  Zap,
} from "lucide-react";
import {
  DEV_ROLES,
  SUPPORTED_LANGUAGES,
  enterpriseApi,
} from "@/lib/enterpriseApi";
import { ENTERPRISE_TABS } from "./EnterpriseRibbon";
import { useEnterprise } from "./EnterpriseProvider";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  sub: string;
  keywords: string;
  icon: React.ComponentType<{ size?: number }>;
  run: () => void | Promise<void>;
}

export function CommandPalette() {
  const router = useRouter();
  const {
    commandOpen,
    setCommandOpen,
    theme,
    toggleTheme,
    setLanguage,
    setDevRole,
    setTerminalOpen,
    refreshSession,
  } = useEnterprise();

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandOpen) {
      setQuery("");
      setActiveIdx(0);
      setFeedback(null);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const close = () => setCommandOpen(false);
    const navItems: PaletteItem[] = ENTERPRISE_TABS.map((t, i) => ({
      id: `nav-${t.id}`,
      group: "Navigate (12 Modules)",
      label: t.label,
      sub: `${String(i + 1).padStart(2, "0")} · ${t.href}`,
      keywords: `go open tab ${t.label} ${t.href}`,
      icon: t.icon,
      run: () => {
        close();
        router.push(t.href);
      },
    }));

    const actionItems: PaletteItem[] = [
      {
        id: "act-term",
        group: "Actions",
        label: "Open Interactive Web Terminal",
        sub: "Ctrl+`",
        keywords: "terminal shell cli powershell bash ops",
        icon: Terminal,
        run: () => {
          close();
          setTerminalOpen(true);
        },
      },
      {
        id: "act-theme",
        group: "Actions",
        label: `Switch to ${theme === "dark" ? "Light" : "Dark"} Theme`,
        sub: theme === "dark" ? "Alabaster" : "Obsidian",
        keywords: "theme dark light appearance mode",
        icon: theme === "dark" ? Sun : Moon,
        run: () => {
          toggleTheme();
          close();
        },
      },
      {
        id: "act-fault-bearing",
        group: "Simulator",
        label: "Inject Fault: M-12 Bearing Drift",
        sub: "POST simulator/control",
        keywords: "simulator inject bearing drift fault m-12",
        icon: Zap,
        run: async () => {
          try {
            await enterpriseApi.simulatorControl({
              action: "inject",
              asset_id: "M-12",
              fault: "bearing_drift",
            });
            setFeedback("Injected bearing_drift on M-12.");
          } catch {
            setFeedback("Simulator offline — start run_enterprise.py to trigger live fault.");
          }
          setTimeout(close, 900);
        },
      },
      {
        id: "act-fault-reset",
        group: "Simulator",
        label: "Clear All Simulator Faults",
        sub: "Reset nominal",
        keywords: "simulator clear reset nominal",
        icon: Zap,
        run: async () => {
          try {
            await enterpriseApi.simulatorControl({ action: "clear" });
            setFeedback("Cleared simulator faults.");
          } catch {
            setFeedback("Simulator offline.");
          }
          setTimeout(close, 900);
        },
      },
    ];

    const roleItems: PaletteItem[] = DEV_ROLES.map((r) => ({
      id: `role-${r.id}`,
      group: "Switch Role (Local Dev)",
      label: `Role: ${r.label}`,
      sub: r.scope,
      keywords: `role switch rbac ${r.id} ${r.label}`,
      icon: ShieldCheck,
      run: () => {
        setDevRole(r.id);
        refreshSession();
        close();
      },
    }));

    const langItems: PaletteItem[] = SUPPORTED_LANGUAGES.map((l) => ({
      id: `lang-${l.code}`,
      group: "Language",
      label: `${l.label} (${l.native})`,
      sub: l.code,
      keywords: `language voice sarvam ${l.label} ${l.native} ${l.code}`,
      icon: Globe2,
      run: () => {
        setLanguage(l.code);
        close();
      },
    }));

    return [...navItems, ...actionItems, ...roleItems, ...langItems];
  }, [router, setCommandOpen, setTerminalOpen, theme, toggleTheme, setDevRole, setLanguage, refreshSession]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 22);
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.sub.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!commandOpen) return null;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && filtered[activeIdx]) {
      e.preventDefault();
      filtered[activeIdx].run();
    } else if (e.key === "Escape") {
      setCommandOpen(false);
    }
  }

  let lastGroup = "";

  return (
    <div
      className="ent-cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCommandOpen(false);
      }}
    >
      <div className="ent-cmdk-dialog" onKeyDown={onKeyDown}>
        <div className="ent-cmdk-search">
          <Search size={16} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a module, switch role or language, inject fault, open terminal…"
            aria-label="Command search"
          />
          <span className="ent-kbd" style={{ color: "var(--muted)", borderColor: "var(--rule)" }}>
            ESC
          </span>
        </div>

        {feedback && (
          <div className="ent-notice accent" style={{ borderRadius: 0, borderLeft: 0, borderRight: 0 }}>
            {feedback}
          </div>
        )}

        <div className="ent-cmdk-list">
          {filtered.length === 0 ? (
            <div style={{ padding: "28px 16px", textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
              No matching commands for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              const Icon = item.icon;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && <div className="ent-cmdk-group-label">{item.group}</div>}
                  <button
                    type="button"
                    className="ent-cmdk-item"
                    data-active={idx === activeIdx}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => item.run()}
                  >
                    <Icon size={14} />
                    <span>{item.label}</span>
                    <span className="ent-cmdk-item-sub">{item.sub}</span>
                    {idx === activeIdx && <ArrowRight size={12} style={{ color: "var(--accent)" }} />}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="ent-cmdk-foot">
          <span>↑↓ Navigate</span>
          <span>↵ Execute</span>
          <span>Ctrl+` Terminal</span>
          <span style={{ marginLeft: "auto" }}>Kriyant OS v2.4</span>
        </div>
      </div>
    </div>
  );
}
