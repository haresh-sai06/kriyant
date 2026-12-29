"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
const TwinSynthesizer=dynamic(()=>import("@/components/twins/TwinSynthesizer"),{ssr:false});
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowLeft, Factory, Server, Plus, Check, Plug, Pause, Play, ChevronRight, Radio } from "lucide-react";
import { enterpriseApi, enterpriseFetch } from "@/lib/enterpriseApi";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { Walkthrough } from "@/components/walkthrough/Walkthrough";
import { SpatialHomeSlot } from "@/components/spatial/SpatialHomeSlot";
import { HOME_CHUNK_FAILURE, HOME_TITLE_ID, keepsClassicHome } from "@/lib/spatial/home";
import { HomePreviewSync } from "@/lib/spatial/useHomePreview";

type Signal = {name:string; value:number; unit:string; fresh:boolean; ts:number};
type Asset = {has_model:boolean; id:string; key:string; name:string; label:string; mode:string; line:string; source:string; signals:Signal[]};
type Point = [number, number];
type Rule = {id:string; asset:string; name:string; status:string; author:string;
  replay:{sample_count:number; history_matches:number}; spec:{signal:string; threshold:number}};
type Workspace = {
  lines:{id:string; label:string}[];
  sources:{id:string; name:string; kind:string}[];
  assets:Asset[]; chart:Point[]; gap:number; rules:Rule[];
  incidents:{id:string; asset:string; status:string; text:string; created:string}[];
};
type Found = {key:string; label:string; signals:Signal[]};
const root = "/v1/enterprise";
const num = (v:number) => v.toLocaleString(undefined,{maximumFractionDigits:4});
const time = (ts:number) => new Date(ts*1000).toLocaleTimeString();
const message = (e:unknown) => e instanceof Error ? e.message : "Request failed. Try again.";

function Blueprint({it}:{it:boolean}) {
  const units = it ? [[0,0,3],[1,0,4],[2,0,3],[0,1,3],[1,1,4],[2,1,3]] :
    [[0,0,2],[1,0,2],[2,0,4],[0,1,1],[2,1,1],[0,2,2],[1,2,1],[2,2,2]];
  return <svg className="kr-print" viewBox="0 0 400 270" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden>
    <g opacity=".19">{Array.from({length:19},(_,i)=><path key={i} d={`M-20 ${i*24-200}l440 220M-20 ${i*24+20}l440 -220`}/>)}</g>
    <g transform={it?"translate(167 102)":"translate(200 86)"}>
      {units.map(([x,y,h])=><g key={x+"-"+y} transform={`translate(${(x-y)*61} ${(x+y)*30})`}>
        {Array.from({length:h},(_,n)=><g key={n} transform={`translate(0 ${-n*18})`}>
          <path d="M-25 0v-18l25 -12.5 25 12.5V0L0 12.5Z" fill="#242a31"/>
          <path d="M-25 -18 0 -5.5 25 -18M0 -5.5v18M-20 -7l11 5.5"/>
          <path d="M7 -1l12 -6" stroke="#91d6ba" strokeWidth="2.4"/>
        </g>)}
      </g>)}
    </g>
  </svg>;
}

function Dataset({it,value,set,setup=false}:{it:boolean;value:string;set:(v:string)=>void;setup?:boolean}){
  return <label>Starting data
    <select value={value} onChange={e=>set(e.target.value)}>
      {setup&&<option value="">Empty workspace · connect later</option>}
      {it?<option value="it">IT infrastructure · 3 assets</option>:<>
        <option value="food">Food processing · 5 machines</option>
        <option value="assembly">Assembly · 4 machines</option>
      </>}
      {!setup&&<option value="single">One simulated {it?"host":"machine"}</option>}
    </select>
    {value&&<span className="kr-sample-note">
      {value==="food"?"Mixing → Homogenizing → Filling → Packing → Palletizing. ":
       value==="assembly"?"Machining → Transfer → Assembly → Packing. ":
       value==="it"?"Edge switch → Application server → Database server. ":""}
      Synthetic readings for one hour. No equipment required.
    </span>}
  </label>
}

