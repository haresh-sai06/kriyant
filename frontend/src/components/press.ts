import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export function mountPress(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, alpha:true, antialias:true });
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-4,4,4,-4,.1,60);
  const assembly = new T.Group();
  scene.add(assembly);
  const steel = 0x687782, pearl = 0xe2e6ea, carbon = 0x26313c, blue = 0x165de8, orange = 0xff772b;
  const materials = new Map<number,T.MeshStandardMaterial>();
  function part(geometry:T.BufferGeometry, color:number, x:number,y:number,z:number) {
    if (!materials.has(color)) materials.set(color,new T.MeshStandardMaterial({color,metalness:color===steel?.52:.16,roughness:.38}));
    const mesh = new T.Mesh(geometry,materials.get(color));
    mesh.position.set(x,y,z);
    assembly.add(mesh);
    return mesh;
  }
  function box(x:number,y:number,z:number,w:number,h:number,d:number,color:number) {
    return part(new RoundedBoxGeometry(w,h,d,2,Math.min(.055,w/5,h/5,d/5)),color,x,y,z);
  }
  function rod(x:number,y:number,z:number,r:number,h:number,color:number) {
    return part(new T.CylinderGeometry(r,r,h,48),color,x,y,z);
  }
  box(0,.18,0,4.45,.34,2.62,carbon);
  box(0,.77,0,4.2,.98,2.42,pearl);
  box(0,1.32,0,4.38,.22,2.54,steel);
  box(0,1.49,0,3.93,.13,2.32,carbon);
  for (let i=-4;i<=4;i++) box(i*.28,1.59,0,.24,.1,1.82,steel);
  for (const side of [-1,1]) {
    const x=1.68*side;
    box(x,2.92,-.53,.65,2.91,1.16,pearl);
    box(x,2.92,.054,.46,2.74,.04,blue);
    box(.98*side,.76,1.223,1.89,.76,.04,0xb4c0cb);
    box(.98*side,.76,1.25,1.82,.7,.05,pearl);
    box(.25*side,.86,1.29,.07,.31,.07,carbon);
    rod(x,2.93,.8,.117,2.85,steel);
    for(const y of [1.67,3.14,4.19,5.24]) rod(x,y,.8,.21,.19,carbon);
    for(let i=0;i<8;i++) box(2.11*side,.54+i*.053,0,.035,.027,1.36,carbon);
    for(const y of [1.32,4.59,5]) {
      for(const dx of [-.22,.22]) rod(x+dx,y,1.28,.048,.06,carbon).rotation.x=Math.PI/2;
    }
    const path=new T.CatmullRomCurve3([new T.Vector3(side*.56,5.65,0), new T.Vector3(side*1.1,5.9,-.14),new T.Vector3(side*1.65,5.7,-.42),new T.Vector3(x,5.1,-.42)]);
    part(new T.TubeGeometry(path,32,.046,10,false),carbon,0,0,0);
  }
  box(0,4.8,0,4.38,.85,2.54,pearl);
  box(0,4.38,0,4.32,.12,2.5,blue);
  box(0,4.81,1.28,2.04,.44,.055,carbon);
  for(let i=0;i<9;i++) box(-.76+i*.19,4.81,1.315,.085,.12+.18*Math.abs(Math.sin(i)),.03,blue);
  for(const [y,r,h,c] of [[5.5,.7,.54,blue],[5.8,.76,.12,carbon],[5.91,.48,.14,steel],[4.13,.82,.36,carbon],[3.75,.51,.55,steel],[3.44,.72,.16,blue],[2.83,.47,.32,steel],[2.59,.58,.18,carbon],[1.75,.76,.22,carbon],[1.92,.49,.15,steel]]) rod(0,y,0,r,h,c);
  box(0,3.15,0,3.71,.45,1.88,blue);
  for(let i=-5;i<=5;i++) box(i*.25,3.15,.95,.13,.32,.025,carbon).rotation.z=-.45;
  box(2.21,3,-.24,.5,.16,.24,steel);
  box(2.46,3,.3,.75,1.18,.48,carbon);
  box(2.46,3.16,.55,.6,.62,.04,0x739cb9);
  for(let i=0;i<3;i++) rod(2.25+i*.21,2.64,.58,.072,.09,[orange,steel,blue][i]).rotation.x=Math.PI/2;
  scene.add(new T.HemisphereLight(0xffffff,0xbccbe0,1.65));
  for(const [x,y,z,power] of [[-4,9,5,2.35],[3,4,-6,1.85]]) {
    const light=new T.DirectionalLight(0xffffff,power);
    light.position.set(x,y,z); scene.add(light);
  }
  const indicator = box(2.46,3.16,.58,.44,.09,.03,steel);
  let angle=.57, elevation=.32, zoom=1;
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if (!w || !h) return;
    const half=Math.max(4.27,3.45*h/w)/zoom;
    camera.top=half;camera.bottom=-half;camera.right=half*w/h;camera.left=-camera.right;
    camera.position.set(12*Math.sin(angle),3+12*Math.tan(elevation),12*Math.cos(angle));
    camera.lookAt(0,3,0);camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  const observer=new ResizeObserver(()=>{renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);draw();});
  observer.observe(canvas);
  return {
    signal(high:boolean){indicator.material=materials.get(high ? orange : blue)!;draw();},
    rotate(dx:number,dy:number){ angle+=dx*.012;elevation=T.MathUtils.clamp(elevation+dy*.008,-.05,1.15);draw(); },
    scale(by:number){zoom=T.MathUtils.clamp(zoom+by,.65,1.65);draw();},
    reset(){angle=.57;elevation=.32;zoom=1;draw();},
    dispose(){observer.disconnect();assembly.children.forEach(m=>(m as T.Mesh).geometry.dispose());materials.forEach(m=>m.dispose());renderer.dispose();}
  };
}
