window.addEventListener("message",async event=>{
  if(event.source!==window||event.origin!==location.origin||event.data?.channel!=="kriyant-control")return;
  const {id,command}=event.data;
  let response;
  try {response=await chrome.runtime.sendMessage(command);}
  catch {response={error:"Reload Kriyant to reconnect the extension."};}
  window.postMessage({channel:"kriyant-result",id,...response},location.origin);
});