function Setup() {
  const [starter,setStarter]=useState("");
  const {selectOrg, orgs, language} = useEnterprise();
  const router = useRouter();
  const [it,setIt] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    const fields=new FormData(form);
    const get=(key:string)=>String(fields.get(key)).trim();
    if(!get("org")||!get("site")||!get("line")) return setError("Enter all three names.");
    setBusy(true);
    try {
      const res=await enterpriseApi.onboardOrg({organisation:{name:get("org"),industry:it?"it":"manufacturing",default_language:language},
        starter, factory:{name:get("site"),lines:[get("line")]}});
      form.dispatchEvent(new CustomEvent("workspace-created",{detail:String(res.org_id)}));
      selectOrg(String(res.org_id));
      router.replace("/");
    } catch(e) { setError(message(e)); setBusy(false); }
  }
  return <div className="kr-setup">
    <aside><small>01 / 02 &nbsp; Workspace setup</small>
      <Blueprint it={it}/>
      <div><h2>{it?"Infrastructure":"Manufacturing"}</h2>
        <p>{it?"Group hosts by environment and cluster. Connect server metrics or a registered Prometheus query.":"Organize machines by site and line. Connect a registered feed or try the separate machine simulator."}</p></div>
    </aside>
    <form onSubmit={submit}>
      <h1>Create a workspace</h1><p>Choose how to organize your digital twins.</p>
      <div className="kr-pair">
        <button type="button" aria-pressed={!it} onClick={()=>{setIt(false);setStarter("")}}><Factory size={17}/>Manufacturing</button>
        <button type="button" aria-pressed={it} onClick={()=>{setIt(true);setStarter("")}}><Server size={17}/>IT infrastructure</button>
      </div>
      <label>Organization<input required name="org" autoComplete="organization" maxLength={120}/></label>
      <div key={String(it)} className="kr-pair">
        <label>{it?"Environment":"Site"}<input required name="site" maxLength={120}/></label>
        <label>{it?"Cluster":"Production line"}<input required name="line" maxLength={120}/></label>
      </div>
      <Dataset it={it} value={starter} set={setStarter} setup/>
      {error && <p role="alert">{error}</p>}
      <div className="kr-actions">{!!orgs.length && <Link href="/">Cancel</Link>}
        <button className="solid" disabled={busy}>{busy?"Creating…":"Continue"} <ArrowRight size={16}/></button></div>
    </form>
  </div>;
}

