import {fit} from './tailor.js'
import {rig} from './anatomy.js'
import * as T from 'three'
import {group,mesh,grid,polar,radius,ball,mat} from './shape.js'
const {sqrt,sin,cos,exp,PI}=Math
const front=(x,y)=>sqrt(Math.max(.0001,radius(y)**2-x*x))
export function make(dress){
 const scene=new T.Scene(),body=group(scene,'Bao'),face=group(body,'Smile'),wardrobe=group(body,'Wardrobe')
 let dough=grid(180,112,(i,j)=>{
 let a=i*PI/90,y=.1+1.97*(.5-.5*cos(PI*j/111)),[x,,z]=polar(a,radius(y,a),y)
 let c=new T.Color('#ee690e').lerp(new T.Color('#ffa52c'),Math.min(1,Math.max(0,y-.185)*1.14))
 c.lerp(new T.Color('#ffcf75'),Math.max(0,y-1.12)*.79)
 if(z>0)c.lerp(new T.Color('#ff572a'),.86*exp(-1*(((Math.abs(x)-.507)/.142)**2+((y- .935)/.121)**2)**2.1))
 const ao=1
 return [x,y,z,c.multiplyScalar(ao*(1-.68*exp(-(((y-1.836)/.231)**2))*((1-cos(9*a+3.3*(y-1.9)))/2)**4))]
 })
 mesh(body,'Mandarin',new T.MeshStandardMaterial({vertexColors:true,roughness:.59}),dough)
 for(let s of [-1,1]){
 const ey=1.13
 let eye=ball(face,'Cocoa','#3c1002',s*.312,ey,front(.312,ey)-.007,.094,.146,.029,.42)
 eye.geometry=new T.SphereGeometry(1,40,28);eye.rotation.set(-.096,s*.357,0,'YXZ')
 ball(face,'Catchlight',new T.MeshBasicMaterial({color:'#fff8ea'}),s*.312-.021,ey+.063,front(s*.312-.021,ey+.063)+.027,.034,.035,.014)
 }
 // Curved lip contour and tongue conform to the same muzzle.
 const top=x=>.968+.017*(x/.164)**2-.027*(x/.164)**14
 const bottom=x=>.728+.23*(1-sqrt(Math.max(0,1-(x/.164)**2)))
 function patch(name,c,w,upper,offset){
 const g=grid(80,14,(i,j)=>{
 let a=2*PI*i/80,k=1-j/13,u=w*cos(a),x=u*k
 let y=-.068+.783+(sin(a)>0?upper(u)-.783:bottom(u)-.783)*k

 y=.907+.91*(y-.787);x*=.91
 const shade=name==='Tongue'?1-.28*k*k:.52+.43*(1-k)
 return [x,y,front(x,y)+offset+.008*(1-k*k),new T.Color(c).multiplyScalar(shade)]
 })
 let m=mesh(face,name,new T.MeshStandardMaterial({vertexColors:true,roughness:.61}),g);m.material.side=T.DoubleSide
 }
 patch('Open smile','#680e04',.164,top,.006)
 patch('Tongue','#ff6861',.126,x=>.881-.044*(x/.126)**2,.012)
 const clips=rig(body)
 if(dress){dress(wardrobe);fit(body,wardrobe,clips[0])}
 return [scene,clips]
}
