// A stop may deprive a station of one input without removing all of its feeds.
export function simulateStop(by,id){
 const affected=new Set([id]),blocked=new Set([id])
 for(const j of affected)for(const k of by.get(j).down)affected.add(k)
 for(const j of blocked){
  for(const k of by.get(j).down){
   if(by.get(k).up.every(parent=>blocked.has(parent)))blocked.add(k)
  }
 }
 affected.delete(id);blocked.delete(id)
 const exposed=new Set([...affected].filter(j=>!blocked.has(j)))
 return {id,affected,blocked,exposed}
}

export function describeStop(run,by,label,example){
 const root=by.get(run.id)
 if(example&&root.station==='roller-table'){
  return 'Simulation. The transfer conveyor has jammed. Stamped parts can no longer reach the CNC machine. Once parts already in the line run out, machining and welding will both wait for material. The upstream press may need buffer space. No equipment commands were sent.'
 }
 const names=ids=>[...ids].slice(0,3).map(j=>label(by.get(j))).join(', ')
 const blocked=run.blocked.size,uncertain=run.exposed.size
 return ['Simulation. '+label(root)+' stopped.',
  blocked?blocked+' downstream '+(blocked===1?'station may':'stations may')+' run out of material after buffers drain, '+(blocked>3?'including ':'')+names(run.blocked)+'.':'',
  uncertain?uncertain+' more could be affected. Other inputs or loops make the outcome uncertain.':'',
  run.affected.size?'':'No downstream connections are recorded.',
  'No equipment commands were sent.'].filter(Boolean).join(' ')
}
