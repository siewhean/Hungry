import * as T from 'three'
import {grid,band,ball,polar,pipe,radius,mesh,group} from './shape.js'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
const {PI,cos,sin,max,min}=Math,tau=PI*2
const shell='#ffb11e',red='#db3013',cream='#fff3d4',leaf='#82b014'
const clamp=x=>max(0,min(1,x))
const smooth=x=>clamp(x)**2*(3-2*clamp(x))
const edge=a=>1.506-1.16*(1-clamp(cos(a)))**1.42
const fold=a=>.539+.334*sin(a)**2-.585*sin(a)**10+.83*smooth(-cos(a)*2.17)
export function costume(p){
 let seed=713
 const random=()=> (seed=seed*16807%2147483647)/2147483647
 // A single U-shaped tortilla wraps the belly, dipping where the two sides meet.
 const wrap=band(p,'Folded corn tortilla',shell,a=>{
 // Pinch each side to a low valley, then flare the rear wall back up.
 const h=fold(a),side=sin(a)**4
 const r=y=>max(radius(y)+.116,1.048)+.074*side
 return [[.001,.066],[.38,.078],[.69,.096],[.866,.135],[.989,.181],
 ...[.08,.33,.6,.82].map(t=>{const y=.176+(h-.176)*t;return [r(y)-.05*(1-t),y]}),
 [r(h),h-.029],[r(h)-.019,h],[r(h)-.061,h-.004],[r(h)-.083,h-.037],
 [r(h)*.891,.146+.51*(h-.146)],[.793,.242],[.53,.182],[.32,.131],[.001,.115]]
 },.47)
 // Broad crescent silhouette. The two vertical lips converge at the ends.
 const shellPos=wrap.geometry.attributes.position
 for(let i=0;i<shellPos.count;i++){
   const x=shellPos.getX(i),y=shellPos.getY(i),z=shellPos.getZ(i)
   const arc=Math.atan2(Math.abs(x),z)
   const shoulder=Math.exp(-(((arc-1.11)/.314)**4))*smooth((y-.32)/.249)
   const flare=1+.111*smooth((Math.abs(x)-.43)/.69)*smooth((.92-y)/.66)
   shellPos.setX(i,x*flare*(1-.155*shoulder))
   shellPos.setZ(i,z*(1-.134*shoulder))
 }
 wrap.geometry.computeVertexNormals()
 // Continue the filling underneath the open ends. Its inner lip stays
 // beneath the corn, its raised lip follows the surface of the bun.
 band(p,'Braised filling', '#883914',a=>{
   const t=sin(a)**10,h=.32+.457*t
   return [[.57,.151],[.73+.19*t,.212],[.776+.23*t,.285],
    [radius(h)+.089,h],[radius(h)-.024,h-.014],[.571,.233]]
 },.54)
 const grain=new T.SphereGeometry(1,10,7)
 for(let i=0;i<185;i++){
 const a=random()*tau,y=.229+(fold(a)-.273)*random()
 if((cos(a)>.66&&y>.345&&y<.56)||(y>.425&&cos(a)>0))continue
 const dir=new T.Vector3(...polar(a,1,0))
 const hit=new T.Raycaster(dir.clone().multiplyScalar(2).setY(y),dir.negate()).intersectObject(wrap)[0]
 if(!hit)continue
 const d=.007+.018*random(),pore=mesh(p,'Toasted corn fleck',i%3?'#ef9817':'#ffca49',grain,.66)
 pore.scale.set(d,.86*d,.004)
 pore.position.copy(hit.point)
 pore.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),hit.normal)
 }
 const onShell=(a,y)=>{
   const dir=new T.Vector3(...polar(a,1,0))
   const hit=new T.Raycaster(dir.clone().multiplyScalar(2).setY(y),dir.negate()).intersectObject(wrap)[0]
   return hit.point.addScaledVector(hit.normal,.003).toArray()
 }
 // Embroidery follows the flared panel in three dimensions.
 for(let s of [-1,1]){
   const pts=Array.from({length:5},(_,i)=>onShell(s*(.128+i*.158),i%2?.414:.321))
   const trace=[]
   for(let j=0;j<4;j++){
     for(let k=0;k<6;k++){
       const t=k/6
       trace.push(onShell(s*(.128+(j+t)*.158),pts[j][1]*(1-t)+pts[j+1][1]*t))
     }
   }
   trace.push(pts[4])
   pipe(p,'Chile embroidery',red,trace,.026)
   for(let pt of [pts[0],pts[4]])ball(p,'Stitch',red,...pt,.026,.026,.026)
   for(let a of [.286,.602])ball(p,'Cilantro','#668809',...onShell(s*a,.285),.034,.025,.027)
 }
 band(p,'Spiced filling','#792e10',a=>{
 const h=max(edge(a),.257)
 return [[radius(h)+.051,h+.025],[radius(h+(1.55-h)*.42)+.052,h+(1.55-h)*.42],[radius(h+(1.55-h)*.82)+.055,h+(1.55-h)*.82],[.89,1.633],[.735,1.83],[.48,1.983],[.29,2.036],[.001,2.097],[.001,1.966],[.51,1.787],[.803,1.55],[radius((h+1.55)*.5)-.04,(h+1.55)*.5],[radius(h)-.04,h]]
 })
 band(p,'Toasted tortilla rim',shell,a=>{
 let h=edge(a),r=radius(h)
 return [[r+.103,h-.021],[r+.15,h+.014],[r+.143,h+.065],[r+.086,h+.093],[r-.05,h+.065],[r-.036,h-.014],[r+.025,h-.037]]
 })
 // Knobbly mince clustered in the open wedge, clear of the orange face.
 const mince=new T.SphereGeometry(1,20,14)
 const v=mince.attributes.position
 for(let i=0;i<v.count;i++){
 const x=v.getX(i),y=v.getY(i),z=v.getZ(i),k=1+.061*sin(5*x+3*y)*cos(6*z-2*x)+.028*sin(8*y+z)
 v.setXYZ(i,x*k,y*k,z*k)
 }
 mince.computeVertexNormals()
 for(let row=0;row<13;row++){
 const n=39-Math.round(row*.48)
 for(let i=0;i<n;i++){
 let a=tau*(i+.5*(row%2)+.38*random())/n,y=.262+row*.112+.065*random()
 if(y<max(edge(a)+.091,fold(a)-.054))continue
 let cr=mesh(p,'Carnitas',['#9b4017','#a74919','#963816','#a34517'][i%4],mince,.365)
 cr.position.set(...polar(a,radius(y)+.059+.191*smooth((.965-y)/.56)+.025*random()+.138*smooth((y-1.44)/.22),y))
 const d=.083+.036*random()
 cr.scale.set(d*1.14,d*.94,d*.86)
 cr.rotation.set(i*.67,a,i*2.9)
 }
 }

 // Carry the mince down to the base of the open folds.
 for(const s of [-1,1]){
   for(const [a,r,y] of [[1.53,1.069,.381],[1.47,1.082,.513],[1.596,1.09,.467],[1.382,1.065,.594],[1.615,1.063,.607]]){
     const m=mesh(p,'Carnitas','#963816',mince,.366)
     m.position.set(...polar(s*a,r,y))
     m.rotation.set(y*27,s*a,r*11)
     m.scale.set(.104,.099,.11)
   }
 }
 // Bring the rippled edge into the key light. The base inside the hat stays dark.
 for(let i=0;i<2;i++){
 const lettuce=band(p,'Frilly lettuce',i?'#abcd28':'#91b51b',a=>{
 const w=.091*cos(9*a+.4+1.7*i)+.041*sin(14*a),r=1.0+.051*cos(11*a+i)-i*.107
 const y=1.81+.125*i+.038*sin(5*a)-(.244-.157*i)*sin(a)**4
 return [[.642,y-.199],[r-.04,y-.169+w],[r+.015,y-.042+w],[r+.032,y+.014+w],[r+.015,y+.046+w],[r-.074,y+.024+w],[.658,y+.012],[.58,y-.066]]
 },.34)
 const xyz=lettuce.geometry.attributes.position,tints=[]
 for(let j=0;j<xyz.count;j++){
 const edge=smooth((Math.hypot(xyz.getX(j),xyz.getZ(j))-.745)/.204)
 tints.push(.49+.76*edge,.64+.44*edge,.38+.50*edge)
 }
 lettuce.geometry.setAttribute('color',new T.Float32BufferAttribute(tints,3))
 lettuce.material=lettuce.material.clone()
 lettuce.material.vertexColors=true
 }
 // Larger tomato cubes nest into the lettuce with small seed pockets.
 const dice=new RoundedBoxGeometry(.243,.218,.237,4,.029)
 for(let i=0;i<11;i++){
   const a=tau*(i+.46+.098*sin(i))/11
   const salsa=group(p,'Salsa')
   salsa.position.set(...polar(a,.994+.028*cos(i),1.71+.058*sin(7*a)-.344*sin(a)**4))
   salsa.rotation.set(-.36,a,.595*sin(i*4+.35),'YXZ')
   const m=mesh(salsa,'Diced salsa',i%3?'#ff3b22':'#ee2613',dice,.37)
   salsa.scale.setScalar(.91+random()*.245)
   for(const t of [-1,1])ball(salsa,'Pip','#df2b10',.042*t,.016*t,.098,.015,.033,.004).rotation.z=.53*t
 }
 // Flat, bent ribbons of cheese with rounded edges, not tubes.
 for(let i=0;i<12;i++){
   const a=tau*i/12+.155,phase=i*.865
   if(i===11)continue
   const ribbon=new RoundedBoxGeometry(.492,.097,.135,6,.022)
   const attr=ribbon.attributes.position
   for(let j=0;j<attr.count;j++){
     const x=attr.getX(j),z=attr.getZ(j),ang=a+x
     const y=attr.getY(j)+1.645+.069*cos(10*x+phase)-.296*sin(ang)**4
     attr.setXYZ(j,...polar(ang,1.059+z+.052*cos(9*x+phase)-.044*sin(ang)**4-.83*x*x+.098*smooth((cos(ang)-.32)/.49),y))
   }
   ribbon.computeVertexNormals()
   mesh(p,'Cheddar curl','#ffbe09',ribbon,.34)
 }
 const dollop=group(p,'Sour cream')
 dollop.position.set(-.041,1.64,1.015)
 band(dollop,'Crema',cream,[[.001,-.068],[.207,-.054],[.3,-.028],[.322,.028],[.255,.119],[.121,.163],[.035,.214],[.001,.251]],.41).scale.z=.68
 for(let i=-1;i<=1;i++)ball(dollop,'Chive','#769710',.135*i,.1+.031*Math.abs(i),.193-.073*i*i,.067,.029,.027).rotation.z=-.59*i
 const hat=group(p,'Sombrero assembly')
 // Pitch the brim back from the face and expose the underside of the weave.
 hat.rotation.x=-.228
 hat.position.set(-.128,-.026,.496)
 // Lift both sides evenly. Keep the underside seated in the filling and
 // carry the same curve through the binding to avoid gaps while orbiting.
 const rise=a=>.026+.052*sin(a)**2
 const curved=profile=>a=>profile.map(([r,y])=>[r,y+rise(a)*smooth((r-.513)/.357)])
 band(hat,'Sombrero','#ffb33c',curved([[.001,2.082],[.31,2.016],[.535,1.941],[.666,1.941],[.806,1.968],[.905,2.012],[.939,2.115],[.911,2.157],[.854,2.146],[.755,2.087],[.65,2.057],[.49,2.068],[.42,2.127],[.001,2.139]]),.54)
 band(hat,'Scarlet braid','#df3419',curved([[.828,1.981],[.894,1.994],[.932,2.027],[.95,2.104],[.946,2.133],[.907,2.152],[.868,2.097]]),.41)
 pipe(hat,'Woven trim',cream,Array.from({length:32},(_,i)=>{
   const a=i*tau/32,peak=cos(i*PI)
   return polar(a,.944+.009*peak,2.077+.052*peak+rise(a))
 }),.017,.48,true)
 band(hat,'Hat edging',leaf,curved([[.882,2.131],[.944,2.129],[.946,2.154],[.913,2.169],[.866,2.15]]),.46)
 // Alternating over-and-under strands built into the crown and exported in glTF.
 const profile=new T.CatmullRomCurve3([[.47,2.093],[.448,2.227],[.378,2.416],[.263,2.516],[.122,2.56],[.001,2.566]].map(([r,y])=>new T.Vector3(r,y,0)))
 const crown=grid(144,65,(i,j)=>{
 const a=i*tau/144
 if(j===0)return [...polar(a,.001,2.092),new T.Color('#db8d23')]
 const u=(j-1)/63,point=profile.getPointAt(u),n=profile.getTangentAt(u)
 const warp=36*a,weft=u*28*PI,fade=smooth(point.x/.172)*smooth(u/.09)
 const crossed=cos(warp*.5)*cos(weft*.5)
 const weave=fade*((.52+.43*crossed)*cos(weft)+(.48-.43*crossed)*cos(warp))
 const offset=.00185*weave
 const tint=new T.Color('#ffc256').multiplyScalar(.91+.09*weave+.027*crossed*fade)
 return [...polar(a,point.x+offset*n.y,point.y-offset*n.x),tint]
 },true)
 mesh(hat,'Woven straw crown',new T.MeshStandardMaterial({vertexColors:true,roughness:.61}),crown)
 band(hat,'Hat ribbon',red,[[.436,2.095],[.475,2.101],[.48,2.127],[.466,2.194],[.454,2.207],[.413,2.196]],.39)
}
