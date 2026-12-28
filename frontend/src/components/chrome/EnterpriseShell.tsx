"use client";

import React from "react";
import { EnterpriseProvider, useEnterprise } from "./EnterpriseProvider";
import { EnterpriseRibbon } from "./EnterpriseRibbon";
import { CommandPalette } from "./CommandPalette";
import { WebTerminalDrawer } from "./WebTerminalDrawer";
import { WorkspaceAssistant } from "./WorkspaceAssistant";

function WorkspaceContent({children}:{children:React.ReactNode}){
  const {orgId}=useEnterprise();
  return <main className="ent-main" key={orgId}>{children}</main>;
}

export function EnterpriseShell({ children }: { children: React.ReactNode }) {
  return (
    <EnterpriseProvider>
      <WorkspaceFrame>{children}</WorkspaceFrame>
    </EnterpriseProvider>
  );
}

function WorkspaceFrame({children}:{children:React.ReactNode}) {
  const {orgId} = useEnterprise();
  const [assistantOpen, setAssistantOpen] = React.useState(false);
  return <div className="ent-shell">
    <EnterpriseRibbon assistantOpen={assistantOpen} onToggleAssistant={() => setAssistantOpen(open => !open)} />
    <WorkspaceContent>{children}</WorkspaceContent>
    <CommandPalette />
    <WebTerminalDrawer />
    {assistantOpen && <WorkspaceAssistant key={orgId} onClose={() => setAssistantOpen(false)} />}
  </div>;
}
