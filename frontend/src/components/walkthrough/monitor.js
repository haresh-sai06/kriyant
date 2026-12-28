// The machine-detail endpoint returns timestamped readings and persisted forecasts together.
// SQLite drops timezone suffixes on the same UTC values Postgres returns with offsets.
function timestamp(s){
 if(typeof s!=='string')return NaN
 return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(s)?s:s+'Z')
}
export function summarize(rows,forecasts,now){
 const groups=new Map()
 for(const row of rows){
  if(!groups.has(row.signal_name))groups.set(row.signal_name,[])
  groups.get(row.signal_name).push(row)
 }
 const readings=[],trends=[],measures=[],projections=[]
 for(const [name,series] of groups){
  const last=series.at(-1),at=timestamp(last.recorded_at)
  const valid=r=>Number.isFinite(r.value)&&r.quality==='good'&&r.unit===last.unit
  const current=valid(last)&&now-at>=-2000&&now-at<=15000
  measures.push({name,value:Number.isFinite(last.value)?last.value+' '+(last.unit||''):'missing',state:current?'current':!valid(last)?'unverified':'stale',at})
  readings.push(name+' · '+(Number.isFinite(last.value)?last.value+' '+(last.unit||''):'missing')+' · '+(current?'current':!valid(last)?'unverified':'stale')+' · '+(Number.isFinite(at)?new Date(at).toLocaleTimeString():'no timestamp'))
  const tail=series.slice(-8)
  if(!current||tail.length<5||!tail.every(valid))continue
  const xs=tail.map(r=>(timestamp(r.recorded_at)-at)/1000)
  if(!xs.every((x,i)=>!i||(x>xs[i-1]&&x-xs[i-1]<=15)))continue
  const mean=xs.reduce((a,b)=>a+b,0)/xs.length
  const avg=tail.reduce((a,b)=>a+b.value,0)/xs.length
  const slope=xs.reduce((sum,x,i)=>sum+(x-mean)*(tail[i].value-avg),0)/xs.reduce((sum,x)=>sum+(x-mean)**2,0)
  const horizon=-xs[0]/(xs.length-1)
  const estimate=avg+slope*(horizon-mean)
  if(Number.isFinite(estimate))projections.push({name,value:estimate.toFixed(2)+' '+(last.unit||''),horizon:horizon.toFixed(1)})
  if(Number.isFinite(estimate))trends.push(name+' · '+estimate.toFixed(2)+' '+(last.unit||'')+' (linear estimate +'+horizon.toFixed(1)+'s from sample)')
 }
 const stored=forecasts.filter(f=>Number.isFinite(f.rul_hours)).map(f=>f.signal_name+' · '+f.rul_hours.toFixed(1)+' h estimated life · '+(f.severity||'unrated')+' · '+(f.estimator||'stored forecast')+' · '+(f.computed_at?new Date(timestamp(f.computed_at)).toLocaleString():'age unknown'))
 return {measures,projections,stored,signals:readings.join('\n')||'No telemetry available.',forecast:[...stored,...trends].join('\n')||(measures.some(m=>m.state==='current')?'Collecting recent samples for a trend.':'No forecast available.')}
}
export function monitor($,api,signal,demo){
 const box=$('readings')
 let active,timer,version=0,snapshot={},latest=null
 const clock=setInterval(()=>{if(latest)paint(summarize(latest.telemetry,latest.forecasts,Date.now()))},3000)
 signal.addEventListener('abort',()=>{version++;clearTimeout(timer);clearInterval(clock)})
 function paint(values){
  if(values.signals===snapshot.signals&&values.forecast===snapshot.forecast)return
  snapshot=values;box.replaceChildren()
  if(active.source){const tag=box.ownerDocument.createElement('b');tag.textContent=active.source;box.append(tag)}
  for(const [key,title] of [['signals','Telemetry'],['forecast','Predictions']]){
   const label=box.ownerDocument.createElement('small'),body=box.ownerDocument.createElement('p')
   label.textContent=title
   box.append(label)
   const rows=key==='signals'?values.measures:values.projections
   if(!rows?.length){body.textContent=values[key];box.append(body);continue}
   if(key==='forecast'&&values.stored.length){
    body.textContent=values.stored.join('\n');box.append(body)
   }
   for(const row of rows){
    const el=box.ownerDocument.createElement('div')
    el.className='measure'
    const name=box.ownerDocument.createElement('span'),value=box.ownerDocument.createElement('em')
    name.textContent=row.name.replaceAll('_',' ')+(row.horizon?' +'+row.horizon+'s':'')
    value.textContent=row.value
    if(row.state&&row.state!=='current'){
     value.textContent+=' · '+row.state;value.style.color='#ffb872'
    }
    el.append(name,value);box.append(el)
   }
   const note=box.ownerDocument.createElement('p')
   note.className='stamp'
   const at=Math.max(...rows.map(r=>r.at).filter(Number.isFinite))
   note.textContent=key==='forecast'?'Linear estimates from recent samples':Number.isFinite(at)?'Latest sample · '+new Date(at).toLocaleTimeString():'Timestamp unavailable'
   box.append(note)
  }
 }
 return {
  read:()=>snapshot,
  select(m){
   if(active===m)return
   active=m;latest=null;clearTimeout(timer)
   const request=++version
   if(demo){
    box.hidden=true;snapshot={signals:'Layout simulation only. No sensor feed.',forecast:'No measured prediction in simulation.'};return
   }
   paint({signals:'Checking readings…',forecast:'Checking estimates…'})
   async function refresh(){
    if(signal.aborted||version!==request)return
    try{
     const result=await api('/twins/machines/'+encodeURIComponent(m.assetId))
     if(request!==version)return
     if(result.id!==m.assetId)throw Error('Asset mismatch')
     latest=result
     paint(summarize(result.telemetry||[],result.forecasts||[],Date.now()))
    }catch{
     if(request!==version)return
     latest=null
     paint({signals:'Feed unavailable. Retrying…',forecast:'Forecast unavailable.'})
    }
    if(request===version)timer=setTimeout(refresh,3000)
   }
   refresh()
  }
 }
}
