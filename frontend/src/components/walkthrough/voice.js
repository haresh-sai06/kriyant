// A short comparison inherits the last resolved operation, never a cached value.
export function operationFor(plan,question,previous){
 const q=question.toLowerCase().trim()
 let op=plan.operation
 if(/what (if|happens)|downstream|impact|affected/.test(q))op='impact'
 else if(/(feeds|supplies|feed) (machine |pump |unit )?\d|receives? from|upstream|inputs?/.test(q))op='inputs'
 else if(/outputs?|suppl(y|ies)|feeds?\??$/.test(q))op='outputs'
 else if(/^(?:(?:what|how) about|and|same for) (?:the )?(?:[a-z-]+ ){0,3}#?\d+[?.!]*$/.test(q)
   && !/signal|forecast|prediction|reading|line |inspect|summary/.test(q)
   && ['inputs','outputs','impact','signals','forecast','summary'].includes(previous))op=previous
 return op
}

// Sarvam chooses a read-only query. Only the current graph and selected feed supply facts.
export function answer(plan,question,world){
 const {by,selected,assets,show,label,feed}=world
 const q=question.toLowerCase().trim()
 const scenario=world.scenario?.()
 if(scenario&&(/explain|happen|failure|failed|stopped|why|impact|what.s wrong/.test(q)||['summary','warning'].includes(plan.operation)))return scenario
 if(/^(please )?(stop|start|reset|turn|switch|disable|enable|shut|open valve|close valve)\b/.test(q))
  return 'This viewer cannot control equipment.'
 const op=operationFor(plan,question)
 const numbers=q.match(/\b\d+\b/g)||[]
 if(numbers.length>1)return 'Choose one machine index at a time.'
 const id=op==='line'?null:numbers.length?Number(numbers[0]):plan.number
 const exact=(assets||[]).filter(a=>a.label&&q.includes(a.label.toLowerCase()))
 const named=id==null||/index|#/.test(q)?[]:(assets||[]).filter(a=>a.label&&Number(a.label.match(/\d+$/)?.[0])===id&&a.label.toLowerCase().split(/\s+/).some(w=>w.length>=3&&q.includes(w)))
 const m=exact.length===1?exact[0]:named.length===1?named[0]:id==null?selected():by.get(id)
 if(!m)return 'That machine index is outside this floor.'
 const list=ids=>ids.map(j=>label(by.get(j))).join(', ')||'none recorded'
 if(op==='line'){
  const l=String(plan.line||m.line).replace(/^Line /i,'')
  const group=assets.filter(a=>a.line.toLowerCase()===l.toLowerCase())
  if(!group.length)return 'No matching line.'
  show(group[0].id,false)
  return 'Line '+l+' has '+group.length+' machines. '+list(group.map(a=>a.id))
 }
 if(op==='warning')return 'Warnings · '+list(assets.filter(a=>a.warning).map(a=>a.id))
 if(op==='shared')return 'Splits · '+list(assets.filter(a=>a.down.length>1).map(a=>a.id))+' / Merges · '+list(assets.filter(a=>a.up.length>1).map(a=>a.id))
 if(!['inspect','signals','forecast','summary','inputs','outputs','impact'].includes(op))return 'Ask about an index, line, connections, readings or forecasts.'
 if((op==='forecast'||op==='signals'||op==='summary')&&m!==selected()){
  show(m.id,false);return 'Selected '+label(m)+'. Check its readings once loaded, then ask again.'
 }
 show(m.id,op==='inspect')
 const prefix=label(m)+' · '
 if(op==='inputs')return prefix+'Receives from '+list(m.up)
 if(op==='outputs')return prefix+'Supplies '+list(m.down)
 if(op==='signals'||op==='forecast')return prefix+feed.read()[op]
 if(op==='summary')return prefix+[m.warning,feed.read().signals,feed.read().forecast,'Supplies '+list(m.down)].filter(Boolean).join('\n')
 if(op==='inspect')return prefix+'Inspection opened.'
 const visited=new Set([m.id])
 for(const j of visited)for(const k of by.get(j).down)visited.add(k)
 const other=[...visited].slice(1).filter(j=>by.get(j).up.some(k=>!visited.has(k)))
 return prefix+(visited.size-1)+' downstream machines. '+(other.length?'Other inputs at '+list(other)+'. ':'')+'Connectivity alone cannot confirm a shutdown.'
}
export function assistant(world){
 const {$,api,signal,selected,historyKey}=world
 const inventory=world.assets.map(m=>m.assetId||m.id).join("|")
 let turns=[]
 try{
  const saved=historyKey&&JSON.parse(localStorage.getItem(historyKey)||'[]')
  if(Array.isArray(saved))turns=saved.filter(t=>typeof t?.question==='string'&&typeof t.answer==='string').slice(-40)
 }catch{}
 function render(){
  $('reply').textContent=turns.map(t=>t.question+'\n'+t.answer).join('\n\n')||'No conversations yet.'
  $('reply').scrollTop=$('reply').scrollHeight
 }
 function remember(question,answer,operation){
  turns=[...turns,{question,answer,inventory,operation}].slice(-40)
  try{if(historyKey)localStorage.setItem(historyKey,JSON.stringify(turns))}catch{}
  render()
 }
 render()
 $('history').ontoggle=render
 $('forget').onclick=()=>{
  turns=[];last=null;player?.pause();glow(false);render()
  try{if(historyKey)localStorage.removeItem(historyKey)}catch{}
 }
 let generation=0,busy=false,rec,timer,player,last,stream,frame,audioContext
 last=turns.at(-1)?.answer
 function stopMeter(){
  cancelAnimationFrame(frame)
  audioContext?.close().catch(()=>{});audioContext=null
  $('mic').style.removeProperty('--level')
 }
 function meter(input){
  try{
   audioContext=new AudioContext()
   const analyser=audioContext.createAnalyser()
   analyser.fftSize=256
   audioContext.createMediaStreamSource(input).connect(analyser)
   const bins=new Uint8Array(analyser.frequencyBinCount)
   let speechAt=0,activeFrames=0
   function animate(){
    analyser.getByteFrequencyData(bins)
    if(Math.max(...bins)>105){speechAt=performance.now();activeFrames++}
    if(activeFrames>5&&performance.now()-speechAt>1350&&rec?.state==='recording'){rec.stop();return}
    $('mic').style.setProperty('--level',String(1+Math.max(...bins)*.00056))
    frame=requestAnimationFrame(animate)
   }
   animate()
  }catch{stopMeter()}
 }
 const status=t=>$('status').textContent=t
 const glow=on=>$('mic').classList.toggle('active',on)
 const post=(path,data)=>api('/walkthrough/'+path,{method:'POST',body:data instanceof FormData?data:JSON.stringify(data)})
 signal.addEventListener('abort',()=>{
  clearTimeout(timer);stopMeter();player?.pause()
  if(rec){rec.onstop=null;if(rec.state==='recording')rec.stop()}
  stream?.getTracks().forEach(t=>t.stop())
 })
 async function run(kind,clip){
  if(busy||signal.aborted)return
  const turn=generation,start=selected(),lang=$('lang').value
  player?.pause();busy=true;glow(true);status('Contacting Sarvam…')
  try{
   if(kind==='speak'){
    if(!last)throw Error('Ask a question first.')
    const r=await post('speak',{text:last.slice(0,480),language_code:lang,translate_from_english:lang!=='en-IN'})
    if(signal.aborted||turn!==generation)return
    player?.pause();player=new Audio('data:audio/wav;base64,'+r.audio_base64)
    player.playbackRate=1.08
    player.onended=()=>glow(false);await player.play();status('Sarvam · Bulbul');return
   }
   if(clip){
    const body=new FormData()
    body.append('language_code',lang);body.append('file',clip,'question.webm')
    $('question').value=(await post('listen',body)).transcript
   }
   if(turn!==generation)return
   const text=kind==='brief'?'Give me the selected machine handover summary':$('question').value.trim()
   const plan=await post('intent',{text,history:turns.filter(t=>(!t.inventory||t.inventory===inventory)&&t.question!=='Failure simulation').slice(-6)
    .map(t=>({question:t.question.slice(0,500),answer:t.answer.slice(0,1000)}))})
   if(turn!==generation)return
   if(signal.aborted||selected()!==start)throw Error('Selection changed. Ask again.')
   if(kind==='brief')Object.assign(plan,{operation:'summary',number:null})
   const prior=turns.at(-1)
   plan.operation=operationFor(plan,text,prior?.inventory===inventory?prior.operation:null)
   last=answer(plan,text,world)
   remember(text,last,plan.operation)
   $('question').value=''
   busy=false
   return await run('speak')
  }catch(e){if(turn===generation)status(e.message||'Sarvam unavailable. Try again.')}
  finally{if(turn===generation){busy=false;glow(!!player&&!player.paused)}}
 }
 $('ask').onsubmit=e=>{e.preventDefault();run('query')}
 $('brief').onclick=()=>run('brief')
 $('speak').onclick=()=>run('speak')
 $('mic').onclick=async()=>{
  if(rec?.state==='recording'){rec.stop();return}
  if(busy)return
  player?.pause()
  try{
   stream=await navigator.mediaDevices.getUserMedia({audio:true})
   if(signal.aborted){stream.getTracks().forEach(t=>t.stop());return}
   rec=new MediaRecorder(stream,{mimeType:'audio/webm'})
   const chunks=[]
   rec.ondataavailable=e=>chunks.push(e.data)
   rec.onstop=()=>{
    clearTimeout(timer);stopMeter();stream.getTracks().forEach(t=>t.stop())
    run('query',new Blob(chunks,{type:'audio/webm'}))
   }
   rec.start();meter(stream);glow(true);status('Listening · Pause or tap again to send')
   timer=setTimeout(()=>{if(rec.state==='recording')rec.stop()},12000)
  }catch{stream?.getTracks().forEach(t=>t.stop());status('Microphone unavailable · Type instead')}
 }

 function clearScenario(){
  generation++;busy=false;player?.pause();last=null;glow(false)
  if(rec?.state==='recording'){
   clearTimeout(timer);rec.onstop=null;rec.stop();stopMeter();stream.getTracks().forEach(t=>t.stop())
  }

  status('')
 }
 return {clearScenario,explain(text){
  clearScenario()
  last=text;remember('Failure simulation',text)
  run('speak')
 }}
}