function Connect({data, done}:{data:Workspace; done:(id:string,synthetic?:boolean)=>void}){
  const {activeOrg,session,orgId}=useEnterprise();
  const preview=session?.auth_provider==="public_demo";
  const it=activeOrg?.industry==="it";
  const [dataset,setDataset]=useState(it?"it":"food");
  const [name,setName]=useState("");
  const [sample,setSample]=useState(preview||!data.sources.length);
  async function addSample(){
    setBusy(true);setError("");
    try{
      const ids=await enterpriseFetch<string[]>(root+"/live/starter",{
        method:"POST",orgId,body:JSON.stringify({dataset,line,name:name.trim()})});
      done(ids[0],true);
    }catch(e){setError(message(e))}
    finally{setBusy(false)}
  }
  const [source,setSource]=useState(data.sources[0]?.id||"");
  const [line,setLine]=useState(data.lines[0]?.id||"");
  const [found,setFound]=useState<Found[]>([]);
  const [keys,setKeys]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const selected=data.sources.find(s=>s.id===source);
  async function run(){
    setBusy(true); setError("");
    try {
      if(!found.length){
        const result=await enterpriseFetch<Found[]>(root+"/live/discover/"+encodeURIComponent(source));
        const available=result.filter(r=>!data.assets.some(a=>a.key===r.key && a.source===source));
        setFound(available);
        if(!available.length) setError("No new assets found on this source.");
        if(available.length===1) setKeys([available[0].key]);
      }else{
        const result=await enterpriseFetch<string[]>(root+"/live/connect",{method:"POST",body:JSON.stringify({source,line,keys})});
        done(result[0]);
      }
    } catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  return <section className="kr-connect">
    {data.assets.length ? <Link href="/"><ArrowLeft size={15}/> All twins</Link> : <small>02 / 02 &nbsp; Data source</small>}
    <h1>{sample?"Add simulated assets":"Connect a source"}</h1>
    <p>{preview?"Changes stay in this temporary sandbox.":sample?"Start with connected twins and a history of sample readings.":"Preview readings and choose assets to monitor."}</p>
    {!preview&&!!data.sources.length&&<div className="kr-pair">
      <button aria-pressed={sample} onClick={()=>{setSample(true);setError("")}}>Sample data</button>
      <button aria-pressed={!sample} onClick={()=>{setSample(false);setError("")}}>Registered feed</button>
    </div>}
    {sample?<>
      <label>Destination<select value={line} onChange={e=>setLine(e.target.value)}>
        {data.lines.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}
      </select></label>
      <Dataset it={it} value={dataset} set={setDataset}/>
      {dataset==="single"&&<label>Asset name<input value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>}
      {!line&&<p>Add a line or cluster under Organization first.</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="solid" disabled={busy||!line||(dataset==="single"&&!name.trim())} onClick={addSample}>
        {busy?"Preparing readings…":dataset==="single"?"Add simulated asset":"Load sample dataset"} <ArrowRight size={16}/>
      </button>
    </>:<>
    <div className="kr-pair">
      <label>Source<select value={source} disabled={busy} onChange={e=>{setSource(e.target.value);setFound([]);setKeys([]);setError("");}}>
        {data.sources.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      <label>Destination<select value={line} onChange={e=>setLine(e.target.value)}>
        {data.lines.map(l=><option key={l.id} value={l.id}>{l.label}</option>)}
      </select></label>
    </div>
    <p>{!line?"Add a line or cluster under Organization first.":!selected?"No sources registered. Ask your administrator to register a feed for this workspace.":
      selected.kind==="host"?"Reads CPU and memory on the machine running the API.":selected.kind==="simulator"?"Simulated machine data from the standalone service. No physical equipment is connected.":"Read-only connection · "+selected.kind}</p>
    {!!found.length && <div className="kr-found">{found.map(r=><label key={r.key}>
      <input type="checkbox" checked={keys.includes(r.key)} onChange={e=>setKeys(e.target.checked?[...keys,r.key]:keys.filter(k=>k!==r.key))}/>
      <span>{r.label}<em>{r.signals.length} signals</em></span>
      <span>{r.signals[0].name.replaceAll("_"," ")}<em>{num(r.signals[0].value)} {r.signals[0].unit}</em></span>
    </label>)}</div>}
    {error && <p role="alert">{error}</p>}
    <div className="kr-actions">{!!found.length && <button onClick={()=>{setFound([]);setKeys([]);setError("");}}>Back</button>}
      <button className="solid" disabled={!line||!source||busy||(!!found.length&&!keys.length)} onClick={run}>
        {busy?"Checking…":found.length?"Connect selected":"Discover assets"} <ArrowRight size={16}/>
      </button>
    </div>
    </>}
  </section>;
}

function Chart({points,gap,limit}:{points:Point[];gap:number;limit?:number}){
  if(points.length<2)return <p>Waiting for another reading…</p>;
  const values=points.map(p=>p[1]);
  if(limit!==undefined)values.push(limit);
  const min=Math.min(...values),max=Math.max(...values);
  const pad=(max-min)*.1||1;
  const first=points[0][0],last=points[points.length-1][0];
  const y=(v:number)=>160-150*(v-min+pad)/(max-min+pad*2);
  const x=(t:number)=>600*(t-first)/(last-first||1);
  return <div className="kr-chart">
    <div><span>{num(max+pad)}</span><span>{num(min-pad)}</span></div>
    <svg viewBox="0 0 600 170" preserveAspectRatio="none" role="img" aria-label="Recent readings over time">
      {[10,60,110,160].map(v=><path key={v} d={"M0 "+v+"h600"} stroke="var(--rule-subtle)"/>)}
      {limit!==undefined&&<path d={"M0 "+y(limit)+"h600"} stroke="var(--crit)" strokeDasharray="5 4"/>}
      <path d={points.map(([t,v],i)=>(!i||t-points[i-1][0]>gap?"M":"L")+x(t)+" "+y(v)).join(" ")}
        stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="1.8" fill="none"/>
    </svg>
    <footer><span>{time(first)}</span><span>{time(last)}</span></footer>
  </div>;
}

function Members(){
  const {activeOrg,orgId,session}=useEnterprise();
  const [notice,setNotice]=useState("");
  const [busy,setBusy]=useState(false);
  if(session?.role!=="org_admin")return <p>Only the workspace administrator can add members.</p>;
  async function add(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget;
    setBusy(true); setNotice("");
    try{
      await enterpriseFetch(root+"/live/members",{orgId,method:"POST",body:JSON.stringify(Object.fromEntries(new FormData(form)))});
      form.reset();
      setNotice("Member added. They can sign in to access this workspace.");
    }catch(e){setNotice(message(e));}
    finally{setBusy(false);}
  }
  return <form className="kr-connect" onSubmit={add}>
    <Link href="/"><ArrowLeft size={15}/>Workspace</Link>
    <h1>Add a member</h1>
    <p>Grant access to {activeOrg?.name}. Your teammate needs an account on this installation.</p>
    <label>Account email<input name="email" type="email" required/></label>
    <label>Workspace role<select name="role">
      <option value="operator">Operator</option><option value="technician">Technician</option>
      <option value="supervisor">Supervisor</option><option value="engineer">Engineer</option>
    </select></label>
    {notice&&<p role="status">{notice}</p>}
    <button className="solid" disabled={busy}>Add member</button>
  </form>;
}

function Operations({view}:{view:string}){
  const {orgId,activeOrg,session}=useEnterprise();
  const [data,setData]=useState<Workspace>();
  const [assetId,setAsset]=useState("");
  const [modelOpen,setModelOpen]=useState(false);
  const [metric,setMetric]=useState("");
  const [error,setError]=useState("");
  const [offline,setOffline]=useState("");
  const [busy,setBusy]=useState(false);
  const [refresh,update]=useState(0);
  const router=useRouter();
  const can=(p:string)=>session?.permissions.some(x=>x===p||x==="*");
  useEffect(()=>{
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>;
    async function load(){
      try {
        const args=new URLSearchParams({asset:assetId,signal:metric});
        const result=await enterpriseFetch<Workspace>(root+"/live/workspace?"+args,{orgId});
        if(!stopped){setData(result);setOffline("");}
      }catch(e){if(!stopped)setOffline(message(e));}
      finally{if(!stopped)timer=setTimeout(load,2500);}
    }
    load();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[orgId,assetId,metric,refresh]);
  async function action(path:string,body={},method="POST",go=""){
    setError("");setBusy(true);
    try {
      await enterpriseFetch(root+path,{method,orgId,body:JSON.stringify(body)});
      update(v=>v+1);
      if(go)router.push(go);
    }catch(e){setError(message(e));}
    finally{setBusy(false);}
  }
  if(offline)return <p role="alert">Readings unavailable. {offline} Retrying…</p>;
  if(!data)return <p>Loading workspace…</p>;
  const {assets,chart,rules,incidents}=data;
  const asset=assets.find(a=>a.id===assetId)||assets[0];
  function choose(id:string){
    setAsset(id);setMetric("");setData(d=>d&&({...d,chart:[]}));setError("");
  }
  const canAdd=can("connectors:manage")||session?.auth_provider==="public_demo";
  if(!asset||view==="connect")return canAdd?
    <Connect data={data} done={(id,synthetic)=>{choose(id);update(v=>v+1);router.replace(synthetic?"/":"/factory?workflow=review&asset="+encodeURIComponent(id));}}/>:
    <p>No readings yet. <Link href="/machine-twin">Open Machine Twin and start the simulator</Link>.</p>;
  const signal=asset.signals.find(s=>s.name===metric)||asset.signals[0];
  const label=(id:string)=>assets.find(a=>a.id===id)?.label;
  const it=activeOrg?.industry==="it";
  const open=incidents.filter(i=>!["resolved","closed"].includes(i.status)).length;
  const limit=rules.find(r=>r.asset===asset.id && r.status==="active" && r.spec.signal===signal.name)?.spec.threshold;
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    action("/live/rules",{asset:asset.id,signal:signal.name,operator:fields.get("operator"),
      threshold:Number(fields.get("threshold")), duration_seconds:Number(fields.get("seconds"))},"POST","/?view=rules");
  }
  return <>
    {error&&<p role="alert">{error}</p>}
    {view==="draft"?<form className="kr-connect" onSubmit={submit}>
      <Link href="/"><ArrowLeft size={15}/> Live signals</Link>
      <h1>New automation</h1>
      <p>{asset.label} · {signal.name.replaceAll("_"," ")} · {signal.fresh?num(signal.value)+" "+signal.unit:"Unavailable"}</p>
      <div className="kr-pair">
        <label>Condition<select name="operator"><option value="above">Above</option><option value="below">Below</option></select></label>
        <label>Threshold ({signal.unit||"value"})<input required name="threshold" type="number" step="any"/></label>
      </div>
      <label>Continuous duration in seconds<input required name="seconds" type="number" min="1" max="86400"/></label>
      <p>An uninterrupted breach opens one incident. Invalid readings and gaps over {data.gap} seconds reset the timer.</p>
      <button className="solid" disabled={busy||!signal.fresh}>Replay & request review <ArrowRight size={15}/></button>
    </form>:view==="rules"?<>
      <div className="kr-title"><h1>Automations</h1>{can("workflows:create")&&<Link className="solid" href="/?view=draft"><Plus size={15}/>New rule</Link>}</div>
      {!rules.length&&<p>Choose a live signal to create your first rule.</p>}
      {rules.map(r=><article key={r.id}>
        <div><small>{label(r.asset)} · {r.status.replaceAll("_"," ")}</small>
          <h3>{r.name.replaceAll("_"," ")} <ArrowRight size={15}/> Open incident</h3>
          <p>Replay passed · {r.replay.history_matches} triggers across {r.replay.sample_count} readings · Spike and gap checks passed</p>
          {r.status==="pending_approval"&&r.author===session?.user_id&&<p>Waiting for an independent reviewer. {session.role==="org_admin"&&<Link href="/?view=members">Add a reviewer</Link>}</p>}
        </div>
        {can("workflows:approve")&&<div className="kr-actions">
          {r.status==="pending_approval"&&r.author!==session?.user_id&&<button disabled={busy} onClick={()=>action("/workflows/"+r.id+"/approve")}><Check size={15}/>Approve</button>}
          {r.status==="approved"&&<button disabled={busy} className="solid" onClick={()=>action("/workflows/"+r.id+"/activate")}><Play size={14}/>Activate</button>}
          {r.status==="active"&&<button disabled={busy} onClick={()=>action("/live/pause/"+r.id)}><Pause size={14}/>Pause</button>}
        </div>}
      </article>)}
    </>:view==="incidents"?<>
      <div className="kr-title"><h1>Incidents ({open} open)</h1><Link href="/operations">Operations <ChevronRight size={14}/></Link></div>
      {!incidents.length&&<p>No incidents from connected twins.</p>}
      {incidents.map(i=><article key={i.id}>
        <div><small>{i.status} · {new Date(i.created).toLocaleString()}</small><h3>{i.text}</h3></div>
        {can("incidents:manage")&&["open","acknowledged"].includes(i.status)&&<button disabled={busy} onClick={()=>action("/incidents/"+i.id,{status:i.status==="open"?"acknowledged":"resolved"},"PATCH")}>
          {i.status==="open"?"Acknowledge":"Resolve"}</button>}
      </article>)}
    </>:<>
      <div className="kr-title"><h1>{it?"Infrastructure":"Machine twins"}</h1>
        {canAdd&&<Link className="solid" href="/?view=connect"><Plug size={15}/>Add assets</Link>}</div>
      <div className="kr-panel">
        <div className="kr-top">
          <div>{it?<Server size={21}/>:<Factory size={21}/>}
            <select aria-label="Active twin" value={asset.id} onChange={e=>choose(e.target.value)}>
              {assets.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </div>
          <p>{data.lines.find(l=>l.id===asset.line)?.label} / {asset.name} {asset.mode==="simulated"&&"· Simulated"}</p>
        </div>
        <div className="kr-model">
          {asset.source==="twin_sim"&&can("twins:write")&&<button disabled={busy}
            onClick={()=>action("/simulator/control",{asset_id:asset.id,action:signal?.fresh?"stop":"start"})}>
            {signal?.fresh?"Pause simulation":"Start simulation"}</button>}
          <Walkthrough selected={asset.id} onSelect={id=>{if(assets.some(a=>a.id===id))choose(id)}} className="solid" />
          {can("twins:write")&&<>
          <button onClick={()=>setModelOpen(true)}>{asset.has_model?"Replace 3D model":"Create 3D model"}</button>
          {asset.has_model&&<Link href="/factory">View 3D factory <ChevronRight size={14}/></Link>}
        </>}
        </div>
        <div className="kr-grid">
          <div className="kr-signals"><small>Signals · {asset.signals.length}</small>
            {asset.signals.map(s=><button key={s.name} aria-pressed={signal.name===s.name} onClick={()=>{setMetric(s.name);setData({...data,chart:[]});}}>
              {s.name.replaceAll("_"," ")}<strong>{s.fresh?num(s.value)+" "+s.unit:"Unknown"}</strong>
            </button>)}
          </div>
          <section>
            <div className="kr-title"><small>{signal.name.replaceAll("_"," ")}</small>
              <span className={signal.fresh?"kr-ok":""}><Radio size={15}/>{signal.fresh?"Receiving":"Unavailable"}</span>
            </div>
            <div className="kr-reading">{signal.fresh?num(signal.value):"—"} <span>{signal.unit}</span></div>
            <p>Last reading · {new Date(signal.ts*1000).toLocaleString()}{limit!==undefined&&" · Limit "+num(limit)}</p>
            <Chart points={chart} gap={data.gap} limit={limit}/>
            <div className="kr-title"><details><summary>Reading history</summary>
              {chart.slice().reverse().map(([t,v])=><p key={t}>{new Date(t*1000).toLocaleString()} · {num(v)} {signal.unit}</p>)}
            </details>
            {can("workflows:create")&&signal.fresh&&<Link href="/?view=draft"><Plus size={15}/>Create automation</Link>}</div>
          </section>
        </div>
      </div>
      {modelOpen&&<TwinSynthesizer open target={{id:asset.id,label:asset.label,industry:activeOrg?.industry||"general"}}
        onClose={()=>setModelOpen(false)} onMaterialized={()=>update(v=>v+1)}/>}
    </>}
  </>;
}

function Home(){
  const {loadingSession,apiOffline,orgId,onboardingRequired,refreshSession}=useEnterprise();
  const view=useSearchParams().get("view")||"";
  const [spatial,setSpatial]=useState(false);
  const [chunkFailed,setChunkFailed]=useState(false);
  const [storageNotice,setStorageNotice]=useState<string|null>(null);
  const disableRef=useRef<(() => void)|null>(null);
  const spatialOn=spatial && !keepsClassicHome(view) && !chunkFailed && !loadingSession && !apiOffline;
  const classic=loadingSession?<p>Opening workspace…</p>:apiOffline?<div><p>Workspace service unavailable.</p><button onClick={()=>refreshSession()}>Retry</button></div>:
      onboardingRequired||view==="new"?<Setup/>:view==="members"?<Members/>:<Operations key={orgId} view={view}/>;
  return <div className="kr" id={HOME_TITLE_ID} tabIndex={-1}>
    <HomePreviewSync onActive={setSpatial} onNotice={setStorageNotice} disableRef={disableRef} />
    {storageNotice && <p role="status">{storageNotice}</p>}
    {chunkFailed && <p role="status">{HOME_CHUNK_FAILURE}</p>}
    <SpatialHomeSlot enabled={spatialOn} onClassic={()=>disableRef.current?.()} onUnavailable={()=>setChunkFailed(true)}>
      {classic}
    </SpatialHomeSlot>
  </div>;
}
export default function Page(){return <Suspense><Home/></Suspense>;}
