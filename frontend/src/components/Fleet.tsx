"use client";
import { useAccount } from "./Session";
import { useState } from "react";
import { apiRequest, ApprovedLimitSpec } from "@/lib/api";

export type Asset = {
  id:string; name:string; line:string; site:string; industry:string; source:string;
  equipment_ref:string|null; signals:Record<string, ApprovedLimitSpec>;
  latest:{metric:string; value:number; at:string}|null;
};

export function openAsset(id:string) {
  sessionStorage.setItem("kriyant.asset",id);
  window.location.assign("/machine");
}

export function Registration({first=false}:{first?:boolean}) {
  const user=useAccount();
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  return <form className="stack" onSubmit={async e=>{
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    setPending(true);
    try {
      const result=await apiRequest<{id:string}>("/api/workspace/machine",{
        method:"POST",body:JSON.stringify({...fields,limit:Number(fields.limit)})
      });
      sessionStorage.setItem("kriyant.asset",result.id);
      window.location.reload();
    } catch(err) {
      setError(err instanceof Error ? err.message : "Registration failed");
      setPending(false);
    }
  }}>
    <h1>{first?"Add your first machine":"Register machine"}</h1>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))",gap:12}}>
      <label>Site<input required name="site" defaultValue={user.site} readOnly={!!user.site} maxLength={100} placeholder="Plant or facility"/></label>
      <label>Industry<input required name="industry" maxLength={80} placeholder="Industry or process"/></label>
      <label>Production line<input required name="line" defaultValue={user.line} readOnly={!!user.line} maxLength={120}/></label>
      <label>Machine ID<input required name="id" maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{0,23}"/></label>
      <label>Machine name<input required name="name" maxLength={160}/></label>
      <label>ERP equipment ID (optional)<input name="equipment_ref" maxLength={80}/></label>
      <label>Data source<select name="source"><option value="simulation">Isolated simulation</option><option value="gateway">Gateway / equipment logs</option></select></label>
      <label>Primary signal<select name="metric">
        <option value="vibration_mm_s">Vibration (mm/s)</option><option value="temperature_c">Temperature (°C)</option>
        <option value="pressure_bar">Pressure (bar)</option><option value="speed_rpm">Speed (rpm)</option>
        <option value="current_a">Current (A)</option><option value="flow_l_min">Flow (L/min)</option>
      </select></label>
      <label>Approved upper limit<input required name="limit" type="number" min="0.001" max="10000" step="any"/></label>
    </div>
    <small>Use a unique ID across all sites. Source and signal are fixed at registration. ERP references are for mapping only.</small>
    {error && <p role="alert">{error}</p>}
    <button className="button primary" disabled={pending}>Add machine</button>
  </form>;
}

export function Fleet({assets}:{assets:Asset[]}) {
  const user=useAccount();
  const [query,setQuery]=useState("");
  const rows=assets.filter(a=>[a.site,a.line,a.industry,a.id,a.name,a.equipment_ref].join(" ").toLowerCase().includes(query.toLowerCase())).map(a=>{
    const point=a.latest;
    const signal=a.signals[point?.metric??Object.keys(a.signals)[0]];
    const status=!point||Date.now()-Date.parse(point.at)>15000?"Unknown":point.value>signal.default_approved?"Above limit":"Normal";
    return {a,point,signal,status};
  }).sort((x,y)=>Number(y.status==="Unknown")-Number(x.status==="Unknown"));
  return <section className="panel span-all">
    <div className="panel-head"><h2>Equipment registry · {rows.length}</h2>
      <input aria-label="Filter equipment" placeholder="Site, line, machine or ERP ID" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    {(!user.subject || user.role==="supervisor") && <details><summary>+ Register machine</summary><Registration/></details>}
    <div style={{overflowX:"auto",marginTop:16}}><table style={{width:"100%",textAlign:"left"}}>
      <thead><tr>{["Site / line","Machine","Source","Signal","Latest","Limit","State"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(({a,point,signal,status})=><tr key={a.id}>
        <td>{a.site} / {a.line}</td><td><button className="button compact" onClick={()=>openAsset(a.id)}>{a.name} · {a.id} ↗</button></td>
        <td>{a.source}</td><td>{signal.label}</td><td>{point?point.value+" "+signal.unit:"—"}</td>
        <td>{signal.default_approved} {signal.unit}</td><td>{status}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}
