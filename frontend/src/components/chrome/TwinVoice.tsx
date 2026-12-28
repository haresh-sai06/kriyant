"use client";
import {createContext,useContext,useEffect,useRef} from "react";
import {Mic} from "lucide-react";

type VoiceBridge={open:()=>void; current:()=>string; register:(read:()=>string)=>()=>void};
export const TwinVoiceContext=createContext<VoiceBridge|null>(null);

export function TwinVoice({snapshot,className}:{snapshot:object;className:string}){
  const bridge=useContext(TwinVoiceContext);
  const data=useRef(snapshot);
  data.current=snapshot;
  useEffect(()=>bridge?.register(()=>JSON.stringify(data.current).slice(0,2400)),[bridge]);
  if(!bridge)return null;
  return <button type="button" className={className} onClick={bridge.open}
    title="Start voice input with the current twin in context">
    <Mic size={15}/> Ask Sarvam
  </button>;
}
