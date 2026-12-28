"use client";
import {useEffect,useRef,useState} from "react";
import {QRCodeSVG} from "qrcode.react";
import {enterpriseFetch} from "@/lib/enterpriseApi";

export function PhonePair({orgId,run}:{orgId:string;run:(message:string,send:(text:string,href?:string)=>void)=>Promise<void>}) {
  const socket=useRef<WebSocket|null>(null);
  const latest=useRef(run);
  latest.current=run;
  const [qr,setQr]=useState("");
  const [status,setStatus]=useState("");
  const [active,setActive]=useState(false);
  const mounted=useRef(true);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;socket.current?.close();socket.current=null;};
  },[]);
  async function pair(){
    setActive(true);
    setStatus("Requesting a one-time code…");
    try {
      const ticket=await enterpriseFetch<{ticket:string}>("/v1/enterprise/remote/ticket",{orgId,method:"POST"});
      if(!mounted.current)return;
      const ws=new WebSocket("wss://kriyant-dev-api.onrender.com/v1/enterprise/remote/ws");
      socket.current=ws;
      ws.onopen=()=>ws.send(JSON.stringify(ticket));
      let paired=false;
      ws.onmessage=e=>{
        if(socket.current!==ws)return;
        if(!paired){
          const data=JSON.parse(e.data);
          if(data.code){
            setQr(location.origin+"/remote.html#"+data.code);
            setStatus("Scan with your phone camera within 2 minutes. Only share with your own device.");
          } else if(data.connected){
            paired=true;
            setQr("");
            setStatus("Phone connected · 30 min maximum");
          }
          return;
        }
        void latest.current(e.data,(text,href)=>{
          if(ws.readyState===1)ws.send(JSON.stringify({text,href}));
        });
      };
      ws.onclose=()=>{
        if(socket.current!==ws)return;
        socket.current=null;
        setQr("");setActive(false);setStatus("Disconnected. Pair again to resume.");
      };
    } catch {setActive(false);setStatus("Pairing unavailable. Check your session and retry.");}
  }
  return <div>
    <button type="button" disabled={active&&!socket.current} onClick={()=>active?socket.current?.close():void pair()}>{active?"Disconnect phone":"Pair phone"}</button>
    <small style={{display:"block",marginBlock:6}}>{status}</small>
    {qr&&<QRCodeSVG value={qr} size={210} marginSize={4} title="Scan to control this workspace"/>}
  </div>;
}
