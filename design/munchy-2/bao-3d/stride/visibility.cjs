// Compare exposed limbs under a fixed orthographic front projection.
// Each sample covers 1/200 of the width of the bare torso. This measures
// visible area on the image plane, not perceptual likeness or true area.
const fs=require('fs'),T=require('three'),{GLTFLoader}=require('three/examples/jsm/loaders/GLTFLoader.js')
const parts=['Arm_L','Arm_R','Foot_L','Foot_R']
async function measure(file,standing=false,checkBow=false,yaw=0,hide=false){
 const b=fs.readFileSync(file)
 const {scene,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')
 const mix=new T.AnimationMixer(scene),act=mix.clipAction(animations[0])
 act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play()
 mix.update(standing?0:1);scene.rotation.y=-yaw;scene.updateMatrixWorld(true)
 const size=360,depth=new Float64Array(size*size).fill(-Infinity),owner=new Int8Array(size*size).fill(-1)
 const wardrobe=new Set(), face=new Set()
 scene.getObjectByName('Wardrobe')?.traverse(m=>wardrobe.add(m))
 scene.getObjectByName('Smile').traverse(m=>face.add(m))
 let width=0
 scene.traverse(m=>{
   if(!m.isMesh || (hide && /^(Knot|Tie|Silk_tail)/.test(m.name)))return
   const g=m.geometry,n=g.attributes.position.count,id=standing&&!checkBow?(wardrobe.has(m)?4:face.has(m)||m.name==="Mandarin"?5:parts.indexOf(m.name)):parts.indexOf(m.name),v=new T.Vector3()
   const xyz=Array.from({length:n},(_,i)=>{
     m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld)
     if(standing && id===4 && !/tail|tie|knot|facing/i.test(m.name))width=Math.max(width,Math.abs(v.x)*200)
     return [v.x*100+size/2,v.y*100+5,v.z]
   })
   const point=i=>xyz[g.index?g.index.getX(i):i]
   for(let i=0;i<(g.index?.count??n);i+=3){
     const [a,b,c]=point(i),[d,e,f]=point(i+1),[g1,h,k]=point(i+2)
     const det=(d-a)*(h-b)-(g1-a)*(e-b)
     if(Math.abs(det)<1e-10)continue
     for(let y=Math.ceil(Math.min(b,e,h));y<=Math.max(b,e,h);y++){
       for(let x=Math.ceil(Math.min(a,d,g1));x<=Math.max(a,d,g1);x++){
         const u=((x-a)*(h-b)-(y-b)*(g1-a))/det,w=((d-a)*(y-b)-(e-b)*(x-a))/det
         if(u<0||w<0||u+w>1)continue
         const z=c+u*(f-c)+w*(k-c),j=y*size+x
         if(z>depth[j]){depth[j]=z;owner[j]=id}
       }
     }
   }
 })
 if(standing&&!checkBow){
   const column=Array.from({length:size},(_,i)=>owner[i*size+size/2])
   const lower=column.indexOf(5),upper=column.lastIndexOf(5)
   const pct=n=>Math.round(1000*n/width)/10
   if(lower<0||column.indexOf(4)<0||!width)throw Error('No centre panel '+file)
   return {foodWidth:Math.round(width),visibleFace:pct(upper-lower+1),frontDepth:pct(lower-column.indexOf(4))}
 }
 return Object.fromEntries(parts.map((part,i)=>[part,owner.filter(v=>v===i).length]))
}
;(async()=>{
 const data={}
 for(let slug of ['classic','burger','sushi','dumpling','taco']){
   const old=await measure(require('./inputs.cjs').previous+slug+'.glb'),current=await measure(slug+'.glb')
   const standing=slug==='classic'?null:{
     old:await measure(require('./inputs.cjs').previous+slug+'.glb',true),
     current:await measure(slug+'.glb',true)}
   const row=data[slug]={old,current,standing}
   if(slug==='sushi'){
     row.occlusion=[]
     for(const pose of [true,false])for(const yaw of [0,-.339]){
       const entry={standing:pose,yaw}
       for(const [key,prefix] of [['old',require('./inputs.cjs').previous],['current','']]){
         const visible=await measure(prefix+'sushi.glb',pose,true,yaw)
         const bare=await measure(prefix+'sushi.glb',pose,true,yaw,true)
         entry[key]=bare.Arm_L-visible.Arm_L
         if(!bare.Arm_L || !visible.Arm_L)throw Error('missing projected arm')
       }
       row.occlusion.push(entry)
     }
   }
   if(slug==='classic'){
     row.toeReveal=[]
     for(const prefix of [require('./inputs.cjs').previous,'']){
       const b=fs.readFileSync(prefix+'classic.glb')
       const {scene}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')
       scene.updateMatrixWorld(true)
       const box=new T.Box3().setFromObject(scene.getObjectByName('Mandarin'),true)
       row.toeReveal.push(Math.round(1000*box.min.y/(box.max.x-box.min.x))/10)
     }
   }
   console.log(slug,JSON.stringify(row))
 }
 fs.writeFileSync('visibility.json',JSON.stringify(data,null,2))
})().catch(e=>{console.error(e);process.exitCode=1})
