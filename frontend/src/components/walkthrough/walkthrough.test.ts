import {test} from "node:test";
import assert from "node:assert/strict";
import {workspacePlant} from "./plant.ts";
import {summarize} from "./monitor.js";
import {answer,operationFor} from "./voice.js";

test("catalog match, separate lines, shared targets and no inferred edges",()=>{
 const nodes=["a","b","c","d"].map((id,i)=>({id,node_type:"asset",label:id,line_id:i<2?"x":"y",
  properties:{external_id:i===0?"AUTO-ROBOT-04":""}}));
 const edges=[["a","b"],["a","c"],["b","c"],["c","a"],["c","d"]].map(([source,target],i)=>({
   id:String(i),source,target,relation:i===4?"contains":"feeds"
 }));
 const graph=workspacePlant({nodes,edges});
 assert.equal(graph.models[graph.assets[0].k],"welding-arm");
 assert.equal(graph.models[graph.assets[3].k],"enclosure");
 assert.equal(graph.edges.length,4);
 assert.equal(new Set(graph.assets.map(a=>[a.x,a.z].join())).size,4);
 assert.ok(graph.edges.every(([a,b])=>a!==4&&b!==4));
});

test("UTC, late, bad and missing samples cannot generate false current trends",()=>{
 const now=Date.parse("2026-12-28T08:00:04Z");
 const rows=Array.from({length:5},(_,i)=>({signal_name:"flow",quality:"good",value:i,unit:"l/s",recorded_at:"2026-12-28T08:00:0"+i}));
 assert.match(summarize(rows,[],now).forecast,/5.00 l\/s/);
 assert.match(summarize(rows,[],now+16000).signals,/stale/);
 assert.doesNotMatch(summarize(rows,[],now+16000).forecast,/estimate/);
 assert.match(summarize([],[],now).signals,/No telemetry/);
 rows[2].quality="bad";
 assert.doesNotMatch(summarize(rows,[],now).forecast,/linear estimate/);
 assert.match(summarize([], [{signal_name:"flow",rul_hours:0}],now).forecast,/0.0 h/);
});

test("a model response cannot operate equipment and cyclic graph visits each ID once",()=>{
 const machines=[{id:1,up:[2],down:[2]},{id:2,up:[1],down:[1]}];
 const world={selected:()=>machines[0],by:new Map(machines.map(m=>[m.id,m])),label:()=> "pump",show:()=>{}};
 assert.match(answer({operation:"impact"},"stop pump 1",world),/cannot control/);
 assert.match(answer({operation:"impact"},"what if pump 1 stops?",world),/1 downstream/);
});

test("generic or default press metadata preserves four distinct station models",()=>{
 const nodes=["Stamping Press 01","CNC Machining Center 12","Weld Robot Arm 04","Chassis Transfer Conveyor 02"]
  .map((label,i)=>({id:String(i),label,node_type:"asset",archetype:i%2?"press":"machine"}));
 const {models,assets,edges}=workspacePlant({nodes,edges:[]});
 assert.deepEqual(assets.map(m=>models[m.k]),["press","cnc","welding-arm","roller-table"]);
 assert.equal(edges.length,0);
});

import {simulateStop,describeStop} from "./failure.js";
test("alternative supply, cycles and shared branches do not inflate the stopped count",()=>{
 const by=new Map([1,2,3,4,5,6].map(id=>[id,{id,up:[] as number[],down:[] as number[]}]));
 for(const [a,b] of [[1,2],[1,3],[2,4],[3,4],[5,3],[4,6],[6,4]]){
  by.get(a)!.down.push(b);by.get(b)!.up.push(a);
 }
 const result=simulateStop(by,1);
 assert.deepEqual([...result.blocked],[2]);
 assert.deepEqual([...result.exposed],[3,4,6]);
 assert.ok(!result.affected.has(5));
 assert.match(describeStop(result,by,(m:{id:number})=>String(m.id),false),/3 more/);
});
test("only saved chains create transfer belts, independent of industry",()=>{
 const nodes=["Packaging","Milling","Mixing","Baking"].map((label,i)=>({
  id:String(i),label,node_type:"asset",line_id:"a"
 }));
 assert.deepEqual(workspacePlant({nodes,edges:[]}).edges,[]);
 const edges=[[1,2],[2,3],[3,0]].map(([a,b],i)=>({id:String(i),source:String(a),target:String(b),relation:"feeds"}));
 const plant=workspacePlant({nodes,edges});
 assert.equal(plant.straight,true);
 assert.ok(plant.assets[0].x>plant.assets[3].x);
 edges[1].source="1";
 assert.equal(workspacePlant({nodes,edges}).straight,false);
});

test("follow-up preserves supply direction while explicit questions override it",()=>{
 const previous=operationFor({operation:"inputs"},"Which machines does pump 8 supply?",null);
 assert.equal(previous,"outputs");
 assert.equal(operationFor({operation:"inputs"},"What about pump 11?",previous),"outputs");
 assert.equal(operationFor({operation:"outputs"},"Who feeds pump 11?",previous),"inputs");
 assert.equal(operationFor({operation:"forecast"},"What about the forecast for 11?",previous),"forecast");
});
