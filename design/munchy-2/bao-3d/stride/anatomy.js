import * as T from 'three'
import {grid} from './shape.js'
const {sin,cos,PI}=Math
const ease=x=>x*x*(3-2*x)
const V=T.Vector3
// Cross sections follow a curved centreline from an embedded root to the tip.
// The two radii describe the thickness across the limb and through its depth.
const arm=[
 [.69,.944,.344,.001,.001],[.764,.858,.394,.092,.094],
 [.825,.800,.429,.113,.118],[.897,.715,.468,.142,.151],
 [.96,.64,.50,.167,.175],[1.006,.582,.508,.165,.17],
 [1.048,.533,.516,.137,.14],[1.076,.498,.518,.094,.098],
 [1.096,.474,.519,.054,.056],[1.103,.465,.52,.0002,.0002]]
// Short one-piece shoes. Each is attached exclusively to its ankle.
const ankleHeight=.103, footDepth=.31
const leg=[
 [.38,.329,.26,.0001,.0001],[.38,.312,.26,.088,.105],
 [.38,.275,.26,.151,.179],[.38,.219,.26,.187,.218],
 [.38,.155,.26,.199,.232],[.38,.093,.26,.185,.218],
 [.38,.042,.26,.146,.172],[.38,.014,.26,.087,.099],
 [.38,.007,.26,.0002,.0002]].map(([x,y,z,w,d])=>[x,y-.155+ankleHeight,footDepth,w,d])
// Uniform cubic B-spline across each entire section. Smoothing position
// and radius together gives the mitten and shoe a tangent at the pole.
export const segments=80, rings=81
function section(rows,t){
 const u=t*(rows.length-1),i=Math.min(rows.length-2,Math.floor(u)),f=u-i
 const row=j=>{
   if(j>=0 && j<rows.length)return rows[j]
   const v=rows[j<0?1:rows.length-2]
   return [v[0],v[1],v[2],-v[3],-v[4]]
 }
 const a=row(i-1),b=row(i),c=row(i+1),d=row(i+2)
 return a.map((v,k)=>((1-f)**3*v+(4-6*f*f+3*f**3)*b[k]+(1+3*f+3*f*f-3*f**3)*c[k]+f**3*d[k])/6)
}
function shape(rows,s,upper,indices){
 const samples=Array.from({length:rings},(_,j)=>section(rows,j/(rings-1)))
 const ids=[],weights=[]
 const g=grid(segments,rings,(i,j)=>{
   const t=j/(rings-1),ang=2*PI*i/segments,[cx,cy,cz,rx,rz]=samples[j]
   const bend=upper?.62:0,across=rx*cos(ang)
   const x=s*(cx+cos(bend)*across),y=cy+sin(bend)*across,z=cz+s*rz*sin(ang)
   const a=ease(T.MathUtils.clamp((t-.04)/.31,0,1)),b=ease(T.MathUtils.clamp((t-.225)/.221,0,1))
   ids.push(0,indices[0],indices[1],0)
   if(upper)weights.push(1-a,a*(1-b),a*b,0)
   else weights.push(0,0,1,0)
   const c=new T.Color(upper?'#ef7717':'#e5680f').lerp(new T.Color('#ffa335'),Math.min(1,t*1.14))
   if(!upper)c.lerp(new T.Color('#ffb05a'),ease(T.MathUtils.clamp((t-.695)/.19,0,1)))
   return [x,y,z,c]
 })
 g.setAttribute('skinIndex',new T.Uint16BufferAttribute(ids,4))
 g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4))
 return g
}
export function rig(body){
 const bones=[],limbs=[]
 function joint(p,name,...xyz){
   let b=new T.Bone();b.name=name;b.position.set(...xyz);p.add(b);bones.push(b);return b
 }
 const root=joint(body,'Torso',0,0,0)
 for(const s of [-1,1]){
   const id=s<0?'L':'R'
   for(const upper of [true,false]){
     const idx=bones.length
     const base=upper?joint(root,'Shoulder_'+id,s*.825,.80,.429):joint(root,'Hip_'+id,s*.38,ankleHeight+.17,footDepth)
     const tip=upper?joint(base,'Wrist_'+id,s*.16,-.19,.071):joint(base,'Ankle_'+id,0,-.17,0)
     const part=new T.SkinnedMesh(shape(upper?arm:leg,s,upper,[idx,idx+1]),new T.MeshStandardMaterial({vertexColors:true,roughness:.56}))
     part.name=(upper?'Arm_':'Foot_')+id;body.add(part)
     limbs.push({s,upper,base,tip,part})
   }
 }
 // Bind in model space. Body motion is shared by the joints and garments.
 body.updateMatrixWorld(true)
 const skeleton=new T.Skeleton(bones)
 for(const {part} of limbs)part.bind(skeleton)

 const times=[],channels=new Map()
 function key(m,attr){
   let name=m.name+'.'+attr
   if(!channels.has(name))channels.set(name,[])
   channels.get(name).push(...m[attr].toArray())
 }
 for(let k=0;k<=24;k++){
   const t=k/24,h=ease(t)
   times.push(t)
   body.rotation.z=.134*h
   // Roll about the planted foot. Its centre remains fixed in world space.
   const angle=body.rotation.z
   body.position.set(.38*(cos(angle)-1)+ankleHeight*sin(angle),0,0)
   for(const {s,upper,base,tip} of limbs){
     // Solve wrist and ankle centres in torso space. The inner segments
     // bend towards them while the visible palm and sole retain their volume.
     const right=s===1,arc=Math.sin(PI*h)
     const centre=new V()
     if(upper){
       base.position.set(s*(.825+.048*h),.8+.028*h,.429+.052*h)
       base.rotation.set(.12*h,-s*.34*h,s*1.05*h)
       centre.set(s*.985,.61,.5).lerp(new V(s*(right?1.14:1.112),right?.867:.827,right?.62:.752),h)
       centre.z+=.049*arc
       tip.rotation.set(0,-s*.25*h,s*(right?1.64:1.29)*h,'YXZ')
       tip.scale.set(1+.475*h,1+.37*h,1+.475*h)
       const inverse=base.quaternion.clone().invert()
       tip.position.copy(centre).sub(base.position).applyQuaternion(inverse)
       tip.quaternion.premultiply(inverse)
       key(tip,'scale')
       key(base,'position');key(tip,'position')
     }else{
       // No position or scale channels on the hips or ankles. Keep the left
       // sole level and turn the right toe slightly as the body leans.
       base.rotation.x=right?-.205*h:0
       tip.rotation.set(right?.095*h:0,right?-.22*h:0,right?.138*h:-angle,'YZX')
     }
     key(base,'quaternion');key(tip,'quaternion')
   }
   body.updateMatrixWorld(true)
   let y=Infinity
   for(const {upper,part} of limbs)if(!upper){
     const box=new T.Box3().setFromObject(part,true)
     y=Math.min(y,box.min.y)
   }
   body.position.y=-y
   key(body,'position');key(body,'quaternion')
 }
 const tracks=[...channels].map(([name,data])=>!name.endsWith('.quaternion')?new T.VectorKeyframeTrack(name,times,data):new T.QuaternionKeyframeTrack(name,times,data))
 for(const m of [body,...bones]){
   for(const attr of ['position','quaternion','scale']){
     const first=channels.get(m.name+'.'+attr)
     if(first)m[attr].fromArray(first)
   }
 }
 body.updateMatrixWorld(true)
 return [new T.AnimationClip('Step',1,tracks)]
}
