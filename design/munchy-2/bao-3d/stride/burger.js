import * as T from 'three'
import {band,ball,polar} from './shape.js'
const {cos,sin}=Math
// Keep the original seam at each wrist, add volume towards the centre.
const front=a=>T.MathUtils.smoothstep(cos(a),.67,.91)
export function costume(p){
 // The centre of the brim sits higher than the rear. Both temples stay level.
 const cap=band(p,'Brioche','#f8961b',a=>{
   const tuck=.393*(1-cos(a))**2/(.72+(1-cos(a))**2)-.065*cos(a)
   return [[1.068,1.39-tuck],[1.111,1.491-tuck],[1.047,1.729-tuck*.60],[.89,1.958-tuck*.38],[.668,2.12],[.39,2.222],[.13,2.256],[.001,2.26],[.001,2.088],[.14,2.04],[.5,1.87],[.805,1.64],[.836,1.437-tuck],[.934,1.349-tuck],[1.013,1.344-tuck]]
 },.335)
 for(const [r0,n] of [[.276,5],[.622,9],[.875,10],[1.017,12]]){
  for(let i=0;i<n;i++){
   const a=6.283*(i/n+.57*r0)+.067*sin(2.62*i), r=r0+.042*sin(41*i+7*r0)
   const hit=new T.Raycaster(new T.Vector3(...polar(a,r,3)),new T.Vector3(0,-1,0)).intersectObject(cap)[0]
   const q=ball(p,'Sesame','#ffe7bc',0,0,0,.053,.031,.098,.37)
   q.position.copy(hit.point).addScaledVector(hit.normal,.012)
   q.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),hit.normal)
   q.rotateY(i*4.27)
  }
 }
 band(p,'Lower bun','#f78c21',[[.001,.006],[.39,.054],[.684,.072],[.878,.106],[.964,.165],[.986,.237],[.961,.285],[.804,.298],[.56,.22],[.001,.145]],.4)
 band(p,'Leaf lettuce','#95bd10',a=>{
   const w=.042*cos(14*a+1.42)+.012*sin(9*a+.41)+.036*cos(a)**4,r=1.079+.033*cos(11*a)
   return [[.68,.201],[.912,.236],[r-.087,.227+w*.77],[r-.008,.246+w],[r+.014,.267+w],[r+.002,.291+w],[r-.073,.279+w*.71],[.956,.312+w*.21],[.68,.30]]
 },.36)
 band(p,'Grilled patty','#86340e',a=>{
   const r=1.006+.014*sin(a*28)+.008*sin(47*a+.37)
   return [[.71,.268],[r-.069,.276],[r,.327],[r+.01,.372],[r-.01,.414],[r-.076,.462],[.74,.46]]
 },.53)
 // Small embedded clumps keep the edge irregular even in profile.
 const crumb=new T.SphereGeometry(1,12,8)
 for(let i=0;i<106;i++){
   let a=i*2.39996323
   let m=ball(p,'Char',i%3?'#86300b':'#762209',...polar(a,.962+.012*cos(i*13),.36+.038*sin(17*i)),.089,.063,.07,.53)
   m.geometry=crumb
   m.rotation.set(.31*cos(i),a,.46*sin(4*i),'YXZ')
 }
 band(p,'Cheddar','#ffbc05',a=>{
   let t=(.5+.5*cos(4*(a+.415)))**4
   return [[.77,.453],[.965,.435],[1.052+.063*t,.444-.135*t],[1.08+.061*t,.489-.133*t],[1.022,.536-.048*t],[.78,.524]]
 },.32)
 band(p,'Tomato','#f02e14',a=>{
   const r=1.021-.045*(.5+.5*cos(6*a))**3,lip=front(a)
   return [[.84,.498],[r,.518-.032*lip],[r+.028,.531-.024*lip],[r+.026,.566+.012*lip],[r-.016,.575+.022*lip],[.86,.563+.022*lip]]
 },.26)
}
