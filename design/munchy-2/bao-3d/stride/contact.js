import * as T from 'three'
import {MeshBVH} from 'three-mesh-bvh'

// Bake short-range, pose-independent occlusion into the large static meshes.
// Moving limbs are excluded from both the occluders and the receivers.
export function bake(root) {
  root.updateMatrixWorld(true)
  const objects=[], positions=[], indices=[], occurrences=new Map()
  for(const group of root.children.filter(m=>['Wardrobe','Mandarin'].includes(m.name))){
    group.traverse(m=>{
      if(!m.isMesh)return
      let g=m.geometry,p=g.attributes.position,off=positions.length/3,v=new T.Vector3()
      for(let i=0;i<p.count;i++){
        v.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld)
        positions.push(v.x,v.y,v.z)
      }
      for(let i=0;i<(g.index?.count??p.count);i++)indices.push(off+(g.index?g.index.getX(i):i))
      occurrences.set(g,(occurrences.get(g)||0)+1)
      objects.push(m)
    })
  }
  let geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setIndex(indices)
  const tree=new MeshBVH(geo), ray=new T.Ray(), n=new T.Vector3(), pt=new T.Vector3()
  const directions=Array.from({length:40},(_,i)=>new T.Vector3().setFromSphericalCoords(1,Math.acos(1-2*(i+.5)/40),2.399963*i))
  for(const m of objects){
    let g=m.geometry, p=g.attributes.position
    if(m.name==="Mandarin"||occurrences.get(g)>1||p.count<600||!g.index)continue
    const normalMatrix=new T.Matrix3().getNormalMatrix(m.matrixWorld)
    const ao=new Float32Array(p.count)
    for(let i=0;i<p.count;i++){
      pt.fromBufferAttribute(p,i).applyMatrix4(m.matrixWorld)
      n.fromBufferAttribute(g.attributes.normal,i).applyNormalMatrix(normalMatrix)
      ray.origin.copy(pt).addScaledVector(n,.004)
      let block=0
      for(const d of directions){
        let w=d.dot(n)
        if(w<.09)continue
        ray.direction.copy(d)
        const hit=tree.raycastFirst(ray,T.DoubleSide,.001,.22)
        if(hit)block+=w*(1-hit.distance/.22)
      }
      ao[i]=Math.min(1,block*.1)
    }
    // Smooth across neighboring triangles to remove sampling noise.
    for(let pass=0;pass<2;pass++){
      let sum=ao.slice(),count=new Float32Array(p.count).fill(1)
      for(let i=0;i<g.index.count;i++){
        let a=g.index.getX(i),b=g.index.getX(i%3===2?i-2:i+1)
        sum[a]+=ao[b];count[a]++
      }
      for(let i=0;i<p.count;i++)ao[i]=.4*ao[i]+.6*sum[i]/count[i]
    }
    let color=g.attributes.color||new T.BufferAttribute(new Float32Array(p.count*3).fill(1),3)
    for(let i=0;i<p.count;i++){
      const w=ao[i]
      color.setXYZ(i,color.getX(i)*(1-.54*w),color.getY(i)*(1-.67*w),color.getZ(i)*(1-.74*w))
    }
    g.setAttribute('color',color)
    m.material=m.material.clone()
    m.material.vertexColors=true
  }
}
