import {segments,rings} from './anatomy.js'
import {grade} from './grade.js'
import * as T from 'three'
import {grid,radius} from './shape.js'
const V=T.Vector3
// Sample the real skinned vertices in the body's coordinate frame. Each
// supporting plane bounds the entire step, including the two extremes.
function envelopes(body,clip){
 const mix=new T.AnimationMixer(body),action=mix.clipAction(clip)
 action.clampWhenFinished=true;action.setLoop(T.LoopOnce,1);action.play()
 const patterns=body.children.filter(o=>o.isSkinnedMesh).map(part=>{
  let planes=[]
  for(let i=0;i<86;i++){
    const n=new V().setFromSphericalCoords(1,Math.acos(1-2*(i+.5)/86),i*2.39996323)
    planes.push(new T.Plane(n,Infinity))
  }
  return {part,planes,box:new T.Box3()}
 })
 for(let step=0;step<=12;step++){
   mix.setTime(step/12);body.updateMatrixWorld(true)
   for(let {part,planes,box} of patterns){
     const p=new V()
     for(let i=0;i<part.geometry.attributes.position.count;i++){
       // Only the upper arm threads through a sleeve. The distal mitten
       // sweeps above the outside of the outfit and must not carve it away.
       if(i%rings>2*(part.name.startsWith('Arm')?11:30))continue
       part.getVertexPosition(i,p)
       box.expandByPoint(p)
       for(const plane of planes)plane.constant=Math.min(plane.constant,-plane.normal.dot(p)-.006)
     }
   }
 }
 action.stop();mix.stopAllAction();body.updateMatrixWorld(true)
 for(const pat of patterns)pat.box.expandByScalar(.018)
 return patterns
}
function divide(poly,plane){
 const inner=[],outer=[]
 for(let i=0;i<poly.length;i++){
   let a=poly[i],b=poly[(i+1)%poly.length],u=plane.distanceToPoint(a.p),v=plane.distanceToPoint(b.p)
   ;(u<=0?inner:outer).push(a)
   if((u>0)!==(v>0)){
     const t=u/(u-v),q={p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize()}
     inner.push(q);outer.push(q)
   }
 }
 return [inner,outer]
}
// Preserve the material and smooth normals of the original panel, including
// across the new triangular facets. Only cut panels receive a turned edge.
function cut(panel,pattern){
 const {planes,box,part}=pattern
 const source=panel.geometry, pos=source.attributes.position, norm=source.attributes.normal
 const map=panel.matrix, inv=map.clone().invert(), remap=new Map()
 const out=[],normal=[],idx=[],range=new T.Box3()
 let hits=0
 function write(v){
   if(remap.has(v))return remap.get(v)
   const i=out.length/3
   v.p.clone().applyMatrix4(inv).toArray(out,out.length)
   v.n.toArray(normal,normal.length)
   remap.set(v,i)
   return i
 }
 function emit(poly){
   for(let j=2;j<poly.length;j++)idx.push(write(poly[0]),write(poly[j-1]),write(poly[j]))
 }
 const vertices=Array.from({length:pos.count},(_,i)=>({p:new V().fromBufferAttribute(pos,i).applyMatrix4(map),n:new V().fromBufferAttribute(norm,i)}))
 for(let i=0;i<source.index.count;i+=3){
   let polygon=[0,1,2].map(k=>vertices[source.index.getX(i+k)])
   range.setFromPoints(polygon.map(q=>q.p))
   if(!box.intersectsBox(range)||planes.some(pl=>polygon.every(q=>pl.distanceToPoint(q.p)>0))){
     emit(polygon);continue
   }
   let original=polygon,patches=[]
   for(const plane of planes){
     if(!polygon.length)break
     if(polygon.every(v=>plane.distanceToPoint(v.p)<=0))continue
     const [left,right]=divide(polygon,plane)
     if(right.length>=3)patches.push(right)
     polygon=left
   }
   if(polygon.length<3){emit(original);continue}
   hits++
   for(const p of patches)emit(p)
   // Roll the new edge into a lining buried in the underlying dough.
   const arm=part.name.startsWith('Arm'),side=part.name.endsWith('L')?-1:1
   const inward=arm?new V(-side*.172,.011,-.032):new V(0,.168,0)
   for(let j=0;j<polygon.length;j++){
     const a=polygon[j],b=polygon[(j+1)%polygon.length]
     const wall=planes.find(pl=>Math.abs(pl.distanceToPoint(a.p))<1e-6&&Math.abs(pl.distanceToPoint(b.p))<1e-6)
     if(!wall)continue
     let prev=[a,b]
     for(const t of [.09,.24,1]){
       const next=[a,b].map(v=>({
         p:v.p.clone().addScaledVector(inward,t).addScaledVector(wall.normal,-.006*Math.min(t*5,1)),
         n:v.n.clone().lerp(wall.normal.clone().negate(),Math.min(t*4,1)).normalize()
       }))
       emit([prev[0],prev[1],next[1],next[0]]);prev=next
     }
   }
 }
 if(!hits)return
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(out,3));g.setAttribute('normal',new T.Float32BufferAttribute(normal,3));g.setIndex(idx)
 panel.geometry=g;panel.material=panel.material.clone();panel.material.side=T.DoubleSide
 panel.userData.openings=[...(panel.userData.openings||[]),part.name]
}
export function fit(body,wardrobe,clip){
 const patterns=envelopes(body,clip)
 grade(wardrobe)
 for(const panel of wardrobe.children){
  if(!panel.isMesh||!panel.geometry.index||panel.geometry.attributes.color)continue
  panel.updateMatrix()
  // Burger has an open side. Drape the continuous upper edge under each
  // resting hand so it stays finished when the wrist lifts clear of it.
  if(['Tomato','Cheddar','Grilled patty'].includes(panel.name)){
    const p=panel.geometry.attributes.position
    const arms=patterns.filter(({part})=>part.name.startsWith('Arm'))
    const restAngle=Math.atan2(.955,.495)
    for(let i=0;i<p.count;i++){
      const a=Math.atan2(Math.abs(p.getX(i)),p.getZ(i))
      const delta=a-restAngle
      const tuck=Math.exp(-(((delta+.015)/.282)**4))
      const h=p.getY(i)
      p.setY(i,h-.257*tuck*T.MathUtils.smoothstep(h,.17,.68))
      if(panel.name==='Tomato'){
        const r=Math.hypot(p.getX(i),p.getZ(i))
        const pull=1-.118*tuck*(1-T.MathUtils.smoothstep(r,.86,.99))
        p.setX(i,p.getX(i)*pull)
        p.setZ(i,p.getZ(i)*pull)
      }
    }
    panel.geometry.computeVertexNormals()
    if(panel.name==='Tomato')panel.userData.openings=arms.map(({part})=>part.name)
    // These layers have an open neckline below the wrists.
    continue
  }
  panel.geometry.computeBoundingBox()
  const bounds=panel.geometry.boundingBox.clone().applyMatrix4(panel.matrix)
  for(const pat of patterns)if(pat.box.intersectsBox(bounds))cut(panel,pat)
 }
 // A flexible, rolled facing wraps the root independently of the fixed panel.
 const cloth=wardrobe.children.find(m=>['Lower bun','Roasted nori','Pleated wrapper','Folded corn tortilla'].includes(m.name))
 for(const {part} of patterns){
   const arm=part.name.startsWith('Arm')
   if(arm && cloth.name==='Lower bun')continue
   const color=arm?cloth.material.color.clone():cloth.material.color.clone().multiplyScalar(.82)
   if(!arm){
     // Turn a shallow fabric lining back under the cut. It spans the
     // swept ankle opening inside the shell, below the brown filling.
     const side=part.name.endsWith('L')?-1:1
     const inset=grid(80,22,(i,j)=>{
       const phi=i*Math.PI/40,t=j/21
       const x=side*(.414+.354*t*Math.cos(phi)),z=.23+.41*t*Math.sin(phi)
       const r2=x*x+z*z
       return [x,.092+.125*r2+.011*t*t,z]
     })
     const returnPanel=new T.Mesh(inset,new T.MeshStandardMaterial({
       color:cloth.material.color,roughness:.57,side:T.DoubleSide
     }))
     returnPanel.name='Ankle facing '+part.name
     wardrobe.add(returnPanel)
   }
   if(arm){
     // Sew a curved underlay into the shoulder. Its corners turn into the
     // shell, keeping skin covered above the cuff while the arm is down.
     const side=part.name.endsWith('L')?-1:1
     const backing=grid(56,19,(i,j)=>{
       const phi=i*Math.PI/28,t=j/18
       const a=side*(1.103+.277*t*Math.sin(phi))
       const y=.805+.344*t*Math.cos(phi)
       const r=radius(y)+.047-.052*T.MathUtils.smoothstep(t,.78,1)
       return [r*Math.sin(a),y,r*Math.cos(a)]
     })
     const piece=new T.Mesh(backing,new T.MeshStandardMaterial({color,roughness:.66,side:T.DoubleSide}))
     piece.name='Shoulder lining '+part.name
     wardrobe.add(piece)
   }
   lining(wardrobe,part,color,arm,arm && cloth.name==="Pleated wrapper")
 }
 const seams=wardrobe.children.filter(m=>m.userData.openings).map(m=>[m.name,m.userData.openings])
 console.log('Tailored panels',seams)
}

