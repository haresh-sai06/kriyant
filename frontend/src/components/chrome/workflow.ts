import {activate,clickNamed,fillField,openView,pause,simulate,type Confirm} from "./visibleActions";

export const routes = {
  home:"/", machine:"/machine-twin", process:"/process-twin", experience:"/experience-twin",
  factory:"/factory", workspace:"/organisation", incidents:"/incidents", handover:"/handover",
  automations:"/agent-studio", integrations:"/integrations", inventory:"/inventory", operations:"/operations",
  intelligence:"/intelligence", administration:"/administration", connections:"/ops/connections",
} as const;
export type Step={action:string;target?:string;value?:string};
export const example="Onboard Acme | Chennai | Line 1; generate Haas VF-2 CNC; start stream; inject bearing drift; check forecast; start all three simulators; open factory";

function parseOne(text:string):Step[]|undefined {
  const match=(pattern:RegExp)=>text.match(pattern);
  if(/\b(and|then) (?:open|start|stop|create|generate|turn|inject|check|show|save|go|navigate|enable|disable)\b/i.test(text))return undefined;
  let m=match(/^(?:onboard|create workspace) (IT: )?([^|]+)\|([^|]+)\|([^|]+)$/i);
  if(m)return [{action:"onboard",target:m[1]?"it":"manufacturing",value:m.slice(2).map(v=>v.trim()).join("|")}];
  m=match(/^(?:generate|synthesize) (?:a |an )?(.+?)(?: (?:3d )?twin)?$/i);
  if(m)return [{action:"generate",value:m[1]}];
  m=match(/^(?:turn |switch )?(on|off|start|stop) (?:the )?(machine|process|experience|all(?: three| 3)?|stream)(?: twin)?(?: demo)?(?: simulators?| simulations?| twins)?$/i);
  const tail=match(/^(?:turn |switch )?(machine|process|experience|stream)(?: twin)?(?: demo)?(?: simulator| simulation)? (on|off)$/i);
  if(m||tail){
    const key=(m?m[2]:tail![1]).toLowerCase();
    const value=/^(on|start)$/i.test(m?m[1]:tail![2])?"on":"off";
    if(key==="stream")return [{action:"stream",value}];
    return (key.startsWith("all")?["machine","process","experience"]:[key]).map(target=>({action:"simulate",target,value}));
  }
  if(/^inject (?:simulated )?bearing drift$/i.test(text))return [{action:"drift"}];
  if(/^(?:check|show|wait for) (?:the )?(?:failure |rul )?(forecast|prediction)s?$/i.test(text))return [{action:"forecast"}];
  m=match(/^(fill|select) (.+?) with (.+)$/i);
  if(m)return [{action:m[1].toLowerCase(),target:m[2],value:m[3]}];
  m=match(/^(click|wait for) (.+)$/i);
  if(m)return [{action:m[1].toLowerCase()==="click"?"click":"wait",target:m[2]}];
  m=match(/^(?:list|show|inspect) (?:the )?(?:current )?(machines|orders|shifts|lessons|sops|incidents)$/i);
  if(m){
    const records:Record<string,string>={machines:"machine",orders:"process",shifts:"process",lessons:"experience",sops:"experience",incidents:"incidents"};
    return [{action:"inspect",target:records[m[1].toLowerCase()]}];
  }
  const target=text.toLowerCase().replace(/^(open|show|go to) (the )?(3d )?/,"").replace(/ twin$/,"");
  if(Object.hasOwn(routes,target))return [{action:"navigate",target}];
}

export function parseCommands(prompt:string){
  const steps:Step[]=[];
  for(const part of prompt.split(/\s*(?:;|\n|,?\s+(?:and )?then\s+)\s*/i).filter(Boolean)){
    const found=parseOne(part.trim().replace(/\.$/,""));
    if(!found)return undefined;
    steps.push(...found);
  }
  return steps.length?steps:undefined;
}

export function validate(steps:Step[],phone:boolean){
  if(!steps.length||steps.length>24)throw Error("Use between 1 and 24 steps.");
  for(const [i,{action,target="",value=""}] of steps.entries()){
    const ok=action==="onboard"? !phone && i===0 && ["it","manufacturing"].includes(target) && value.split("|").length===3 && value.split("|").every(v=>v.trim()&&v.length<=120)
      : action==="navigate"? Object.hasOwn(routes,target)
      : action==="inspect"? ["machine","process","experience","incidents"].includes(target)
      : action==="simulate"? ["machine","process","experience"].includes(target)&&["on","off"].includes(value)
      : action==="stream"? ["on","off"].includes(value)
      : action==="generate"? value.trim()
      : ["click","wait"].includes(action)?target.trim()
      : ["fill","select"].includes(action)?target.trim()&&value.trim()
      : ["drift","forecast"].includes(action);
    if(!ok)throw Error("Check step "+(i+1)+" ("+action+"). Create workspaces from the desktop assistant.");
  }
}

export const label=({action,target,value}:Step)=>[action,target?.replace("|"," "),value?.replaceAll("|"," / ")].filter(Boolean).join(" ");

