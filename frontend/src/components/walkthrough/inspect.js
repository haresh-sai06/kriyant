import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'

const V=(...v)=>new T.Vector3(...v)
export function studio(renderer){
 const pm=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
 const env=pm.fromScene(room,.035).texture
 room.dispose();pm.dispose()
 return env
}
export function inspection(label,$,PLANT,signal){
 const root=$('inspect'),canvas=$('object'),glow=$('bloom'),ctx=glow.getContext('2d')
 let r,cam,controls,scene,glass,porcelain,stage,holo,solid,light,deck,outline,grid,bounds,frame,token=0
 const cache=new Map()
 const left=new T.Plane(V(-1,0,0),0),right=new T.Plane(V(1,0,0),0)
 function init(){
  r=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
  r.setPixelRatio(Math.min(2,Math.max(1.25,devicePixelRatio)))
  r.localClippingEnabled=true;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=.82
  r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap
  cam=new T.OrthographicCamera(-3,3,2,-2,.01,100)
  scene=new T.Scene();scene.environment=studio(r);scene.environmentIntensity=.63
  controls=new OrbitControls(cam,canvas);controls.enablePan=false;controls.minZoom=.58;controls.maxZoom=3;controls.maxPolarAngle=1.53
  controls.addEventListener('change',draw)
  light=new T.DirectionalLight(0xfff1dd,1.86);light.position.set(-4,7,4)
  light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.shadow.normalBias=.008
  const rim=new T.DirectionalLight(0xb3eaff,2.3);rim.position.set(4,3,-3)
  scene.add(light,rim,new T.HemisphereLight(0xe6ffff,0x052c34,.45))
  deck=new T.Mesh(new RoundedBoxGeometry(5.1,.19,3.65,5,.093),new T.MeshStandardMaterial({color:0x174f51,metalness:.43,roughness:.26}))
  porcelain=deck.material
  glass=new T.MeshBasicMaterial({color:0x00615d,transparent:true,opacity:.62,toneMapped:false,depthWrite:false})
  deck.position.y=-.103;deck.receiveShadow=true
  const border=[]
  for(let i=0;i<4;i++)for(let j=0;j<=12;j++){
   const theta=(i+j/12)*Math.PI/2
   border.push(V((i===0||i===3?1:-1)*2.39+.15*Math.cos(theta),-.11,(i<2?1:-1)*1.66+.15*Math.sin(theta)))
  }
  outline=new T.LineLoop(new T.BufferGeometry().setFromPoints(border),new T.LineBasicMaterial({color:0x28f2cd,toneMapped:false,transparent:true}))
  grid=new T.GridHelper(100,200,0x0b4e50,0x0b4e50)
  grid.position.y=-.25;grid.material.transparent=true;grid.material.opacity=.46
  scene.add(grid,deck,outline)
  const watcher=new ResizeObserver(resize);watcher.observe(root)
  signal.addEventListener('abort',()=>{close();watcher.disconnect();controls.dispose();scene.environment.dispose();r.dispose();r.forceContextLoss()},{once:true})
 }
 function resize(){
  if(root.hidden||!r)return
  const w=root.clientWidth,h=root.clientHeight
  if(!w||!h)return
  r.setSize(w,h,false);glow.width=w*.5;glow.height=h*.5
  const t=Math.max(2.54,3.38*h/w)
  cam.top=t;cam.bottom=-t;cam.right=t*w/h;cam.left=-cam.right;cam.updateProjectionMatrix();draw()
 }
 function draw(){
  if(root.hidden||!stage)return
  r.render(scene,cam)
  ctx.clearRect(0,0,glow.width,glow.height)
  if(holo.visible)ctx.drawImage(canvas,0,0,glow.width,glow.height)
 }
 function set(v){
  if(!stage)return
  const x=bounds.min.x-.02+(bounds.max.x-bounds.min.x+.04)*v
  left.constant=x;right.constant=-x
  solid.visible=v<1;holo.visible=v>0
  light.castShadow=v===0
  deck.material=v===0?porcelain:glass
  outline.material.opacity=v===0?1:.78
  porcelain.color.setHex(0x5f8884)
  $('sweep').value=Math.round(v*100)
  $('surface').ariaPressed=String(v===0);$('xray').ariaPressed=String(v===1)
  $('phase').textContent=v===0?'Surface':v===1?'Hologram':'Scanning'
  draw()
 }
 function play(){
  if(!stage)return
  cancelAnimationFrame(frame)
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return set(1)
  let start
  function step(now){
   if(!start)start=now
   const u=T.MathUtils.clamp((now-start-520)/1750,0,1)
   if(u>0)set(u*u*(3-2*u))
   if(u<1)frame=requestAnimationFrame(step)
  }
  set(0);frame=requestAnimationFrame(step)
 }
 async function load(k){
  const key=PLANT.models[k],custom=['pump','mixer','packing','filler'].includes(key)
  const url='/walkthrough/'+key+(custom?'-studio':'')
  const [model,lines]=await Promise.all([fetch(url+'.glb',{signal}).then(x=>x.arrayBuffer()),custom?fetch(url+'.json',{signal}).then(x=>x.json()):[]])
  const {scene:body}=await new GLTFLoader().parseAsync(model,'')
  body.updateMatrixWorld(true)
  const meshes=[]
  body.traverse(o=>{
   if(!o.isMesh)return
   o.castShadow=true;o.receiveShadow=true
   o.material.clippingPlanes=[right]
   if(o.name.startsWith('Guard')){o.material.transparent=true;o.material.opacity=.09;o.material.depthWrite=false}
   meshes.push(o)
   if(!custom){
    const edges=new T.EdgesGeometry(o.geometry,37).applyMatrix4(o.matrixWorld)
    for(const n of edges.attributes.position.array)lines.push(n)
    edges.dispose()
   }
  })
  const box=new T.Box3().setFromObject(body,true),size=box.getSize(V()),center=box.getCenter(V())
  const scale=Math.min(4.35/size.x,3.18/size.z,2.93/size.y)
  const ghost=new T.Group(),shell=new T.ShaderMaterial({
   clipping:true,clippingPlanes:[left],transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
   uniforms:{color:{value:new T.Color()}},
   vertexShader:`
   #include <clipping_planes_pars_vertex>
   varying vec3 N;
   void main(){
    vec4 mvPosition=modelViewMatrix*vec4(position,1.);
    N=normalMatrix*normal;
    gl_Position=projectionMatrix*mvPosition;
    #include <clipping_planes_vertex>
   }`,
   fragmentShader:`
   #include <clipping_planes_pars_fragment>
   varying vec3 N; uniform vec3 color;
   void main(){
    #include <clipping_planes_fragment>
    float f=pow(1.-abs(normalize(N).z),3.);
    gl_FragColor=vec4(color*(.18+1.28*f)+vec3(.24*f),.074+.51*f);
    #include <colorspace_fragment>
   }`
  })
  for(const o of meshes){
   const part=new T.Mesh(o.geometry,shell)
   part.matrixAutoUpdate=false;part.matrix.copy(o.matrixWorld);ghost.add(part)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(lines,3))
  const pen=new T.LineBasicMaterial({transparent:true,toneMapped:false,opacity:.95,clippingPlanes:[left],depthWrite:false})
  const ink=new T.LineSegments(geo,pen);ink.renderOrder=3;ghost.add(ink)
  const group=new T.Group();group.add(body,ghost)
  group.scale.setScalar(scale);group.position.set(-center.x*scale,-box.min.y*scale,-center.z*scale)
  return {group,body,ghost,pen,shell,height:size.y*scale}
 }
 async function open(m){
  if(root.hidden)$('guide').dataset.before=$('guide').textContent
  $('guide').textContent='Drag to rotate · Scroll to zoom · Slide to inspect · Esc to return'
  const id=++token
  cancelAnimationFrame(frame)
  root.hidden=false
  $('title').textContent=label(m)
  $('meta').textContent=PLANT.areas[m.d]+'  /  LINE '+m.line
  $('phase').textContent='Loading'
  $('condition').textContent=m.warning||'Illustrative equipment model'
  $('condition').className=m.warning?'warn':''
  try{
   if(!r)init()
   if(stage){scene.remove(stage);stage=null}
   resize()
   if(!cache.has(m.k))cache.set(m.k,load(m.k))
   const a=await cache.get(m.k)
   if(id!==token)return
   stage=a.group;solid=a.body;holo=a.ghost
   scene.add(stage);stage.updateMatrixWorld(true)
   bounds=new T.Box3().setFromObject(solid,true)
   a.shell.uniforms.color.value.setHex(m.warning?0xff7607:0x1cffda)
   a.pen.color.setHex(m.warning?0xffcd81:0x8effed)
   controls.target.set(0,a.height*.43,0)
   cam.position.copy(controls.target).add(V(-3.6,3.12,11));cam.zoom=1;cam.updateProjectionMatrix();controls.update()
   play()
  }catch(err){if(signal.aborted)return;$('phase').textContent='Inspection unavailable';console.error(err)}
 }
 function close(){if(!root.hidden)$('guide').textContent=$('guide').dataset.before; ++token;cancelAnimationFrame(frame);root.hidden=true}
 $('leave').onclick=close
 $('surface').onclick=()=>{cancelAnimationFrame(frame);set(0)}
 $('xray').onclick=()=>{cancelAnimationFrame(frame);set(1)}
 $('replay').onclick=play
 $('sweep').oninput=e=>{cancelAnimationFrame(frame);set(+e.target.value/100)}
 return {open,close,visible:()=>!root.hidden}
}
