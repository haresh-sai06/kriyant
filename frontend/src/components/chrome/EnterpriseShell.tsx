"use client";

import React from "react";
import { EnterpriseProvider, useEnterprise } from "./EnterpriseProvider";
import { EnterpriseRibbon } from "./EnterpriseRibbon";
import { CommandPalette } from "./CommandPalette";
import { WebTerminalDrawer } from "./WebTerminalDrawer";

function WorkspaceContent({children}:{children:React.ReactNode}){
  const {orgId}=useEnterprise();
  return <main className="ent-main" key={orgId}>{children}</main>;
}

export function EnterpriseShell({ children }: { children: React.ReactNode }) {
  return (
    <EnterpriseProvider>
      <div className="ent-shell">
        <EnterpriseRibbon />
        <WorkspaceContent>{children}</WorkspaceContent>
        <CommandPalette />
        <WebTerminalDrawer />
      </div>
    </EnterpriseProvider>
  );
}