async function wait<T>(confirm:Confirm,read:()=>T|null|undefined|false,reason:string,timeout=25000):Promise<T>{
  const end=Date.now()+timeout;
  do{
    confirm.check();
    const error=document.querySelector('main [aria-label="3D model preview"] [role=alert]');
    if(error)throw Error(error.textContent||reason);
    const result=read();
    if(result)return result;
    await pause(220);
  }while(Date.now()<end);
  throw Error(reason);
}

export async function perform(step:Step,confirm:Confirm,push:(href:string)=>void,driftTimes:Map<string,number>){
  const {action,target="",value=""}=step;
  const find=(selector:string)=>document.querySelector<HTMLElement>("main "+selector);
  const button=(selector:string)=>wait(confirm,()=>find(selector+":not(:disabled)"),"Control unavailable. Check the selected machine and permissions.");
  const feed=()=>find("[data-machine-id]")?.dataset;
  if(action==="navigate"){
    await openView(routes[target as keyof typeof routes],confirm,push);
    return "Opened "+target;
  }
  if(action==="simulate"){
    await simulate(target,value==="on",confirm,push);
    return target+" simulation is "+value;
  }
  if(action==="generate"){
    await openView(routes.machine,confirm,push);
    const previous=feed()?.machineId;
    await clickNamed("Synthesize New 3D Twin",confirm);
    await fillField("Equipment description",value,confirm);
    await activate(await button("[data-preview-twin]"),confirm,"Generate preview for "+value);
    await activate(await button("[data-save-twin]"),confirm,"Save generated twin for "+value);
    const id=await wait(confirm,()=>!find("[data-save-twin]")&&feed()?.machineId!==previous&&feed()?.machineId,"Could not verify the saved twin. Check the fleet before retrying.");
    return "Saved "+value+" · "+id;
  }
  if(["stream","drift","forecast"].includes(action)){
    if(location.pathname!==routes.machine)await openView(routes.machine,confirm,push);
    const id=await wait(confirm,()=>feed()?.machineId,"Select a machine first.");
    const same=()=>{if(feed()&&feed()?.machineId!==id)throw Error("Selected machine changed.");return feed()?.machineId===id;};
    if(action==="stream"){
      const selector='[aria-label="Selected machine stream"]';
      const toggle=await button(selector);
      const state=String(value==="on");
      if(same()&&toggle.getAttribute("aria-checked")!==state)await activate(toggle,confirm,"Turn "+id+" stream "+value);
      await wait(confirm,()=>same()&&find(selector)?.getAttribute("aria-checked")===state&&(value==="off"||feed()?.feed==="Connected"),"Stream change or fresh readings not confirmed.");
      return value==="on"?"Connected · fresh readings for "+id:"Paused "+id;
    }
    if(action==="drift"){
      await button('[data-fault="bearing_drift"]');
      if(!same())throw Error("Select the machine again.");
      await clickNamed("Bearing Drift",confirm);
      await wait(confirm,()=>same()&&find('[data-fault="bearing_drift"]')?.dataset.applied==="true","Drift was not confirmed.");
      driftTimes.set(id,Date.now());
      return "Applied simulated bearing drift";
    }
    const drift=driftTimes.get(id);
    await confirm(drift?"Wait for fresh readings after drift and a new forecast":"Wait for remaining useful life forecast",false);
    const hours=await wait(confirm,()=>{
      const row=find("[data-rul]")?.dataset;
      if(!same()||!row?.rul)return false;
      // At 2 s per sample allow eight new simulated readings before quoting the estimate.
      if(drift && (Number(row.sample)<drift+16000 || feed()?.feed!=="Connected"))return false;
      return row.rul;
    },"No fresh forecast yet. Check live readings.",60000);
    return "Estimated remaining life · "+hours+" h";
  }
  if(action==="click"){await clickNamed(target,confirm);return "Clicked "+target;}
  if(action==="fill"){await fillField(target,value,confirm);return "Filled "+target;}
  if(action==="select"){
    const matches=Array.from(document.querySelectorAll<HTMLSelectElement>("main select")).filter(el=>el.offsetWidth&&!el.disabled&&[el.name,el.getAttribute("aria-label"),el.labels?.[0]?.firstChild?.textContent].some(n=>n?.trim()===target));
    const select=matches[0];
    const option=Array.from(select?.options??[]).find(o=>!o.disabled&&o.text.trim()===value);
    if(matches.length!==1||!option)throw Error("Choose one visible dropdown and exact option.");
    await activate(select,confirm,"Choose "+value+" in "+target);
    select.value=option.value;
    select.dispatchEvent(new Event("change",{bubbles:true}));
    await pause(300);
    if(select.value!==option.value)throw Error("Option not accepted.");
    return "Selected "+value;
  }
  if(action==="wait"){
    await confirm("Wait for "+target,false);
    await wait(confirm,()=>document.querySelector("main")?.innerText.includes(target),"Text did not appear · "+target);
    return "Found "+target;
  }
  throw Error("Unsupported action.");
}
