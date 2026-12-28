import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
export async function loadModels(names,signal){
 const loader=new GLTFLoader()
 const shapes=await Promise.all(names.map(async name=>{
  const res=await fetch('/walkthrough/'+name+'.glb',{signal})
  if(!res.ok)throw Error('Machine model unavailable')
  const bytes=await res.arrayBuffer()
  const {scene:model}=await loader.parseAsync(bytes,'')
  model.updateMatrixWorld(true)
  const parts=[]
  model.traverse(o=>{
   if(!o.isMesh)return
   const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone()
   for(const key of Object.keys(g.attributes))if(!['position','normal'].includes(key))g.deleteAttribute(key)
   g.applyMatrix4(o.matrixWorld)
   const rgb=new Float32Array(g.attributes.position.count*3)
   for(let i=0;i<rgb.length;i+=3)o.material.color.toArray(rgb,i)
   g.setAttribute('color',new T.BufferAttribute(rgb,3));parts.push(g)
  })
  return mergeGeometries(parts)
 }))
return shapes
}