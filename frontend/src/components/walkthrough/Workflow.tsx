"use client";
import {useEffect,useRef,useState} from "react";
import styles from "./workflow.module.css";

type Machine={id:string;label:string;line:string|null;industry:string};
type Link={source:string;target:string;reason?:string};
type Inventory={revision:string;machines:Machine[];existing:[string,string][];batches:number};
type Api=(path:string,init?:RequestInit)=>Promise<any>;
const path="/walkthrough/workflow";
const pair=(a:string,b:string)=>JSON.stringify([a,b]);

export default function Workflow({api,close,approved}:{api:Api;close:()=>void;approved:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [data,setData]=useState<Inventory>();
 const [links,setLinks]=useState<Link[]>([]);
 const [status,setStatus]=useState("Reading factory inventory…");
 const [busy,setBusy]=useState(true);
 const [page,setPage]=useState(0);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [attempt,retry]=useState(0);
 useEffect(()=>{
  const node=dialog.current!;
  node.showModal();
  let active=true;
  async function draft(){
   setBusy(true);setError("");setLinks([]);
   const inventory:Inventory=await api(path);
   if(!active)return;
   setData(inventory);
   if(!inventory.batches){setStatus("Connect at least two machines to plan a workflow.");return}
   const found=new Map<string,Link>();
   for(let batch=0;batch<inventory.batches;batch++){
    setStatus("Sarvam is mapping production flow · "+(batch+1)+" / "+inventory.batches);
    const result=await api(path+"/propose",{method:"POST",body:JSON.stringify({revision:inventory.revision,batch})});
    if(!active)return;
    for(const link of result.links as Link[]){
     if(!found.has(pair(link.target,link.source)))found.set(pair(link.source,link.target),link);
    }
    setLinks([...found.values()]);
   }
   setStatus(found.size?"Sarvam draft · Verify each direction against the actual process.":"Sarvam suggested no new connections. Add any missing steps manually.");
  }
  draft().catch(e=>{if(active){setStatus("Draft incomplete");setError(e.message)}}).finally(()=>{if(active)setBusy(false)});
  return ()=>{active=false;node.close()};
 },[api,attempt]);
 const size=12;
 const start=Math.min(page,Math.max(0,Math.ceil(links.length/size)-1))*size;
 const machines=data?.machines||[];
 const names=new Map(machines.map(m=>[m.id,m.label+" · "+(m.line||"Unassigned")+" / "+m.id.slice(-6)]));
 const seen=new Set(data?.existing.map(([a,b])=>pair(a,b)));
 const connected=new Set(data?.existing.flat());
 const invalid=links.map(({source:a,target:b})=>{
  const issue=!a||!b?"Choose both machines":a===b?"Choose distinct machines":seen.has(pair(a,b))?"Already connected":"";
  if(!issue){seen.add(pair(a,b));connected.add(a);connected.add(b)}
  return issue;
 });
 const loose=machines.filter(m=>!connected.has(m.id));
 function edit(i:number,link:Link){setLinks(links.map((old,j)=>i===j?link:old))}
 async function save(){
  if(!data||saving)return;
  setSaving(true);setError("");
  try{
   await api(path+"/approve",{method:"POST",body:JSON.stringify({revision:data.revision,links:links.map(l=>[l.source,l.target])})});
   approved();
  }catch(e){setError((e as Error).message);setSaving(false)}
 }
 return <dialog ref={dialog} className={styles.review} aria-labelledby="workflow-title"
  onCancel={e=>{e.preventDefault();if(!saving)close()}}>
  <header>
   <small>FACTORY STUDIO　 /　 ENGINEERING REVIEW</small>
   <h2 id="workflow-title">Production workflow</h2>
   {data&&<div>{machines.length} machines　·　{data.existing.length} saved　·　{links.length} proposed　·　{loose.length} isolated</div>}
  </header>
  <section>
   <div role="status">{status}</div>
   {error&&<div role="alert">{error} {!links.length&&<button disabled={busy} onClick={()=>retry(n=>n+1)}>Retry</button>}</div>}
   {!!data?.existing.length&&<details><summary>Saved connections · preserved</summary>
    {data.existing.map(([a,b])=><div key={pair(a,b)}>{names.get(a)} → {names.get(b)}</div>)}</details>}
   {!!loose.length&&<details><summary>Isolated machines ({loose.length})</summary>
    {loose.map(m=><div key={m.id}>{names.get(m.id)}</div>)}</details>}
   <fieldset disabled={busy||saving}>
    {links.length>size&&<div>
      <button disabled={start===0} onClick={()=>setPage(start/size-1)}>Previous</button>
      {"　"+(start+1)+"–"+Math.min(start+size,links.length)+" of "+links.length+"　"}
      <button disabled={start+size>=links.length} onClick={()=>setPage(start/size+1)}>Next</button>
    </div>}
    {links.slice(start,start+size).map(({source,target,reason},offset)=>{
     const i=start+offset;
     return <article key={i}>
     <div className={styles.row}>
      <select aria-label={"From "+(i+1)} value={source} onChange={e=>edit(i,{source:e.target.value,target})}>
       <option value="">Select supplier</option>
       {machines.map(m=><option key={m.id} value={m.id}>{names.get(m.id)}</option>)}
      </select>
      <button title="Reverse direction" aria-label={"Reverse connection "+(i+1)} onClick={()=>edit(i,{source:target,target:source})}>→</button>
      <select aria-label={"To "+(i+1)} value={target} onChange={e=>edit(i,{source,target:e.target.value})}>
       <option value="">Select recipient</option>
       {machines.map(m=><option key={m.id} value={m.id}>{names.get(m.id)}</option>)}
      </select>
      <button aria-label={"Remove connection "+(i+1)} onClick={()=>setLinks(links.filter((_,j)=>i!==j))}>×</button>
     </div>
     <div className={styles.reason}>{invalid[i]||(reason?"Sarvam · "+reason:"Engineer edit · Supplier feeds recipient")}</div>
    </article>})}
    {machines.length>1&&<button onClick={()=>{setPage(Math.floor(links.length/size));setLinks([...links,{source:"",target:""}])}}>+ Add connection</button>}
   </fieldset>
  </section>
  <footer>
   <span>Only approved links are saved. Layout is illustrative.</span>
   <button disabled={saving} onClick={close}>Discard draft</button>
   <button disabled={busy||saving||!links.length||invalid.some(Boolean)} onClick={save}>{saving?"Saving…":"Approve & build 3D"}</button>
  </footer>
 </dialog>;
}