// The inner edge uses the same weights as the limb it wraps. The fabric
// flares toward the panel, then turns inward to hide the cut in side views.
function lining(parent,part,color,arm,padded){
 const a=part.geometry.attributes
 const rows=arm?[[3,.009],[6,.042],[9,.065],[11,.03],[12,.013],[12,.001],[11,-.004],[9,-.005]]:
   [[9,.004],[12,.033],[15,.037],[17,.014],[19,.003],[19,-.009],[15,-.009]]
 if(padded)rows.splice(3,0,[10,.055])
 const weight=[],joint=[],xyz=[],faces=[]
 const h=rows.length
 for(let i=0;i<segments;i++)for(let j=0;j<h;j++){
   const [ring,d]=rows[j],id=i*rings+2*ring
   const q=new V().fromBufferAttribute(a.position,id)
   const across=q.clone().sub(new V().fromBufferAttribute(a.position,((i+segments/2)%segments)*rings+2*ring)).normalize()
   q.addScaledVector(across,d)
   // Fill the unused end of a shoulder opening as the arm swings. Flare
   // the outer fold across the cut and anchor its perimeter to the torso.
   const gusset=j===2 || (padded && j===3)
   if(gusset && !arm){
     // Anchor an oval seat around the full toe travel. The inner hem
     // follows the ankle, so the far edge stays closed when Bao steps.
     const side=part.name.endsWith('L')?-1:1
     const phi=2*Math.PI*i/segments
     q.x=side*(.423+.336*Math.cos(phi))
     q.z=.23+side*.431*Math.sin(phi)
     q.y=.117+.278*(q.x*q.x+q.z*q.z)
   }else if(gusset){
     const side=part.name.endsWith('L')?-1:1
     const phi=2*Math.PI*i/segments
     q.y=.813+.211*Math.cos(phi)
     q.z=.43+side*.165*Math.sin(phi)
     const r=radius(q.y)+.082+(j===3?.01:0)
     q.x=side*Math.sqrt(r*r-q.z*q.z)
   }
   q.toArray(xyz,xyz.length)
   for(let k=0;k<4;k++){
     weight.push(gusset?Number(k===0):a.skinWeight.getComponent(id,k))
     joint.push(a.skinIndex.getComponent(id,k))
   }
   const u=i*h+j,v=((i+1)%segments)*h+j,w=i*h+(j+1)%h,x=((i+1)%segments)*h+(j+1)%h
   faces.push(u,v,w,v,x,w)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(joint,4))
 g.setAttribute('skinWeight',new T.Float32BufferAttribute(weight,4))
 g.setIndex(faces);g.computeVertexNormals()
 const m=new T.SkinnedMesh(g,new T.MeshStandardMaterial({color,roughness:.68,side:T.DoubleSide}))
 m.name='Facing_'+part.name
 parent.add(m);m.bind(part.skeleton,part.bindMatrix)
}
