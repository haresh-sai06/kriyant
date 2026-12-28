import {transferTracks} from './transfers'
import {simulateStop,describeStop} from './failure'
import {studio,inspection} from './inspect'
import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {loadModels} from './models'
import {assistant} from './voice'
import {monitor} from './monitor'
export async function mount(document,PLANT,api,signal,onPick,initial){
const window=document.defaultView
const escape=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

const $=id=>document.getElementById(id),canvas=document.querySelector('canvas')
const {assets,areas,names,edges}=PLANT,by=new Map(assets.map(m=>[m.id,m]))
const label=m=>m.label||names[m.k]+' '+String(m.id).padStart(3,'0')
for(const m of assets){m.up=[];m.down=[]}
for(const [a,b] of edges){by.get(a).down.push(b);by.get(b).up.push(a)}
const lines=[...new Set(assets.map(m=>m.line))]
areas.forEach((s,i)=>$('area').add(new Option(s,i)))
lines.forEach(l=>$('line').add(new Option('Line '+l+' · '+assets.filter(m=>m.line===l).length,l)))
$('source').textContent=PLANT.demo?'100-machine simulation':'Workspace · illustrative layout'
$('find').max=assets.length;$('find').placeholder='Index 1–'+assets.length
document.querySelector('footer span:last-child').textContent=assets.length+' machines · '+lines.length+(lines.length===1?' line':' lines')
$('fork').disabled=!assets.some(m=>m.down.length>1)
const feed=monitor($,api,signal,PLANT.demo)
const limit=Math.max(42,...assets.map(m=>Math.max(Math.abs(m.x),Math.abs(m.z))+6))

 const renderer=new T.WebGLRenderer({canvas,antialias:true})
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5))
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(35,1,.05,450),orbit=new OrbitControls(camera,canvas)
 const V=(x,y,z)=>new T.Vector3(x,y,z)
 const viewer=inspection(label,$,PLANT,signal)
 scene.environment=studio(renderer)
 scene.environmentIntensity=.8
 scene.background=new T.Color(0x031b20)
 orbit.mouseButtons.LEFT=T.MOUSE.PAN;orbit.mouseButtons.RIGHT=T.MOUSE.ROTATE
 orbit.screenSpacePanning=false;orbit.maxPolarAngle=1.46;orbit.minDistance=4;orbit.maxDistance=limit*14;camera.far=limit*20
 scene.add(new T.HemisphereLight(0xeafaff,0x64829b,1.72))
 for(const [x,z,c,i] of [[-12,14,0xfff3d8,2.05],[15,-20,0x64dfff,2.5]]){
  const sun=new T.DirectionalLight(c,i);sun.position.set(x,20,z);scene.add(sun)
 }
 const grid=new T.GridHelper(limit*3,Math.min(350,limit*2),0x234058,0x0c3538);grid.position.y=-.35;scene.add(grid)
 const tags=[]
 function box(x,y,z,w,h,d,color){
  const obj=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color}))
  obj.position.set(x,y,z);scene.add(obj);return obj
 }
 areas.forEach((name,d)=>{
  if(!PLANT.demo)return
  const x=[0,3].includes(d)?-19.8:19.8,z=d<2?-16.6:16.6
  box(x,-.26,z,37,.22,29,0x103537)
  box(x,-.14,z-14.35,36.8,.035,.14,[0x50dcca,0x63acff,0x9b97ff,0xfab258][d])
  const tag=document.createElement('div');tag.className='tag';tag.textContent='0'+(d+1)+'  '+name.toUpperCase()
  $('view').append(tag);tags.push([tag,V(x,0,z+(d<2?-14.8:18.5))])
 })
 for(const l of lines){
  const list=assets.filter(m=>m.line===l)
  const end=list.reduce((a,b)=>Math.abs(a.x)>Math.abs(b.x)?a:b)
  const tag=document.createElement('div');tag.className='tag rowlabel';tag.textContent=l+' · '+list.length
  $('view').append(tag);tags.push([tag,V((Math.sign(end.x)||1)*(Math.abs(end.x)+5.1),0,end.z+1.1),l])
 }
 signal.addEventListener('abort',()=>{viewer.close();orbit.dispose();scene.environment.dispose();renderer.dispose();renderer.forceContextLoss()},{once:true})
 const models=await loadModels(PLANT.models,signal),objects=[]
 if(signal.aborted)return
 for(const [k,g] of models.entries()){
  const group=assets.filter(m=>m.k===k)
  const mesh=new T.InstancedMesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.31,metalness:.48}),group.length)
  mesh.userData.members=group
  group.forEach((m,i)=>{mesh.setMatrixAt(i,new T.Matrix4().makeTranslation(m.x,0,m.z));m.mesh=mesh;m.slot=i})
  scene.add(mesh);objects.push(mesh)
 }
 for(const m of assets){
  m.pad=box(m.x,-.075,m.z,4.08,.14,3.94,0x23415a)
  m.pad.userData.machine=m;objects.push(m.pad)
 }
 const links=edges.map(([a,b])=>{
  const u=by.get(a),v=by.get(b),cross=u.d!==v.d||u.line!==v.line
  const p=V(u.x,.57,u.z),q=V(v.x,.57,v.z)
  let points=[p,q]
  if(cross){
   const mid=!PLANT.demo?[V(u.x,3,u.z),V(v.x,3,v.z)]:(u.d===1)?[V(u.x,3.3,-2),V(v.x,3.3,2)]:[V(Math.sign(u.x)*2,2.6,u.z),V(Math.sign(v.x)*2,2.6,v.z)]
   points=new T.CatmullRomCurve3([p,...mid,q]).getPoints(64)
  }
  const path=new T.Line(new T.BufferGeometry().setFromPoints(points),cross?new T.LineDashedMaterial({dashSize:.55,gapSize:.32}):new T.LineBasicMaterial())
  path.computeLineDistances();scene.add(path)
  return {a,b,path,cross}
 })
 const advance=transferTracks(scene,links,PLANT.straight,by)
 let failure=null,voice
 const state=m=>!failure?'':failure.id===m.id?'failed':failure.blocked.has(m.id)?'blocked':failure.exposed.has(m.id)?'risk':''
 const stateLabel={failed:'STOPPED',blocked:'WAITING',risk:'AT RISK'}
 const caption=m=>state(m)?stateLabel[state(m)]+' · '+label(m):'#'+m.id+'  '+label(m)
 const labels=[]
 if(!PLANT.demo&&assets.length<=8)for(const m of assets){
  const el=document.createElement('div')
  el.className='tag rowlabel';el.textContent='#'+m.id+'  '+label(m)
  $('view').append(el);labels.push([el,m])
 }
 let active=assets[0],trace=true,walking=false,yaw=0,pitch=0,scope=assets
 function place(el,pos,hide=false){
  const v=pos.clone().project(camera)
  el.hidden=hide||v.z>1||v.z<0||Math.abs(v.x)>.9||Math.abs(v.y)>.94
  el.style.left=(50+50*v.x)+'%';el.style.top=(50-50*v.y)+'%'
 }
 function draw(){
  renderer.render(scene,camera)
  for(const [el,pos,l] of tags)place(el,pos,walking||(l?camera.position.y<24:scope.length<assets.length||camera.position.y<55))
  for(const [el,m] of labels)place(el,V(m.x,.1,m.z+3.2),walking||m===active||camera.aspect<1.2||scope.length<assets.length)
  const smallFloor=labels.length&&camera.aspect>=1.2&&!walking&&scope.length===assets.length
  place($('badge'),smallFloor?V(active.x,.1,active.z+3.2):V(active.x,3.65,active.z))
 }
 function fit(list=assets){
  viewer.close()
  scope=list;walking=false;orbit.enabled=true
  const bounds=new T.Box3().setFromPoints(list.map(m=>V(m.x,0,m.z))),c=bounds.getCenter(V()),s=bounds.getSize(V())
  camera.fov=35;camera.updateProjectionMatrix()
  const compact=!PLANT.demo&&list.length<=8&&s.z<8
  const h=compact?Math.max((s.x+6)/camera.aspect,s.z+7)*1.85:Math.max((s.x+11)/camera.aspect,s.z+12)*1.86
  orbit.target.copy(c);camera.position.copy(c).add(compact?V(-.115*h,.49*h,.88*h):V(0,.88*h,.475*h));orbit.update();controls()
 }
 function controls(){
  for(const [key,value] of [['walk',walking],['map',!walking],['trace',trace]])$(key).ariaPressed=String(value)
  $('guide').textContent=walking?'Drag to look · W/S or wheel to walk · A/D to sidestep · Esc for map':'Drag to pan · Wheel to zoom · Right-drag to orbit · Click equipment'
  draw()
 }
 function look(){camera.rotation.set(pitch,yaw,0,'YXZ');draw()}
 function walk(){
  viewer.close()
  walking=true;orbit.enabled=false;camera.fov=75;camera.updateProjectionMatrix()
  const side=active.x>0?1:-1
  yaw=side*.95;pitch=-.18
  camera.position.set(active.x+side*3.5,1.7,active.z+2.88);look();controls()
 }
 function move(dx,dz){
  const p=camera.position
  const blocked=(x,z)=>Math.abs(x)>limit||Math.abs(z)>limit||assets.some(m=>Math.abs(x-m.x)<2.1&&Math.abs(z-m.z)<2.06)
  const x=p.x+dx*Math.cos(yaw)+dz*Math.sin(yaw),z=p.z+dz*Math.cos(yaw)-dx*Math.sin(yaw)
  if(!blocked(x,p.z))p.x=x
  if(!blocked(p.x,z))p.z=z
  draw()
 }
 function select(id,focus=false){
  if(active.id!==id)$('information').scrollTop=0
  active=by.get(id)
  const m=active,reach=new Set([id])
  for(const j of reach)for(const child of by.get(j).down)reach.add(child)
  for(const a of assets){
   const downstream=trace&&reach.has(a.id)
   a.pad.material.color.setHex(a===m?0xd48a34:downstream?0x067e7b:a.warning?0x995327:0x215052)
   if(failure){
    const tint={failed:0xe13332,blocked:0xe39524,risk:0x9750bf}[state(a)]
    a.pad.material.color.setHex(tint||0x1b4146)
    a.pad.material.emissive.setHex(tint||0)
    a.pad.material.emissiveIntensity=.25
   }else a.pad.material.emissiveIntensity=0
   a.mesh.setColorAt(a.slot,new T.Color(!trace||downstream||m.up.includes(a.id)?0xffffff:0x90a5b5))
   a.mesh.instanceColor.needsUpdate=true
  }
  for(const link of links){
   const {a,b,path,cross}=link
   const hot=trace&&reach.has(a)
   const affected=failure&&(failure.id===a||failure.affected.has(a))
   const visible=(!cross||hot||a===id||b===id||affected)
   link.halted=!!(failure&&(affected||b===failure.id))
   link.parts.visible=visible
   path.visible=visible&&!PLANT.straight
   const color=failure?(b===failure.id?0xff5045:affected?failure.exposed.has(b)?0xcd91ff:0xff9f31:0x48c1b9):hot||PLANT.straight?0x56fff3:0x7196ab
   link.light.color.setHex(color)
   path.material.color.setHex(color)
  }
  for(const [el,a] of labels){el.dataset.state=state(a);el.textContent=caption(a)}
  $('badge').dataset.state=state(m)
  $('fail').disabled=!failure&&!m.down.length&&!m.up.length
  $('fail').textContent=failure?'Reset simulation':!edges.length?'No production links':'Simulate failure'
  $('fail').classList.toggle('running',!!failure)
  $('source').textContent=PLANT.demo?'100-machine simulation':'Workspace · illustrative layout'
  $('legend').textContent=failure?'Red · simulated stop　 /　 Amber · waiting after buffers drain　 /　 Violet · possible impact':
   PLANT.straight?'Illustrative transfers · saved flow　 /　 Select a station to inspect or simulate a stop':
   'Amber · selection or warning　 /　 Cyan · downstream path　 /　 Dashed · transfer'
  const buttons=ids=>ids.map(j=>'<button class="link" data-id="'+j+'">'+escape(by.get(j).line)+'　'+escape(label(by.get(j)))+'　·　'+escape(areas[by.get(j).d])+'</button>').join('')||'<p>None recorded</p>'
  $('badge').textContent=PLANT.demo&&!failure?label(m):caption(m)
  const downstream=[...reach].slice(1)
  const merges=downstream.filter(j=>by.get(j).up.some(k=>!reach.has(k)))
  $('identity').innerHTML='<small>#'+m.id+' · '+escape(areas[m.d])+'　 /　 Line '+escape(m.line)+'　·　'+assets.filter(a=>a.line===m.line).length+' units</small><h2>'+escape(label(m))+'</h2>'+
  (m.warning?'<p class="warn">◆ '+escape(m.warning)+'</p>':'')
  $('detail').innerHTML='<small>Receives from</small>'+buttons(m.up)+'<small>Supplies</small>'+buttons(m.down)+
  (trace?'<p><b>'+downstream.length+' downstream</b> · Lines '+([...new Set(downstream.map(j=>escape(by.get(j).line)))].join(', ')||'—')+'</p>'+(merges.length?'<p>Other inputs at '+merges.join(', ')+'. A stop is not certain.</p>':''):'')
  feed.select(m)
  if(!PLANT.demo && m.assetId)onPick(m.assetId)
  if(focus){if(walking)walk();else fit([m])}
  controls()
 }
 const renderScenario=()=>{
  for(const el of [$('scenario'),$('impact')]){
   el.hidden=!failure
   el.replaceChildren()
   if(!failure)continue
   const title=document.createElement('b')
   title.textContent='SIMULATION  /  '+label(by.get(failure.id))+' stopped'
   const message=document.createElement('div')
   message.textContent=failure.affected.size+' downstream · '+failure.blocked.size+' waiting · '+failure.exposed.size+' at risk'
   el.append(title,message)
   if(el===$('impact')){
    const text=document.createElement('p')
    text.textContent='Assumes buffers have drained. Sensor readings and forecasts below are unchanged.'
    el.append(text)
   }
  }
 }
 function restore(){
  failure=null;voice.clearScenario();renderScenario()
  $('information').scrollTop=0
 }
 $('fail').onclick=()=>{
  if(failure){restore();select(active.id);return}
  failure=simulateStop(by,active.id)
  renderScenario();$('information').scrollTop=0
  trace=true;select(active.id);$('fit').click()
  voice.explain(describeStop(failure,by,label,false))
 }
 $('inspectButton').disabled=false
 $('inspectButton').onclick=()=>viewer.open(active)
 $('detail').onclick=e=>{if(e.target.dataset.id){const inspect=viewer.visible();select(+e.target.dataset.id,!inspect);if(inspect)viewer.open(active)}}
 $('walk').onclick=walk
 $('fit').onclick=$('map').onclick=()=>{$('area').value=-1;$('line').value='';fit()}
 $('area').onchange=()=>{const d=+$('area').value;$('line').value='';const list=assets.filter(m=>d<0||m.d===d);if(!list.includes(active))select(list[0].id);fit(list)}
 $('line').onchange=()=>{const l=$('line').value;$('area').value=-1;const list=assets.filter(m=>!l||m.line===l);select(list[0].id);fit(list)}
 $('trace').onclick=()=>{trace=!trace;select(active.id)}
 $('fork').onclick=()=>{const forks=assets.filter(m=>m.down.length>1);trace=true;select((forks.find(m=>m.id>active.id)||forks[0]).id);$('fit').click()}
 document.querySelector('header form').onsubmit=e=>{e.preventDefault();viewer.close();select(+$('find').value,true)}
 let start=null
 canvas.onpointerdown=e=>{start=[e.clientX,e.clientY];if(walking)canvas.setPointerCapture(e.pointerId)}
 canvas.onpointermove=e=>{if(walking&&start&&e.buttons){yaw-=e.movementX*.006;pitch=T.MathUtils.clamp(pitch-e.movementY*.005,-1.2,1.2);look()}}
 canvas.onpointerup=e=>{
  const down=start;start=null
  if(!down||e.button!==0||Math.hypot(down[0]-e.clientX,down[1]-e.clientY)>5)return
  const r=canvas.getBoundingClientRect(),ray=new T.Raycaster()
  ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera)
  const hit=ray.intersectObjects(objects,false)[0]
  if(hit){const u=hit.object.userData;select((u.machine||u.members[hit.instanceId]).id);viewer.open(active)}
 }
 canvas.addEventListener('wheel',e=>{if(walking){e.preventDefault();move(0,Math.sign(e.deltaY)*.45)}},{passive:false})
 window.onkeydown=e=>{
  if(viewer.visible()){if(e.key==='Escape')viewer.close();return}
  if(!walking||e.target.matches('input,select'))return
  const k=e.key.toLowerCase()
  if(k==='escape')fit();else if(['a','s','d','w'].includes(k))move(k==='a'?-.36:k==='d'?.36:0,k==='w'?-.36:k==='s'?.36:0)
 }
 function resize(){camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix();renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);draw()}
 resize();const watcher=new ResizeObserver(resize);watcher.observe(canvas);signal.addEventListener('abort',()=>watcher.disconnect(),{once:true});orbit.addEventListener('change',draw)
 select(assets.find(m=>m.assetId===initial)?.id??(PLANT.demo?8:edges[0]?.[0]??assets[0].id));fit()
 let raf,lastFrame=0
 function tick(time){
  if(signal.aborted)return
  if(!viewer.visible()&&!document.hidden&&time-lastFrame>=40&&links.some(l=>l.parts.visible&&!l.halted)){
   lastFrame=time;advance(time);draw()
  }
  raf=window.requestAnimationFrame(tick)
 }
 if(links.length&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)tick(0)
 signal.addEventListener('abort',()=>window.cancelAnimationFrame(raf),{once:true})
 voice=assistant({historyKey:PLANT.historyKey,$,api,signal,assets,by,label,feed,scenario:()=>failure?describeStop(failure,by,label,false):null,selected:()=>active,show:(id,inspect)=>{
  trace=true;select(id)
  if(inspect||viewer.visible())viewer.open(active)
  else $('fit').click()
 }})
}
