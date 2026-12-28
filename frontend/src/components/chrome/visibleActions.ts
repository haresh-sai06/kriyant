export type Confirm = ((label: string, change: boolean) => Promise<void>) & {check:()=>void};
export const pause = (ms:number) => new Promise<void>(resolve=>setTimeout(resolve,ms));

export async function until<T>(find:()=>T | undefined | null | false, reason:string):Promise<T> {
  const end=Date.now()+15000;
  do {
    const result=find();
    if(result) return result;
    await pause(180);
  } while(Date.now()<end);
  throw new Error(reason);
}

export async function activate(element:HTMLElement, confirm:Confirm, label:string, change=true, verify?:()=>void) {
  await confirm(label,change);
  const panel=document.querySelector('[aria-label="Ask the workspace assistant"]');
  element.scrollIntoView({block:"center",inline:"nearest"});
  element.focus({preventScroll:true});
  const hint=element.animate([{outline:"3px solid #16c9ab",outlineOffset:"9px"},{outline:"3px solid #16c9ab",outlineOffset:"2px"}],{duration:570,fill:"forwards"});
  await pause(580);
  hint.cancel();
  confirm.check();
  if(!panel?.isConnected)throw new Error("Assistant closed.");
  if(!element.isConnected || element.matches(":disabled")) throw new Error("Control unavailable. Check the current page.");
  const r=element.getBoundingClientRect();
  const pulse=document.createElement("div");
  pulse.style.cssText="position:fixed;z-index:10000;pointer-events:none;border:3px solid #13d9ae;border-radius:50%;width:32px;height:32px;left:"+(r.left+r.width/2-16)+"px;top:"+(r.top+r.height/2-16)+"px";
  document.body.appendChild(pulse);
  pulse.animate([{transform:"scale(.3)"},{transform:"scale(2)",opacity:0}],{duration:470}).onfinish=()=>pulse.remove();
  verify?.();
  element.click();
}

export async function openView(href:string,confirm:Confirm, push:(href:string)=>void) {
  const link=Array.from(document.querySelectorAll<HTMLAnchorElement>(".kr-header a")).find(a=>a.getAttribute("href")===href && a.offsetWidth);
  if(link) await activate(link,confirm,"Open "+(link.innerText||href),false);
  else {
    await confirm("Open "+href,false);
    push(href);
  }
  await until(()=>location.pathname+location.search===href,"Could not confirm navigation.");
  await pause(350);
}

export async function simulate(twin:string,on:boolean,confirm:Confirm,push:(href:string)=>void) {
  await openView("/"+twin+"-twin",confirm,push);
  const findSwitch=()=>document.querySelector<HTMLButtonElement>('main [aria-label="'+twin+' demo simulator"]');
  const control=await until(()=>findSwitch() || document.querySelector<HTMLButtonElement>('main [data-demo-load]'),"Demo unavailable.");
  if(control.hasAttribute("data-demo-load")&&!on)return;
  if(control.hasAttribute("data-demo-load")) await activate(control,confirm,"Load the three-twin CNC demo");
  const toggle=await until(()=>findSwitch(),"Create a site and line before starting the demo.");
  if(toggle.getAttribute("aria-checked")!==String(on)) await activate(toggle,confirm,"Turn "+twin+" simulation "+(on?"on":"off"));
  await until(()=>findSwitch()?.getAttribute("aria-checked")===String(on),"Could not confirm the switch. Check permissions.");
}

export async function onboard(names:string[],it:boolean,confirm:Confirm,push:(href:string)=>void,created:(id:string)=>void) {
  if(names.length!==3 || names.some(n=>!n || n.length>120)) throw new Error("Enter the company, site and production line.");
  if(!document.querySelector(".kr-setup")) await openView("/?view=new",confirm,push);
  const form=await until(()=>document.querySelector<HTMLFormElement>(".kr-setup form"),"Setup did not open.");
  await activate(form.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")[it?1:0],confirm,it?"Choose IT":"Choose manufacturing",false);
  await pause(150);
  for(const [i,name] of ["org","site","line"].entries()){
    const input=form.querySelector<HTMLInputElement>('input[name="'+name+'"]')!;
    await activate(input,confirm,"Enter "+names[i],false);
    input.value=names[i];
    input.dataset.assistantValue=names[i];
    input.dispatchEvent(new Event("input",{bubbles:true}));
  }
  const saved=(e:Event)=>created((e as CustomEvent<string>).detail);
  form.addEventListener("workspace-created",saved,{once:true});
  try {
    await activate(form.querySelector("button.solid")!,confirm,"Create workspace "+names.join(" / "),true,()=>{
      const fields=new FormData(form);
      if(["org","site","line"].some((k,i)=>fields.get(k)!==names[i])||
         form.querySelectorAll("button[aria-pressed]")[it?1:0]?.getAttribute("aria-pressed")!=="true")
        throw Error("The setup changed during review. Check the three fields and request onboarding again.");
    });
  await until(()=>{
    const error=form.querySelector('[role="alert"]');
    if(error) throw new Error(error.textContent||"Setup failed.");
    return !form.isConnected;
  },"Workspace creation still pending. Check Home before retrying.");
  } finally {form.removeEventListener("workspace-created",saved);}
}

export async function clickNamed(label:string,confirm:Confirm) {
  const matches=Array.from(document.querySelectorAll<HTMLElement>("main button,main a[href],.kr-header nav a")).filter(el=>{
    if(!el.offsetWidth || el.matches(":disabled") || el.closest(".ent-term-dock")) return false;
    if(el instanceof HTMLAnchorElement && (el.origin!==location.origin || el.target || el.download)) return false;
    return [el.innerText,el.getAttribute("aria-label")].some(t=>t?.trim().toLowerCase()===label.toLowerCase());
  });
  if(matches.length!==1) throw new Error(matches.length?"Multiple controls match. Choose a unique label.":"No visible control with that label.");
  await activate(matches[0],confirm,"Click "+label);
  await pause(400);
}

export async function fillField(label:string,value:string,confirm:Confirm) {
  const fields=Array.from(document.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>(
    'main input[type=text],main input:not([type]),main input[type=number],main input[type=search],main textarea'
  )).filter(el=>{
    if(!el.offsetWidth||el.disabled||el.readOnly||el.closest(".ent-term-dock"))return false;
    const names=[el.name,el.placeholder,el.getAttribute("aria-label"),el.labels?.[0]?.innerText];
    if(/password|token|secret|credential|api.?key|private.?key/i.test(names.join(" ")))return false;
    return names.some(name=>name?.trim().toLowerCase()===label.toLowerCase());
  });
  if(fields.length!==1)throw new Error("Choose a unique visible, non-sensitive field label.");
  const input=fields[0];
  await activate(input,confirm,"Fill "+label+" with "+value);
  const proto=input instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto,"value")!.set!.call(input,value);
  input.dispatchEvent(new Event("input",{bubbles:true}));
  await pause(200);
  if(input.value!==value)throw new Error("The field did not accept that value.");
}
