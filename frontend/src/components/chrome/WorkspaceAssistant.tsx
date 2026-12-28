"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useId, useState } from "react";
import { ArrowUp, Sparkles, X } from "lucide-react";
import { enterpriseFetch } from "@/lib/enterpriseApi";
import { fetchExperience, fetchIncidents, fetchMachines, fetchProcessTwin } from "@/lib/twinApi";
import { useEnterprise } from "./EnterpriseProvider";
import {PhonePair} from "./PhonePair";
import {clickNamed, fillField, onboard, openView, simulate} from "./visibleActions";
import styles from "./WorkspaceAssistant.module.css";

const routes = {
  home: "/", machine: "/machine-twin", process: "/process-twin",
  experience: "/experience-twin", factory: "/factory", workspace: "/organisation",
  incidents: "/incidents", handover: "/handover", automations: "/agent-studio",
  integrations: "/integrations", inventory:"/inventory", operations:"/operations",
  intelligence:"/intelligence", administration:"/administration", connections:"/ops/connections",
} as const;

type Plan = {
  action: "navigate" | "inspect" | "draft_lesson" | "reply";
  target: keyof typeof routes;
  reply: string;
  title: string;
  content: string;
};
type Entry = { message: string; reply: string; rows?: string[]; href?: string };

async function inspect(target: Plan["target"]): Promise<string[]> {
  switch (target) {
    case "machine": {
      const data = await fetchMachines();
      if (data.error) throw new Error(data.error);
      return data.machines.slice(0, 8).map(machine => `${machine.name} · ${machine.status}`);
    }
    case "process": {
      const data = await fetchProcessTwin();
      if (data.error) throw new Error(data.error);
      return [
        ...data.shifts.slice(0, 4).map(shift => `${shift.name} · ${shift.window}`),
        ...data.orders.slice(0, 4).map(order => `${order.id} · ${order.status}`),
      ];
    }
    case "experience": {
      const data = await fetchExperience();
      if (data.error) throw new Error(data.error);
      return data.records.slice(0, 8).map(record => `${record.title} · ${record.status.replaceAll("_", " ")}`);
    }
    case "incidents": {
      const data = await fetchIncidents();
      if (data.error) throw new Error(data.error);
      return data.incidents.slice(0, 8).map(incident => `${incident.title} · ${incident.status}`);
    }
    default:
      throw new Error("This view does not support inspection.");
  }
}

