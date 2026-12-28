import * as T from 'three'

// Restrict the physical roller bridges to the authored simulator line.
// All other dependencies get directional overlays, without asserting a pipe location.
export function transferTracks(scene,links,physical,by){
 const steel=new T.MeshStandardMaterial({color:0xa8bec6,metalness:.74,roughness:.28})
 const belt=new T.MeshStandardMaterial({color:0x153b47,roughness:.6})
 function beam(x,y,z,w,h,d,material){
  const part=new T.Mesh(new T.BoxGeometry(w,h,d),material)
  part.position.set(x,y,z)
  scene.add(part)
  return part
 }
 const roller=new T.CylinderGeometry(.075,.075,1,14).rotateX(Math.PI/2)
 const chevron=new T.ConeGeometry(.13,.36,5).rotateX(Math.PI/2)
 for(const link of links){
  const u=by.get(link.a),v=by.get(link.b)
  const light=new T.MeshBasicMaterial({color:0x4bffe0})
  const parts=new T.Group()
  scene.add(parts)
  const mid=(u.x+v.x)/2
  if(physical){
   const length=v.x-u.x-2.6
   const track=(x,y,z,w,h,d,mat)=>parts.add(beam(x,y,z,w,h,d,mat))
   track(mid,.72,0,length,.16,1.12,belt)
   for(const side of [-1,1]){
    track(mid,.84,side*.55,length,.14,.095,steel)
    track(mid,.81,side*.61,length,.047,.03,light)
    for(const end of [-1,1]){
     track(mid+end*.91,.34,side*.45,.115,.68,.115,steel)
     track(mid+end*.91,.02,side*.45,.28,.06,.22,belt)
    }
   }
   for(let i=0;i<16;i++){
    const cylinder=new T.Mesh(roller,steel)
    cylinder.position.set(mid+(i-7.5)*length/16,.87,0);parts.add(cylinder)
   }
   link.curve=new T.LineCurve3(new T.Vector3(mid-length/2,1.03,0),new T.Vector3(mid+length/2,1.03,0))
   const carrier=new T.Group()
   carrier.add(beam(0,0,0,.78,.08,.78,steel),beam(0,.045,0,.48,.03,.52,belt),beam(0,0,.405,.58,.046,.04,light))
   link.carrier=carrier
   parts.add(carrier)
   for(let i=-1;i<=1;i++){
    const arrow=new T.Mesh(chevron,light)
    arrow.position.set(mid+i*.38,1.08,.57)
    arrow.rotation.y=Math.PI/2;parts.add(arrow)
   }
  }else{
   link.curve=new T.CatmullRomCurve3(Array.from({length:link.path.geometry.attributes.position.count},(_,i)=>new T.Vector3().fromBufferAttribute(link.path.geometry.attributes.position,i)))
   const arrow=new T.Mesh(chevron,light)
   arrow.scale.setScalar(1.75)
   arrow.position.copy(link.curve.getPoint(.56))
   arrow.lookAt(link.curve.getPoint(.6))
   parts.add(arrow)
   link.carrier=new T.Mesh(new T.SphereGeometry(.12,8,6),light)
   parts.add(link.carrier)
  }
  link.parts=parts;link.light=light
  link.carrier.position.copy(link.curve.getPoint(.35))
 }
 return (time)=>{
  for(const link of links)if(link.parts.visible&&!link.halted){
   link.carrier.position.copy(link.curve.getPoint((time/3200+link.a*.19)%1))
  }
 }
}
