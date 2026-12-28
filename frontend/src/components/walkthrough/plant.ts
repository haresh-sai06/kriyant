import {layoutFloor, type FloorEdgeInput} from "../../lib/spatial/floor.ts";

const catalog = new Map(Object.entries({
  "AUTO-PRESS-01": "press",
  "AUTO-CNC-12": "cnc",
  "AUTO-ROBOT-04": "welding-arm",
  "AUTO-CONV-02": "roller-table",
  "PHARM-REACT-01": "bioreactor",
  "PHARM-TAB-02": "tablet-press",
  "PHARM-CONV-03": "blister-sealer",
  "TEX-LOOM-01": "loom",
  "TEX-LOOM-02": "loom",
  "TEX-CONV-01": "fabric-inspection",
  "FOOD-REACT-01": "mixer",
  "FOOD-CONV-02": "bottling",
  "FOOD-OVEN-01": "tunnel-oven",
  "ELEC-ROBOT-01": "pick-place",
  "ELEC-FURN-01": "reflow",
  "ELEC-CNC-02": "cnc",
  "STL-FURN-01": "arc-furnace",
  "STL-PRESS-02": "rolling-mill",
  "STL-CONV-01": "roller-table",
  "ENG-TURB-01": "gas-turbine",
  "ENG-TURB-02": "steam-turbine",
  "ENG-CONV-01": "fuel-feed",
  "WHS-RACK-01": "high-bay",
  "WHS-CONV-02": "sorter",
  "WHS-ROBOT-01": "palletizer"
}));
const families=new Set(["cnc", "press", "welding-arm", "homogenizer", "pick-place", "reflow", "fuel-feed", "gas-turbine", "inverter", "solar-array", "steam-turbine", "transformer", "wind-turbine", "bottling", "filler", "mixer", "packing", "pump", "network-switch", "server-rack", "bioreactor", "blister-sealer", "tablet-press", "wafer-loader", "elbow", "enclosure", "pipe", "roller-table", "tunnel-oven", "arc-furnace", "rolling-mill", "fabric-inspection", "loom", "spinning-frame", "forklift", "high-bay", "palletizer", "sorter", "clarifier", "membrane-bank"]);
type Node = {id:string;label:string;node_type:string;line_id?:string;parent_id?:string;archetype?:string;status?:string;properties?:{external_id?:string}};
export type Graph = {nodes:Node[]; edges:FloorEdgeInput[]};
const kinds: [RegExp,string][] = [
 [/cnc|machining cent/i,"cnc"], [/robot|weld(ing)? arm/i,"welding-arm"],
 [/stamping|\bpress\b/i,"press"], [/server/i,"server-rack"], [/loom/i,"loom"],
 [/reactor/i,"bioreactor"], [/furnace/i,"arc-furnace"], [/turbine/i,"gas-turbine"],
 [/pump/i,"pump"], [/mix|tank|vessel/i,"mixer"], [/homogeni/i,"homogenizer"],
 [/fill/i,"filler"], [/capper|bottl/i,"bottling"], [/pack|sealer/i,"packing"],
 [/conveyor|roller/i,"roller-table"], [/sort/i,"sorter"], [/pallet/i,"palletizer"], [/storage|rack/i,"high-bay"],
];

export function machineModel(n:Node){
 const exact=catalog.get(n.properties?.external_id?.toUpperCase()||"");
 const named=kinds.find(([pattern])=>pattern.test(n.label))?.[1];
 const declared=n.archetype?.toLowerCase()||"";
 if(exact)return exact;
 if(declared==="press"&&named)return named;
 return families.has(declared)?declared:named||kinds.find(([pattern])=>pattern.test(declared))?.[1]||"enclosure";
}

export function workspacePlant(graph:Graph){
 const lookup=new Map(graph.nodes.map(n=>[n.id,n]));
 const machines=graph.nodes.filter(n=>n.node_type==="asset").sort((a,b)=>a.id.localeCompare(b.id));
 const index=new Map(machines.map((n,i)=>[n.id,i+1]));
 const layout=layoutFloor(machines.map(n=>({
  id:n.id,code:n.id,name:n.label,lineId:n.line_id||null,lineLabel:lookup.get(n.line_id||"")?.label||null,
  verified:null,signal:"unknown" as const,warning:false,openIncidentIds:[],
 })),graph.edges);
 const positions=new Map(layout.placed.map(p=>[p.id,p]));
 const base=Math.max(0,...layout.placed.map(p=>p.z*1.6))+7;
 const areas:string[]=[],models:string[]=[];
 let loose=0;
 const assets=machines.map((n,i)=>{
  const line=lookup.get(n.line_id||"");
  const division=lookup.get(line?.parent_id||"")?.label||"Unassigned";
  if(!areas.includes(division))areas.push(division);
  const model=machineModel(n);
  if(!models.includes(model))models.push(model);
  const pos=positions.get(n.id);
  const point=pos?{x:pos.x*1.2,z:pos.z*1.6}:{x:(loose%8)*5,z:base+Math.floor(loose++/8)*6};
  return {...point,external:n.properties?.external_id,station:model,id:i+1,assetId:n.id,label:n.label||n.id,d:areas.indexOf(division),line:(line?.label||n.line_id||"Unassigned").replace(/^Line +/i,""),
   k:models.indexOf(model),warning:["warning","critical","watch"].includes(n.status||"")?"Reported "+n.status:""};
 });
 const edges=layout.links.map(e=>[index.get(e.source)!,index.get(e.target)!]);
 // Compact single chains follow production order. Branches retain their line lanes.
 const next=new Map(edges.map(([a,b])=>[a,b]));
 const targets=new Set(next.values());
 const route:number[]=[];
 let cursor=assets.find(a=>!targets.has(a.id))?.id;
 while(cursor&&!route.includes(cursor)){route.push(cursor);cursor=next.get(cursor)}
 const straight=assets.length>1&&assets.length<=8&&edges.length===assets.length-1&&
  route.length===assets.length&&machines.every(n=>n.line_id===machines[0].line_id);
 if(straight)route.forEach((id,i)=>{
  assets[id-1].x=(i-(assets.length-1)/2)*6.2;
  assets[id-1].z=0;
 });
 return {assets,edges,areas,models,demo:false,straight};
}