export function WorkspaceAssistant({ onClose }: { onClose: () => void }) {
  const { orgId, language, activeOrg } = useEnterprise();
  const router = useRouter();
  const heading = useId();
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<Entry[]>([]);
  const [draft, setDraft] = useState<{ title: string; content: string; language: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");


  useEffect(()=>{
    const pending=sessionStorage.getItem("pending-onboard");
    if(!pending||!activeOrg)return;
    const data=JSON.parse(pending);
    if(activeOrg.name===data.name && Date.now()-data.time<30000){
      setHistory([{message:"",reply:"Onboarded "+activeOrg.name+". Your workspace is ready.",href:"/"}]);
      sessionStorage.removeItem("pending-onboard");
    }
  },[activeOrg]);
  const [mode,setMode]=useState("changes");
  const [step,setStep]=useState("");
  const [approval,setApproval]=useState<((ok:boolean)=>void)|null>(null);
  const locked=useRef(false);
  const alive=useRef(true);
  const thread=useRef<HTMLDivElement>(null);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  useEffect(()=>{if(thread.current)thread.current.scrollTop=thread.current.scrollHeight;},[history,step,error,draft,approval]);

  async function run(raw:string,send?:(text:string,href?:string)=>void){
    const text=raw.trim();
    if (!text || locked.current || busy || draft) {send?.("Finish the current task on desktop first.");return;}
    locked.current=true;
    setBusy(true);
    setError("");
    if(!send)setMessage("");
    const item:Entry={message:(send?"Phone · ":"")+text,reply:""};
    setHistory(h=>[...h,item]);
    const confirm=async(label:string,change:boolean)=>{
      if(!alive.current)throw new Error("Session closed.");
      setStep(label);
      if(mode==="every" || (mode==="changes"&&change)){
        send?.("Waiting for desktop approval · "+label);
        const ok=await new Promise<boolean>(resolve=>setApproval(()=>resolve));
        setApproval(null);
        if(!ok)throw new Error("Cancelled on desktop.");
      }
    };
    try {
      const trailing=text.match(/^(?:turn |switch )?(machine|process|experience)(?: twin)?(?: demo)?(?: simulator| simulation)? (on|off)$/i);
      const sim=text.match(/^(?:turn |switch )?(on|off|start|stop) (?:the )?(machine|process|experience)(?: twin)?(?: demo)?(?: simulator| simulation)?$/i)
        ?? (trailing ? ["",trailing[2],trailing[1]] : null);
      const setup=text.match(/^(?:onboard|create workspace) (IT: )?(.+)$/i);
      const fill=text.match(/^fill (.+?) with (.+)$/i);
      const click=text.match(/^click (.+)$/i);
      const target=Object.keys(routes).find(key=>text.toLowerCase().replace(/^(open|show|go to) (the )?(3d )?/,"").replace(/ twin$/,"")===key) as Plan["target"]|undefined;
      if(setup && send)throw new Error("Create a new workspace on desktop. Pairing is limited to this workspace.");
      if(setup){
        const names=setup[2].split("|").map(v=>v.trim());
        sessionStorage.setItem("pending-onboard",JSON.stringify({name:names[0],time:Date.now()}));
        await onboard(names,!!setup[1],confirm,router.push);
        item.reply="Created workspace "+names[0];item.href="/";
      } else if(!orgId){
        throw new Error("Try Onboard Acme | Site A | Line 1 or Onboard IT: Acme | Production | Cluster A");
      } else if(sim){
        const on=/^(start|on)$/i.test(sim[1]);
        const twin=sim[2].toLowerCase();
        await simulate(twin,on,confirm,router.push);
        item.reply=twin+" simulation is "+(on?"on":"off")+".";
        item.href=location.pathname;
      } else if(fill){
        await fillField(fill[1],fill[2],confirm);
        item.reply="Filled "+fill[1]+".";
        item.href=location.pathname+location.search;
      } else if(click){
        await clickNamed(click[1],confirm);
        item.reply="Clicked "+click[1]+".";
        item.href=location.pathname+location.search;
      } else {
        const plan=target ? {action:"navigate" as const,target} : await enterpriseFetch<Plan>("/v1/enterprise/assistant/plan", {
          orgId, method:"POST", signal:AbortSignal.timeout(32000),body:JSON.stringify({message:text,language})
        });
        if(!alive.current)return;
        if(plan.action==="navigate"){
          await openView(routes[plan.target],confirm,router.push);
          item.reply="Opened "+(document.querySelector("main h1")?.textContent||plan.target)+".";
          item.href=routes[plan.target];
        }else if(plan.action==="inspect"){
          await confirm("Read "+plan.target+" records",false);
          item.rows=await inspect(plan.target);
          item.reply=item.rows.length+" records shown.";
          item.href=routes[plan.target];
        }else if(plan.action==="draft_lesson"){
          if(mode==="full"){
            await enterpriseFetch("/v1/enterprise/assistant/lessons",{orgId,method:"POST",body:JSON.stringify({title:plan.title,content:plan.content,language_code:language})});
            item.reply="Lesson saved for review.";item.href=routes.experience;
          }else{
            setDraft({title:plan.title,content:plan.content,language});
            item.reply="Review the draft on desktop.";
          }
        }else item.reply=plan.reply;
      }
      send?.([item.reply,...(item.rows??[])].join("\n").slice(0,8000),item.href);
    }catch(failure){
      sessionStorage.removeItem("pending-onboard");
      item.reply=failure instanceof Error?failure.message:"Task failed.";
      send?.(item.reply);
    }finally{
      setHistory(h=>[...h.slice(0,-1),{...item}]);
      setBusy(false);setStep("");locked.current=false;
    }
  }

  async function saveLesson() {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      await enterpriseFetch("/v1/enterprise/assistant/lessons", {
        orgId, method: "POST",
        body: JSON.stringify({ title: draft.title, content: draft.content, language_code: draft.language }),
      });
      setHistory(previous => [...previous, {
        message: "", reply: "Lesson saved as pending review.", href: routes.experience,
      }]);
      setDraft(null);
      router.push(routes.experience);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the lesson.");
    } finally {
      setBusy(false);
    }
  }

  return <aside className={styles.panel} aria-labelledby={heading}>
    <header className={styles.header}>
      <h2 id={heading}><Sparkles size={17}/> Workspace assistant</h2>
      <button type="button" onClick={()=>{approval?.(false);onClose();}} aria-label="Close assistant"><X size={19}/></button>
    </header>
    <div ref={thread} className={styles.thread} aria-live="polite">
      <label>Control mode <select disabled={busy||!!draft} value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="every">Ask every time</option><option value="changes">Ask for approval</option><option value="full">Full access</option>
      </select></label>
      <p>{mode==="every"?"Confirm each control and record lookup.":mode==="changes"?"Navigate and read automatically. Confirm changes and button clicks.":"Desktop and paired phone can act within your role without confirmation. No terminal access."}</p>
      {orgId&&<PhonePair orgId={orgId} run={run}/>}
      {!history.length && <div>
        <p>Try “Click Add Lesson / SOP” or “Fill Title with Bearing check”. Never send passwords or keys.</p>
        {(orgId?["Open the 3D factory","Turn on machine simulator","List the machines"]:["Onboard Acme | Site A | Line 1","Onboard IT: Acme | Production | Cluster A"]).map(example =>
          <button className={styles.example} type="button" key={example} onClick={() => setMessage(example)}>{example}</button>
        )}
      </div>}
      {history.map((entry, index) => <section key={index}>
        {entry.message && <p className={styles.prompt}>{entry.message}</p>}
        <p>{entry.reply}</p>
        {entry.rows && (entry.rows.length ? <ul>{entry.rows.map((row, i) => <li key={i}>{row}</li>)}</ul> : <p>No records found.</p>)}
        {entry.href && <Link href={entry.href}>Open workspace view</Link>}
      </section>)}
      {draft && <section className={styles.draft}>
        <strong>Review lesson before saving</strong>
        <label>Title<input value={draft.title} maxLength={120} onChange={event => setDraft({...draft, title:event.target.value})}/></label>
        <label>Content<textarea rows={5} value={draft.content} maxLength={1800} onChange={event => setDraft({...draft, content:event.target.value})}/></label>
        <div>
          <button type="button" disabled={busy || !draft.title.trim() || !draft.content.trim()} onClick={saveLesson}>Save for review</button>
          <button type="button" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Discard</button>
        </div>
      </section>}
      {busy && <p>{step||"Working…"}</p>}
      {approval&&<div><button onClick={()=>approval(true)}>Approve</button> <button onClick={()=>approval(false)}>Cancel</button></div>}
      {error && <p role="alert">{error}</p>}
    </div>
    <form className={styles.composer} onSubmit={e=>{e.preventDefault();void run(message);}}>
      <textarea aria-label="Ask the workspace assistant" placeholder="Ask about this workspace" rows={2}
        value={message} maxLength={2500} onChange={event => setMessage(event.target.value)}/>
      <button type="submit" aria-label="Send message" disabled={busy || !!draft || !message.trim()}><ArrowUp size={18}/></button>
    </form>
  </aside>;
}
