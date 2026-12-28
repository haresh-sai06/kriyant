"use client";
import Workflow from "./Workflow";
import {useMemo,useRef,useState,useEffect} from "react";
import {useEnterprise} from "@/components/chrome/EnterpriseProvider";
import {workspacePlant,type Graph} from "./plant";
import styles from "./walk.module.css";

export function workspaceApi(orgId:string,devRole:string,signal:AbortSignal){
  async function api(path:string,init:RequestInit={}){
   const res=await fetch('/v1/enterprise'+path,{...init,cache:'no-store',credentials:'same-origin',
    signal:AbortSignal.any([signal,AbortSignal.timeout(init.method?35000:8000)]),
    headers:{"X-Org-Id":orgId,"X-Dev-Role":devRole,...(init.body instanceof FormData?{}:{"Content-Type":"application/json"})}});
   if(!res.ok&&path.startsWith("/walkthrough/workflow")){
    throw Error(res.status===409?"Factory changed. Discard and reopen the workflow.":res.status===403?"Graph editing permission required.":res.status===429?"Request limit reached. Try later.":path.endsWith("propose")?"Sarvam unavailable. You can add links manually.":"Could not load or save the workflow. Reopen to verify.");
   }
   if(!res.ok)throw Error(res.status===429?"Voice limit reached. Try again later.":res.status===401||res.status===403?"Workspace access required.":"Service unavailable. Retry or use the factory view.");
   const data=await res.json();
   if(data.org_id!==undefined&&data.org_id!==orgId)throw Error("Workspace changed. Reopen the viewer.");
   return data;
  }
  return api;
}

type Props={selected:string|null;onSelect:(id:string)=>void;className:string};
export function Walkthrough({selected,onSelect,className}:Props){
 const {orgId,devRole,session}=useEnterprise();
 const [open,setOpen]=useState(false);
 return <>
  <button className={className} type="button" aria-haspopup="dialog" onClick={()=>setOpen(true)}>3D walkthrough</button>
  {open&&<Viewer key={[orgId,devRole,session?.user_id].join(":")} initial={selected} pick={onSelect} close={()=>setOpen(false)}/>}
 </>;
}

export function FactoryWalkthrough({initial,pick,advanced}:{initial:string|null;pick:(id:string)=>void;advanced:()=>void}){
 const {orgId,devRole,session}=useEnterprise();
 return <Viewer key={[orgId,devRole,session?.user_id].join(":")} initial={initial} pick={pick} advanced={advanced}/>;
}

function Viewer({initial,pick,close,advanced}:{initial:string|null;pick:(id:string)=>void;close?:()=>void;advanced?:()=>void}){
 const {orgId,devRole,orgs,loadingSession,session}=useEnterprise();
 const dialog=useRef<HTMLDialogElement>(null);
 const [demo,setDemo]=useState(false);
 const [error,setError]=useState("");
 const [attempt,retry]=useState(0);
 const [doc,setDoc]=useState<Document|null>(null);
 const [review,setReview]=useState(false);
 const controller=useMemo(()=>new AbortController(),[review]);
 const apiForReview=useMemo(()=>workspaceApi(orgId,devRole,controller.signal),[orgId,devRole,controller]);
 useEffect(()=>()=>{
  if(review)controller.abort();
 },[controller,review]);
 useEffect(()=>{
  if(advanced&&orgId&&!loadingSession&&session&&new URLSearchParams(location.search).get("workflow")==="review"){
   const url=new URL(location.href);
   url.searchParams.delete("workflow");
   window.history.replaceState(window.history.state,"",url);
   setReview(true);
  }
 },[orgId,advanced,loadingSession,session]);
 const selection=useRef(initial),callback=useRef(pick);
 callback.current=pick;
 useEffect(()=>{
  const node=dialog.current;
  if(!node)return;
  node.showModal();
  return ()=>node.close();
 },[]);
 useEffect(()=>{
  if(!doc)return;
  const controller=new AbortController(),signal=controller.signal;
  const api=workspaceApi(orgId,devRole,signal);
  async function start(){
   if(!demo&&!orgId)throw Error("Select a workspace or explore the simulation.");
   const plant=demo?await fetch('/walkthrough/plant.json',{signal}).then(r=>r.json()):workspacePlant(await api('/graph') as Graph);
   if(!plant.assets.length)throw Error("No connected machines here yet. Connect equipment or try the simulation.");
   if(demo){
    plant.demo=true;
    plant.assets.find((a:{id:number})=>a.id===8).warning="Simulated vibration warning";
   }
   if(!demo){
    const live=await api('/live/workspace').catch(()=>null);
    const feeds=new Map<string,string>((live?.assets||[]).map((row:{id:string;mode:string;name:string})=>[row.id,row.name+(row.mode==='simulated'?' · Simulated':'')]));
    for(const m of plant.assets)m.source=feeds.get(m.assetId)||'Source not verified';
   }
   if(session?.user_id)plant.historyKey='kriyant.floor.voice.'+JSON.stringify([orgId,session.user_id,session.role,devRole,demo]);
   const {mount}=await import("./scene");
   if(signal.aborted)return;
   await mount(doc!,plant,api,signal,id=>{
    if(!demo&&(advanced||selection.current!==id)&&!signal.aborted){selection.current=id;callback.current(id)}
   },selection.current);
  }
  start().catch(e=>{if(!signal.aborted)setError(e.message||"Unable to start 3D. Return to the factory view.")});
  return ()=>controller.abort();
 },[doc,orgId,devRole,demo,attempt,session?.user_id,session?.role]);
 function reload(simulation:boolean){setDoc(null);setError("");setDemo(simulation);retry(n=>n+1)}
 const body=<>
  <div className={styles.head}>
   <b>{demo?"Simulation · sample data":orgs.find(o=>o.id===orgId)?.name||"Workspace"}</b>
   <button onClick={()=>reload(false)} aria-pressed={!demo}>Workspace</button>
   <button onClick={()=>reload(true)} aria-pressed={demo}>100-machine simulation</button>
   {!demo&&orgId&&<button onClick={()=>setReview(true)}>Plan workflow</button>}
   <button onClick={()=>reload(demo)}>Reload floor</button>
   {advanced?<button className={styles.advanced} onClick={advanced}>Advanced · Graph ↗</button>:<button onClick={close}>Close walkthrough ×</button>}
  </div>
  {review&&<Workflow api={apiForReview} close={()=>setReview(false)} approved={()=>{setReview(false);reload(false)}}/>}
  {error?<p role="alert">{error}</p>:<iframe key={attempt} title="Interactive equipment floor" src="/walkthrough/stage.html"
   onLoad={event=>setDoc(event.currentTarget.contentDocument)}/>}
 </>;
 return advanced?<section className={styles.embedded} aria-label="Factory walkthrough">{body}</section>:
 <dialog ref={dialog} className={styles.viewer} aria-label="Factory walkthrough" onCancel={close}>{body}</dialog>;
}
