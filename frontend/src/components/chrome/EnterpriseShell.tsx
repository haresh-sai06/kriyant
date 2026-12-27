"use client";

import React from "react";
import { EnterpriseProvider } from "./EnterpriseProvider";
import { EnterpriseRibbon } from "./EnterpriseRibbon";
import { CommandPalette } from "./CommandPalette";
import { WebTerminalDrawer } from "./WebTerminalDrawer";

export function EnterpriseShell({ children }: { children: React.ReactNode }) {
  return (
    <EnterpriseProvider>
      <div className="ent-shell">
        <EnterpriseRibbon />
        <main className="ent-main">{children}</main>
        <CommandPalette />
        <WebTerminalDrawer />
      </div>
    </EnterpriseProvider>
  );
}
