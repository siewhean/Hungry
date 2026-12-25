import {ball,band,group,radius,polar,grid,pipe,mesh} from './shape.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {SphereGeometry} from 'three'
const {cos,sin,PI,exp}=Math
const rice='#fff4e8',tau=2*PI
const cut=(a,y)=>.062*exp(-(((y-.85)/.36)**2))*sin(a)**6
const rim=a=>.452+1.31*(1-exp(-((1-cos(a))**2)*2.74))
const rise=y=>Math.max(0,(y-1.16)/.56)**2*.14
const hood=a=>1.513-.79*(1-cos(a))**2/(.52+(1-cos(a))**2)
const belt=a=>.311+.008*(1-cos(a))+.005*cos(a*2)
function tie(p){
 const c='#ff750b'
 band(p,'Ribbon',c,a=>{
   const y=belt(a),r=1.006-.008*cos(a)
   return [[r-.055,y-.042],[r+.012,y-.037],[r+.026,y-.026],[r+.038,y+.026],[r+.032,y+.039],[r-.042,y+.042]]
 },.34)
 // Set the knot forward of the forearm and direct both silk tails down.
 const a=-.925,knot=group(p,'Bow')
 knot.position.set(...polar(a,1.045,belt(a)))
 knot.rotation.y=a
 for(let j=0;j<2;j++){
   const tail=mesh(knot,'Silk tail',c,grid(32,32,(i,k)=>{
     const phi=tau*i/32,t=k/31,w=.0003+sin(PI*t)**.864
     return [-(j?.33:.533)*t-.047*sin(PI*t),
       (j?-.19:-.063)*t+w*(.085*cos(phi)-.008),
       .019+.125*t+w*(.059*sin(phi)+.013*cos(2*phi))]
   }),.34)
   tail.material.side=2
 }
 ball(knot,'Knot',c,-.033,-.01,.064,.11,.078,.088,.34).rotation.z=.17
 ball(knot,'Tie','#ff850c',.043,-.007,.068,.077,.078,.093,.33).rotation.z=.16
}
export function costume(p){
 band(p,'Roasted nori','#313722',a=>{
   const y=rim(a),r=radius(y)+.126+rise(y)-cut(a,y)
   const side=k=>{
     const h=.4+(y-.419)*k
     return [radius(h)+.104+rise(h)+.105*exp(-(((h-.38)/.166)**2))-cut(a,h),h]
   }
   return [[.001,.066],[.25,.066],[.609,.09],[.828,.151],[.955,.235],[1.002,.325],side(0),side(.22),side(.45),side(.69),side(.87),side(1),[r,y],[r-.033,y+.018],[r-.074,y-.004],[r-.09,y-.042],[.73,.34],[.53,.15],[.22,.112],[.001,.11]]
 },.414)
 band(p,'Rice hood',rice,a=>{
   const y=hood(a),r=radius(y)
   const inset=.083*Math.min(1,Math.max(0,(Math.abs(Math.atan2(sin(a),cos(a)))-.94)*3))
   return [[r+.018-inset,y-.018],[r+.054-inset,y],[radius((1.6+y)/2)+.064-inset,(1.6+y)/2],[.852,1.6],[.728,1.788],[.546,1.927],[.284,2.027],[.001,2.113],[.001,2.055],[.518,1.762],[r-.029,y+.038],[r-.028,y]]
 })
 const grains=group(p,'Pearl rice'),pearl=new SphereGeometry(1,21,15)
 let grainId=0
 function grain(a,r,y,roll,length=.141,height=.086){
   const i=grainId++
   const g=mesh(grains,'Koshihikari',i%3===0?'#fffaf3':rice,pearl,.29)
   g.position.set(...polar(a,r,y))
   g.scale.set(length+.01*sin(6.7*i),height+.008*sin(2.8*i),.093)
   g.rotation.set(.18*cos(i*13),a,roll+.21*sin(i*17),'YXZ')
 }
 pipe(grains,'Rice lining',rice,Array.from({length:96},(_,i)=>{
   const a=i*PI/48,y=rim(a)+.041
   return polar(a,radius(y)+.012+rise(rim(a))*.67-cut(a,y),y)
 }),.053,.38,true)
 // Each kernel follows the slope of the nori lip.
 for(let i=0;i<40;i++){
   const a=i*tau/40,y=rim(a)+.062
   grain(a,radius(y)+.015+rise(rim(a))*.71-cut(a,y),y,Math.atan((rim(a+.01)-rim(a-.01))/.02),.148,.083)
 }
 for(let i=-5;i<=5;i++){
   const a=i*.205,y=hood(a)
   grain(a,radius(y)+.053,y+.033,-.58*a,.132,.094)
 }
 for(const [count,r,y] of [[31,.863,1.645],[27,.79,1.758],[23,.697,1.861],[18,.566,1.959],[13,.43,2.02],[8,.265,2.06]]){
   for(let i=0;i<count;i++){
     const a=tau*(i+.33*sin(count))/count
     if(y<1.78&&rim(a)>1.53 || cos(a)>.4 && Math.abs(sin(a))<.785)continue
     grain(a,r+.008*cos(13*i),y+.013*sin(i*21),.61*sin(i*4+count))
   }
 }
 tie(p)
 // A bent, blunt-ended salmon loin with fat seams inset into the surface.
 const fish=group(p,'Sashimi')
 fish.position.set(-.46,1.917,.366)
 fish.rotation.set(.085,-.29,.685,'YXZ')
 function loin(t,a,d){
   const x=.504*sin(t),k=Math.max(.0003,cos(t))**.66
   return [x,.301*k*cos(a)*d-.104*(x/.504)**2,.37*k*sin(a)*d]
 }
 const salmon=mesh(fish,'Salmon','#ff670f',grid(64,50,(i,j)=>loin(PI*(j/49-.5),tau*i/64,1)),.31)
 salmon.material.side=2
 for(const t of [-.636,-.104,.419]){
   const stripe=mesh(fish,'Marbling','#ffb977',grid(64,8,(i,j)=>loin(t+.059*(j/3.5-1)+.055*cos(i*PI/16),tau*i/64,1.006)),.31)
   stripe.material.side=2
 }
 function dice(name,color,x,y,z,w,h,d,tilt,bevel){
   const m=mesh(p,name,color,new RoundedBoxGeometry(w,h,d,5,bevel),.34)
   m.position.set(x,y,z);m.rotation.set(.34,tilt,-x*.63,'YXZ')
   return m
 }
 const egg=dice('Tamago','#ffce27',.105,1.82,.639,.472,.385,.472,.072,.069)
 ball(egg,'Fold','#ffb923',-.039,.198,.038,.091,.009,.048,.38)
 ball(egg,'Fold','#ffd94a',.086,.197,-.073,.061,.01,.028,.38)
 dice('Tuna','#e83e32',-.297,1.725,.731,.502,.352,.39,-.276,.158)
 const pear=group(p,'Avocado wedge')
 pear.position.set(.47,1.877,.42)
 pear.rotation.set(.301,-.229,-.685,'YXZ')
 ball(pear,'Avocado skin','#558121',0,0,0,.395,.254,.271,.38)
 ball(pear,'Avocado','#b9cd37',-.011,-.029,.051,.365,.236,.258,.37)
 ball(pear,'Avocado flesh','#d6db51',-.036,-.067,.095,.325,.203,.221,.38)
 for(const [x,y,z] of [[-.016,2.112,.563],[.197,2.117,.517],[.093,2.221,.428]]){
   ball(p,'Ikura','#ff6b03',x,y,z,.122,.122,.122,.17)
 }
}
