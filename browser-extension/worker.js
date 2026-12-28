const dev="https://kriyant-dev.vercel.app";
async function detach(){
  const {tab}=await chrome.storage.session.get("tab");
  await chrome.storage.session.remove("tab");
  if(tab)await chrome.action.setBadgeText({tabId:tab.id,text:""}).catch(()=>{});
}
async function connectTab(target){
  const {tab}=await chrome.storage.session.get("tab");
  await detach();
  if(tab?.id===target.id || !target.url?.startsWith("https://"))return;
  const site=new URL(target.url).origin;
  if(site!==dev && /kriyant/i.test(site))return;
  await chrome.storage.session.set({tab:{id:target.id,site,expires:Date.now()+600000}});
  await chrome.action.setBadgeText({tabId:target.id,text:"ON"});
}
chrome.action.onClicked.addListener(connectTab);
chrome.tabs.onRemoved.addListener(async id=>{
  if((await chrome.storage.session.get("tab")).tab?.id===id)await detach();
});

async function interact({action,target,value,site}){
  if(location.origin!==site)return {error:"The connected site changed."};
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const end=Date.now()+14000;
  const names=el=>[el.innerText,el.getAttribute("aria-label"),el.placeholder,el.labels?.[0]?.innerText];
  const matches=el=>el.getClientRects().length&&!el.matches(":disabled")&&
    names(el).some(text=>text?.trim().toLowerCase()===target.toLowerCase());
  do {
    if(action==="wait for"){
      if(document.body.innerText.includes(target))return {result:"Found "+target+" on "+site};
    }else{
      const selector=action==="fill"?'input:not([type]),input[type=text],input[type=search],textarea':'button,[role=button],a[href],input[type=submit]';
      const controls=Array.from(document.querySelectorAll(selector)).filter(matches);
      if(controls.length>1)return {error:"Ambiguous browser control."};
      const el=controls[0];
      if(el){
        if(el.closest("form")?.querySelector('input[type=password],input[autocomplete^="cc-"]')||
           /password|passcode|otp|token|secret|credit.card|payment|credential|verification.code|api.key|one.time|bank.account/i.test([...names(el),el.name,el.autocomplete].join(" ")))
          return {error:"Use this sensitive control manually."};
        if(el.closest("a") && (el.closest("a").origin!==site||el.closest("a").target||el.closest("a").hasAttribute("download")))return {error:"Only same-site links in the connected tab are supported."};
        el.scrollIntoView({block:"center"});
        el.focus({preventScroll:true});
        el.animate([{outline:"4px solid #02d6a5",outlineOffset:"10px"},{outline:"3px solid #02d6a5",outlineOffset:"2px"}],{duration:780});
        await sleep(720);
        const box=el.getBoundingClientRect();
        if(!el.isConnected||!matches(el)||!el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)))return {error:"Control changed or is covered."};
        if(action==="click")el.click();
        else {
          if(el.readOnly)return {error:"Field is read only."};
          const proto=el instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
          Object.getOwnPropertyDescriptor(proto,"value").set.call(el,value);
          el.dispatchEvent(new Event("input",{bubbles:true}));
          if(el.value!==value)return {error:"Field did not accept value."};
        }
        return {result:(action==="click"?"Clicked ":"Filled ")+target+" on "+site};
      }
    }
    await sleep(260);
  }while(Date.now()<end);
  return {error:"No visible match for "+target};
}

async function control(command,sender){
  if(sender.origin!==dev||sender.frameId!==0)throw Error("Only Kriyant dev can request an action.");
  const {tab}=await chrome.storage.session.get("tab");
  if(!tab||tab.expires<Date.now()){await detach();throw Error("Connect an HTTPS tab using the extension icon.");}
  if(tab.id===sender.tab.id)throw Error("Choose a different target tab.");
  if(command.action==="status")return {result:tab.site};
  if(command.site!==tab.site||!["click","fill","wait for"].includes(command.action)||!command.target)throw Error("Check the connected site and command.");
  await chrome.tabs.update(tab.id,{active:true});
  try {
    const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:interact,args:[command]});
    return frame.result||{error:"Tab navigated before confirmation. Check the result."};
  }finally{
    await chrome.tabs.update(sender.tab.id,{active:true}).catch(()=>{});
  }
}
chrome.runtime.onMessage.addListener((command,sender,reply)=>{
  control(command,sender).then(reply,error=>reply({error:error.message}));
  return true;
});
