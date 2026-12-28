"use client";

import React from "react";
import { EnterpriseProvider, useEnterprise } from "./EnterpriseProvider";
import { EnterpriseRibbon } from "./EnterpriseRibbon";
import { CommandPalette } from "./CommandPalette";
import { WebTerminalDrawer } from "./WebTerminalDrawer";
import { TwinVoiceContext } from "./TwinVoice";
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
  const [listen,setListen]=React.useState(0);
  const snapshot=React.useRef<(()=>string)|null>(null);
  const bridge=React.useMemo(()=>({
    open(){setAssistantOpen(true);setListen(n=>n+1)},
    current:()=>snapshot.current?.()||"",
    register(read:()=>string){
      snapshot.current=read;
      return ()=>{if(snapshot.current===read)snapshot.current=null};
    }
  }),[]);
  const close=()=>{setAssistantOpen(false);setListen(0)};
  return <TwinVoiceContext.Provider value={bridge}><div className="ent-shell">
    <EnterpriseRibbon assistantOpen={assistantOpen} onToggleAssistant={() => assistantOpen?close():setAssistantOpen(true)} />
    <WorkspaceContent>{children}</WorkspaceContent>
    <CommandPalette />
    <WebTerminalDrawer />
    {assistantOpen && <WorkspaceAssistant listenRequest={listen} onClose={close} />}
  </div></TwinVoiceContext.Provider>;
}
