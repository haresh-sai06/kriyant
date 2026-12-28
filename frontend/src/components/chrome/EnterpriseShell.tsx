"use client";

import React from "react";
import Link from "next/link";
import { useAccount } from "@/components/Session";

const tour = [
  ["Home", "/", "See connected signals and recent activity."],
  ["Machine Twin", "/machine-twin", "Inspect equipment and try simulated faults."],
  ["Process Twin", "/process-twin", "Review how work moves across the site."],
  ["Experience Twin", "/experience-twin", "Capture and consult repair lessons."],
  ["Workspace", "/organisation", "Set up your workspace hierarchy and sources."],
  ["Automations", "/agent-studio", "Draft and test rules before activating them."],
  ["Incidents", "/incidents", "Review alerts and record findings."],
  ["Handover", "/handover", "Pass open work to the next shift."],
] as const;

function WorkspaceTour({ openAssistant }: { openAssistant: () => void }) {
  const account = useAccount();
  const key = "kriyant-tour-v1:" + account.email;
  const [step, setStep] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (!localStorage.getItem(key)) setStep(0);
  }, [key]);
  function finish() {
    localStorage.setItem(key, "complete");
    setStep(null);
  }
  if (step === null) return <button type="button" onClick={() => setStep(0)}>Workspace guide</button>;
  const entry = tour[step];
  return <section aria-label="Workspace guide" style={{ padding: "0.75rem 1rem" }}>
    {entry ? <><Link href={entry[1]}>{entry[0]}</Link><p>{entry[2]}</p></> : <>
      <button type="button" onClick={openAssistant}>Workspace assistant</button>
      <p>Ask a question by typing or using the microphone.</p>
    </>}
    <button type="button" onClick={finish}>Skip guide</button>{" "}
    <button type="button" onClick={() => entry ? setStep(step + 1) : finish()}>
      {entry ? "Next" : "Finish"}
    </button>
  </section>;
}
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
    <WorkspaceTour openAssistant={() => setAssistantOpen(true)} />
    <WorkspaceContent>{children}</WorkspaceContent>
    <CommandPalette />
    <WebTerminalDrawer />
    {assistantOpen && <WorkspaceAssistant listenRequest={listen} onClose={close} />}
  </div></TwinVoiceContext.Provider>;
}
