import {useEffect,useRef,useState} from "react";
import {enterpriseFetch} from "@/lib/enterpriseApi";

export function useAssistantVoice(scope:string,orgId:string,language:string){
  const [stream,setStream]=useState<MediaStream|null>(null);
  const [phase,setPhase]=useState("Ready");
  const [notice,setNotice]=useState("");
  const job=useRef<AbortController|null>(null);
  const recorder=useRef<MediaRecorder|null>(null);
  const waiting=phase==="Connecting"||phase==="Transcribing";

  function stop(){
    job.current?.abort();
    recorder.current=null;
    setStream(null);
    setPhase("Ready");
  }
  useEffect(()=>{
    stop();setNotice("");
    return ()=>job.current?.abort();
  },[scope,language]);

  async function say(text:string){
    if(!text.trim())return;
    stop();setNotice("");
    const controller=job.current=new AbortController();
    const signal=controller.signal;
    let rest=text.trim();
    try{
      while(rest){
        setPhase("Preparing audio");
        const boundary=rest.length<=460?rest.length:Math.max(rest.lastIndexOf(" ",460),rest.lastIndexOf("\n",460));
        const end=boundary>0?boundary:460;
        const part=rest.slice(0,end);
        rest=rest.slice(end).trimStart();
        const result=await enterpriseFetch<{audio_base64:string}>("/v1/enterprise/assistant/speak",{
          method:"POST",orgId,signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),
          body:JSON.stringify({text:part,language_code:language})
        });
        if(signal.aborted)return;
        const player=new Audio("data:audio/wav;base64,"+result.audio_base64);
        player.playbackRate=1.08;
        await new Promise<void>((resolve,reject)=>{
          const halt=()=>{player.pause();resolve()};
          signal.addEventListener("abort",halt,{once:true});
          player.onended=()=>{signal.removeEventListener("abort",halt);resolve()};
          player.onerror=reject;
          player.onplaying=()=>setPhase("Speaking");
          player.play().catch(reject);
        });
        if(signal.aborted)return;
      }
    }catch{
      if(!signal.aborted)setNotice("Audio unavailable. Try Replay or open History.");
    }finally{if(!signal.aborted)setPhase("Ready")}
  }

  async function listen(submit:(text:string)=>void){
    if(recorder.current?.state==="recording"){recorder.current.stop();return}
    if(waiting)return;
    stop();setNotice("");setPhase("Connecting");
    const controller=job.current=new AbortController(),signal=controller.signal;
    let input:MediaStream|undefined;
    let timer:number|undefined, meter:number|undefined, context:AudioContext|undefined;
    function release(){
      window.clearTimeout(timer);window.clearInterval(meter);
      input?.getTracks().forEach(t=>t.stop());
      if(context){void context.close().catch(()=>{});context=undefined}
    }
    try{
      input=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
      if(signal.aborted){release();return}
      const rec=recorder.current=new MediaRecorder(input);
      const chunks:Blob[]=[];
      signal.addEventListener("abort",()=>{
        rec.onstop=null;
        if(rec.state==="recording")rec.stop();
        release();
      },{once:true});
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
      rec.onerror=()=>{if(!signal.aborted){stop();setNotice("Recording failed. Try typing instead.")}};
      rec.onstop=async()=>{
        release();
        if(signal.aborted)return;
        recorder.current=null;setStream(null);setPhase("Transcribing");
        try{
          const form=new FormData();
          const type=rec.mimeType||chunks[0]?.type||"audio/webm";
          form.append("file",new Blob(chunks,{type}),"question."+(type.includes("mp4")?"mp4":type.includes("ogg")?"ogg":"webm"));
          form.append("language_code",language);
          const data=await enterpriseFetch<{transcript:string}>("/v1/enterprise/assistant/listen",{
            orgId,method:"POST",body:form,signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])
          });
          if(!signal.aborted){setPhase("Ready");submit(data.transcript)}
        }catch{if(!signal.aborted){setPhase("Ready");setNotice("Couldn’t recognize that. Speak again or type.")}}
      };
      rec.start();setStream(input);setPhase("Listening");
      const finish=()=>{if(rec.state==="recording")rec.stop()};
      timer=window.setTimeout(finish,20000);
      // Send after a pause in speech. A second tap also ends the turn.
      try{
        context=new AudioContext();
        const analyser=context.createAnalyser();
        context.createMediaStreamSource(input).connect(analyser);
        const samples=new Float32Array(analyser.fftSize);
        let last=0,hits=0;
        meter=window.setInterval(()=>{
          analyser.getFloatTimeDomainData(samples);
          if(samples.some(v=>Math.abs(v)>.045)){last=performance.now();hits++}
          if(hits>=3&&performance.now()-last>1350)finish();
        },80);
      }catch{/* manual stop and timeout still work */}
    }catch{
      release();
      if(!signal.aborted){stop();setNotice("Microphone unavailable. Check permission or type your question.")}
    }
  }
  return {stream,phase,notice,waiting,listen,say,stop};
}
