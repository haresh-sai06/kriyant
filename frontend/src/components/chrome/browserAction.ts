import type {Step} from "./workflow";
import type {Confirm} from "./visibleActions";

function extension(command:Record<string,string>){
  return new Promise<string>((resolve,reject)=>{
    const id=crypto.randomUUID();
    function finish(){
      window.removeEventListener("message",receive);
      clearTimeout(timer);
    }
    function receive(event:MessageEvent){
      if(event.source!==window||event.origin!==location.origin||event.data?.channel!=="kriyant-result"||event.data.id!==id)return;
      finish();
      if(event.data.error)reject(Error(event.data.error));
      else resolve(event.data.result);
    }
    const timer=setTimeout(()=>{finish();reject(Error("No response. Connect the Kriyant dev extension and check the target tab."));},command.action==="status"?2200:22000);
    window.addEventListener("message",receive);
    window.postMessage({channel:"kriyant-control",id,command},location.origin);
  });
}

export async function browserAction(step:Step,confirm:Confirm){
  const [action,target]=step.target!.split("|");
  const site=await extension({action:"status"});
  await confirm(site+" · "+action+" "+target+(step.value?" with "+step.value:""),action!=="wait for");
  confirm.check();
  return extension({site,action,target,value:step.value||""});
}
