import styles from "./twins.module.css";

type Surface = "machine" | "process" | "experience" | "operations" | "inventory" | "intelligence" | "agent-studio";

export function TwinMark({surface}:{surface:Surface}){
  const positions=surface==="process"||surface==="agent-studio"?[[64,89],[147,48],[240,91]]:[[151,77]];
  return <svg viewBox="0 0 300 156" aria-hidden className={styles.twinMark} fill="none" stroke="currentColor">
    {Array.from({length:13},(_,i)=><g opacity=".14" key={i}>
      <path d={`M${i*29-178} 0l312 156M${i*29-178} 156l312 -156`}/>
    </g>)}
    {(surface==="process"||surface==="agent-studio")&&<path strokeWidth="6" opacity=".65" d="M64 90L147 48L240 91"/>}
    {surface==="operations"||surface==="intelligence"?<g transform="translate(150 78)">
      {[21,42,62].map(r=><circle key={r} r={r} opacity=".45" strokeDasharray={r===62?"3 5":undefined}/>)}
      <path d="M-102 0H102M0 -68V68" opacity=".35"/>
      {surface==="operations"?<>
        <path d="M0 0L-20 -58 A62 62 0 0 1 53 -32Z" fill="currentColor" fillOpacity=".19"/>
        {[[29,-18],[-18,30],[42,16]].map(([x,y])=><circle key={x} cx={x} cy={y} r="4" fill="currentColor"/>)}
      </>:<>
        <path d="M-105 30L-70 23L-45 29L-18 6L10 12L31 -9" strokeWidth="2"/>
        <path d="M31 -9L96 -53V2Z" fill="currentColor" fillOpacity=".15"/>
        <path d="M31 -9L96 -27" strokeDasharray="4 4" strokeWidth="2"/>
        <circle cx="31" cy="-9" r="4" fill="currentColor"/>
      </>}
    </g>:positions.map(([x,y],i)=><g key={i} transform={`translate(${x} ${y}) scale(${positions.length===1?1:.58})`}>
      <ellipse cy="28" rx="98" ry="44" strokeDasharray="3 7" opacity=".54"/>
      <ellipse cy="28" rx="82" ry="36" opacity=".4"/>
      {[-1,0,1].map(j=><g key={j} transform={`translate(0 ${j*24})`}>
        <path d="M-61 0L0 -28L61 0L0 28Z" fill="#103e4b" fillOpacity=".78"/>
        <path d="M-61 0V7L0 35L61 7V0L0 28Z" fill="#38e8d3" fillOpacity=".18"/>
        <path d="M0 28V35M-52 8l9 4" strokeWidth="2"/>
      </g>)}
      {surface==="experience"?<path strokeWidth="2" d="M-28 -19l33 -15M-18 -14l33 -15M-8 -9l19 -9"/>:
        <path d="M-26 -24L0 -36L26 -24L0 -12Z" fill="currentColor" fillOpacity=".65"/>}
      <path d="M-61 0V-53H-89M61 -3V-48H89" strokeDasharray="3 3"/>
      <circle cx="89" cy="-48" r="3" fill="currentColor"/>
    </g>)}
  </svg>;
}
