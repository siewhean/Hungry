import * as T from 'three'
const {sin,cos,PI,exp}=Math, tau=2*PI
const materials=new Map(), sphere=new T.SphereGeometry(1,28,20)
export function mat(color,rough=.44){
 if(color?.isMaterial)return color
 const key=color+'-'+rough
 if(!materials.has(key))materials.set(key,new T.MeshStandardMaterial({color,roughness:rough}))
 return materials.get(key)
}
export function group(p,name){let m=new T.Group();m.name=name;p.add(m);return m}
export function mesh(p,name,color,g,rough){let m=new T.Mesh(g,mat(color,rough));m.name=name;p.add(m);return m}
export function ball(p,name,c,x,y,z,rx,ry,rz,rough){let m=mesh(p,name,c,sphere,rough);m.position.set(x,y,z);m.scale.set(rx,ry,rz);return m}
export function polar(a,r,y){return [sin(a)*r,y,cos(a)*r]}
export function pipe(p,name,c,points,r,rough,closed=false){
 let path=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)),closed)
 return mesh(p,name,c,new T.TubeGeometry(path,Math.max(16,points.length*4),r,10,closed),rough)
}
import profile from './profile.json'
export function radius(y,a=0){
 if(y<=.1||y>=2.07)return 0
 let i=profile.findIndex(q=>q[0]>y),[x0,r0]=profile[i-1],[x1,r1]=profile[i],d=x1-x0,t=(y-x0)/d
 let slope=k=>{let [x,r]=profile[Math.max(k-1,0)],[u,v]=profile[Math.min(k+1,profile.length-1)];return (v-r)/(u-x)}
 let r=r0+(r1-r0)*t*t*(3-2*t)+d*t*(1-t)*((1-t)*slope(i-1)-t*slope(i))
 return r*(1-.248*exp(-(((y-1.843)/.211)**2))*((1-cos(9*a+3.3*(y-1.9)))/2)**4)
}
export function grid(n,h,fn,loop=false){
 const pos=[],idx=[],colors=[]
 for(let i=0;i<n;i++)for(let j=0;j<h;j++){
 let [x,y,z,c]=fn(i,j);pos.push(x,y,z);if(c)colors.push(c.r,c.g,c.b)
 if(loop||j<h-1){let a=i*h+j,b=((i+1)%n)*h+j,d=i*h+(j+1)%h,e=((i+1)%n)*h+(j+1)%h;idx.push(a,b,d,b,e,d)}
 }
 let g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals()
 if(colors.length)g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 return g
}
export function band(p,name,c,profile,rough){
 const n=['Tomato','Cheddar','Grilled patty'].includes(name)?240:96
 let curves=Array.from({length:n},(_,i)=>new T.CatmullRomCurve3((typeof profile==='function'?profile(i*tau/n):profile).map(([r,y])=>new T.Vector3(r,y,0)),true))
 let h=curves[0].points.length*3
 return mesh(p,name,c,grid(n,h,(i,j)=>{let q=curves[i].getPoint(j/h);return polar(i*tau/n,q.x,q.y)},true),rough)
}
export function sash(p,r,y,c){
 band(p,'Ribbon',c,[[r+.02,y-.056],[r+.034,y-.044],[r+.034,y+.044],[r+.02,y+.056],[r-.06,y+.04],[r-.06,y-.04]])
 let knot=group(p,'Bow');knot.position.set(...polar(-.985,r+.021,y));knot.rotation.y=-.985
 // Two tapered, folded fabric tails with their roots tucked behind the knot.
 for(const [t,angle] of [[0,-.16],[1,.666]]){
   const tab=mesh(knot,'Silk tail',c,grid(24,24,(i,j)=>{
     const a=-tau*i/24,k=j/23,w=.0001+Math.sin(Math.PI*k)**.81
     return [-.014-(y>.34?.398:.316)*k,.12*cos(a)*w-.035*sin(k*4),.065+.056*sin(a)*w+.159*k+.024*w*cos(2*a)]
   }),.38)
   tab.rotation.z=angle
   tab.material.side=T.DoubleSide
 }
 ball(knot,'Knot',c,-.019,0,.099,.101,.117,.087,.37).rotation.z=.34
 ball(knot,'Tie',c,.044,.003,.102,.087,.106,.091,.39).rotation.z=.28
}
