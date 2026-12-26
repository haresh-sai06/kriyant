"use client";

import { useState } from "react";
import Link from "next/link";
import { ReactFlow, Background, Controls } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { MonitoringRule, WorkspacePayload, SensorReading } from "@/lib/api";
import "./studio.css";

export function RulePlan({rule:r}:{rule:MonitoringRule}) {
  const stages = [
    ["Trigger", [r.metric?.replaceAll("_"," ") || "Select signal",r.operator,r.threshold ?? "Missing limit",r.unit].join(" ")],
    ["Duration", r.duration_seconds ? r.duration_seconds+" s continuous" : "Missing duration"],
    ["Evidence", "Reviewed lessons, repairs and stock"],
    ["Actions", r.actions_json.join(", ").replaceAll("_"," ") || "Missing actions"]
  ];
  const nodes = stages.map(([title,value],i)=>({
    id:String(i),position:{x:0,y:i*105},style:{width:255},
    data:{label:<><strong>{title}</strong><div>{value}</div></>}
  }));
  const edges = nodes.slice(1).map(({id},i)=>({id,source:String(i),target:id}));
  return <div className="plan">
    <div style={{height:385}}>
      <ReactFlow key={r.id} nodes={nodes} edges={edges} fitView nodesDraggable={false}
        nodesConnectable={false} zoomOnScroll={false} minZoom={0.25}>
        <Background/><Controls showInteractive={false}/>
      </ReactFlow>
    </div>
    <details><summary>Rule as a list</summary><ol>{stages.map(([k,v])=><li key={k}><strong>{k}</strong> {v}</li>)}</ol></details>
  </div>
}

const time = (r:SensorReading)=>Date.parse(r.recorded_at);
export function Factory({data}:{data:WorkspacePayload}) {
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("All");
  const machine=data.machine;
  const rows=Object.entries(machine.approved_limits).map(([metric,spec])=>{
    const reading=data.readings.filter(r=>r.metric===metric).at(-1);
    const active=data.rules.find(r=>r.status==="active" && r.metric===metric);
    const limit=active?.threshold ?? spec.default_approved;
    const unknown=!reading || ["bad","uncertain"].includes(reading.source) || Date.now()-time(reading)>15000;
    const above=reading && (active?.operator===">="?reading.value>=limit:reading.value>limit);
    const state=unknown?"Unknown":above?"Above limit":"Normal";
    const owners=data.incidents.filter(i=>i.status==="open" && i.metric===metric).map(i=>i.owner_name || "Unassigned");
    const owner=owners.join(", ") || "No open incident";
    return {metric,spec,reading,limit,state,owner,priority:Number(unknown)*2+Number(owners.includes("Unassigned"))};
  }).sort((a,b)=>b.priority-a.priority);
  return <section className="panel ledger">
    <div className="panel-head"><h2>Line signals</h2><small>10 s cadence · Unknown after 15 s</small></div>
    <div className="inline wrap">
      <input aria-label="Filter line or signal" placeholder="Line, asset, signal or owner" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="Signal status" value={filter} onChange={e=>setFilter(e.target.value)}>{["All","Unknown","Above limit","Normal","Unassigned"].map(v=><option key={v}>{v}</option>)}</select>
    </div>
    <div className="scrollGrid"><table><thead><tr>{["Line / asset","Signal","State","Last value","Limit","Sample time","Owner"].map(k=><th key={k}>{k}</th>)}</tr></thead>
    <tbody>{rows.filter(r=>[machine.line,machine.id,r.metric,r.spec.label,r.owner].join(" ").toLowerCase().includes(query.trim().toLowerCase()) && (filter==="All" || r.state===filter || r.owner.includes(filter))).map(({metric,spec,reading,limit,state,owner})=>
      <tr key={metric}><td><Link href={"/machine#"+metric}>{machine.line} / {machine.id}</Link></td><td>{spec.label||metric}</td><td><strong>{state}</strong></td><td>{reading?reading.value+" "+spec.unit:"No sample"}</td><td>{limit} {spec.unit}</td><td>{reading?new Date(time(reading)).toLocaleString():"Never"}</td><td>{owner}</td></tr>)}</tbody></table></div>
  </section>
}

export function History({data}:{data:WorkspacePayload}) {
  return <>{Object.entries(data.machine.approved_limits).map(([metric,spec])=>{
    const points=data.readings.filter(r=>r.metric===metric);
    const limit=data.rules.find(r=>r.status==="active"&&r.metric===metric)?.threshold??spec.default_approved;
    const max=Math.max(limit,...points.map(p=>p.value))*1.1;
    const start=points.length?time(points[0]):0;
    const span=Math.max(10000,points.length?time(points[points.length-1])-start:0);
    const x=(p:SensorReading)=>5+590*(time(p)-start)/span;
    const y=(v:number)=>115-110*v/max;
    const gap=(i:number)=>i>0?(time(points[i])-time(points[i-1]))/1000:0;
    return <div className="ledger" id={metric} key={metric}>
      <h3>{spec.label||metric}</h3><small>Limit {limit} {spec.unit} · {points.length} samples</small>
      {!points.length?<p>Unknown · No readings</p>:<>
      <svg viewBox="0 0 600 120" role="img" aria-label="Signal history with breaks for missing readings">
        <path d={"M5 "+y(limit)+" h590"} stroke="currentColor" strokeDasharray="5 5" opacity=".5"/>
        {points.map((p,i)=><g key={p.id}>
          {i>0 && gap(i)<=15 && ![p.source,points[i-1].source].some(s=>["bad","uncertain"].includes(s)) && <line x1={x(points[i-1])} y1={y(points[i-1].value)} x2={x(p)} y2={y(p.value)} stroke="currentColor"/>}
          <circle cx={x(p)} cy={y(p.value)} r="2.6" fill="currentColor"><title>{new Date(time(p)).toLocaleString()} · {p.value} {spec.unit}</title></circle>
        </g>)}
      </svg>
      <details><summary>Readings table · {points.filter((_,i)=>gap(i)>15).length} gaps</summary>
        <div className="scrollGrid"><table><thead><tr><th>Local time</th><th>{spec.unit}</th><th>Interval</th></tr></thead><tbody>
          {points.map((p,i)=><tr key={p.id}><td>{new Date(time(p)).toLocaleString()}</td><td>{p.value}</td><td>{["bad","uncertain"].includes(p.source)?"Unknown · "+p.source+" ":gap(i)>15?"Unknown · gap ":""}{i?gap(i)+" s":"Start"}</td></tr>)}
        </tbody></table></div></details></>}
    </div>
  })}</>
}
