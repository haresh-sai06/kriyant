import {useEffect, useRef, useState} from "react";
import {Minus, Plus, RotateCcw, Orbit} from "lucide-react";
import type {mountPress} from "./press";
import type {SensorReading} from "@/lib/api";

export function Press({high}:{high:boolean}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useRef<ReturnType<typeof mountPress> | null>(null);
  const alarm = useRef(high);
  useEffect(()=>{alarm.current=high;model.current?.signal(high)},[high]);
  const [fallback,setFallback] = useState(false);
  useEffect(()=>{
    let active=true;
    import("./press").then(({mountPress})=>{
      if(active && canvas.current) { model.current=mountPress(canvas.current); model.current.signal(alarm.current); }
    }).catch(()=>{if(active)setFallback(true)});
    return ()=>{active=false; model.current?.dispose();model.current=null};
  },[]);
  return <div className="viewport">
    {fallback ? <div className="still" role="img" aria-label="Static view of the hydraulic press"/> :
    <canvas ref={canvas} tabIndex={0} aria-label="Hydraulic press. Drag or use arrow keys to rotate"
      onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))model.current?.rotate(e.movementX,e.movementY)}}
      onKeyDown={e=>{
        if(e.key.startsWith("Arrow")){
          e.preventDefault();
          model.current?.rotate(e.key==="ArrowRight"?10:e.key==="ArrowLeft"?-10:0,e.key==="ArrowUp"?10:e.key==="ArrowDown"?-10:0);
        }
      }}/>}
    {!fallback && <div className="modeltools"><Orbit size={16}/> Drag to orbit
      <button aria-label="Zoom out" onClick={()=>model.current?.scale(-.12)}><Minus/></button>
      <button aria-label="Zoom in" onClick={()=>model.current?.scale(.12)}><Plus/></button>
      <button aria-label="Reset camera" onClick={()=>model.current?.reset()}><RotateCcw/></button>
    </div>}
  </div>;
}

export function Samples({readings,limit}:{readings:SensorReading[];limit:number}){
  const points=readings.filter(r=>r.metric==="vibration_mm_s").slice(-20);
  const [id,select]=useState<number>();
  const current=points.find(r=>r.id===id) ?? points.at(-1);
  return <div className="samples" id="trend" tabIndex={-1}>
    <div className="inline"><strong>Signal history</strong><span>Threshold {limit} mm/s</span></div>
    <div className="strip">{points.map(r=><button key={r.id} aria-pressed={r===current}
      onClick={()=>select(r.id)} title={r.value+" mm/s · "+new Date(r.recorded_at).toLocaleTimeString()}>
      <i data-high={r.value>limit ? "" : undefined} style={{height:Math.min(100,Math.max(6,r.value/limit*70))+"%",background:r.value>limit?"var(--orange)":"var(--accent)"}}/>
    </button>)}</div>
    {current ? <output>{new Date(current.recorded_at).toLocaleTimeString()} · {current.value} mm/s</output> : "No samples"}
  </div>;
}
