// Probe in Bao's local axes so the step does not move the test through a seam.
const fs=require('fs'),assert=require('node:assert/strict'),T=require('three')
const {GLTFLoader}=require('three/examples/jsm/loaders/GLTFLoader.js')
const {MeshBVH,acceleratedRaycast}=require('three-mesh-bvh')
async function inspect(slug){
 const b=fs.readFileSync(slug+'.glb')
 const {scene,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')
 const bao=scene.getObjectByName('Bao'),skin=bao.getObjectByName('Mandarin'),cloth=bao.getObjectByName('Wardrobe')
 const openings=new Set(),arms=['Arm_L','Arm_R'].map(name=>({obj:bao.getObjectByName(name),box:new T.Box3()}))
 let triangles=0
 scene.traverse(m=>{
   if(!m.isMesh)return
   const g=m.geometry
   triangles+=(g.index?.count??g.attributes.position.count)/3
   for(const name of m.userData.openings||[])openings.add(name)
   if(!m.isSkinnedMesh){
     g.boundsTree??=new MeshBVH(g)
     m.raycast=acceleratedRaycast
   }
 })
 if(slug==='classic')return {triangles}
 assert.deepEqual([...openings].sort(),['Arm_L','Arm_R','Foot_L','Foot_R'])
 const mix=new T.AnimationMixer(scene),act=mix.clipAction(animations[0])
 act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play()
 function pose(i){
   mix.setTime(i/12);scene.updateMatrixWorld(true)
   scene.traverse(m=>{if(m.isSkinnedMesh)m.computeBoundingSphere()})
 }
 const v=new T.Vector3()
 for(let i=0;i<=12;i++){
   pose(i)
   for(const {obj,box} of arms){
     for(let j=0;j<obj.geometry.attributes.position.count;j++)box.expandByPoint(obj.getVertexPosition(j,v))
   }
 }
 act.reset().play()
 const result={triangles,poses:13,panels:0,arm:0,shoulderMargin:0,neckline:0,underside:0,sole:0,unexplained:[]}
 const ray=new T.Raycaster()
 ray.firstHitOnly=true
 const local=new T.Ray()
 function probe(origin,direction){
   local.set(origin,direction)
   ray.ray.copy(local).applyMatrix4(bao.matrixWorld)
   const hit=ray.intersectObject(cloth,true)[0],body=ray.intersectObject(skin)[0]
   return {covered:!!hit&&(!body||hit.distance<body.distance),body}
 }
 for(let i=0;i<=12;i++){
   pose(i)
   for(let k=0;k<72;k++){
     const a=k*Math.PI/36,d=new T.Vector3(Math.sin(a),0,Math.cos(a))
     let bib=false
     for(const y of [.24,.32,.4,.48,.56,1.55,1.67,1.8]){
       const {covered,body}=probe(d.clone().multiplyScalar(3).setY(y),d.clone().negate())
       if(y===.4)bib=covered
       assert(body)
       if(covered){result.panels++;continue}
       if(y===.56&&Math.cos(a)>Math.cos(.32)&&bib){result.neckline++;continue}
       const side=arms[Number(d.x>0)]
       if(side.obj.raycast && ray.intersectObject(side.obj)[0]?.distance<body.distance)result.arm++
       else if(y>=.48&&y<=.56&&openings.has(side.obj.name)&&local.intersectBox(side.box,v)&&v.distanceTo(local.origin)<body.distance)result.shoulderMargin++
       else result.unexplained.push({i,k,y})
     }
     const {covered,body}=probe(d.clone().multiplyScalar(.4).setY(-1),new T.Vector3(0,1,0))
     const foot=bao.getObjectByName(d.x>0?'Foot_R':'Foot_L')
     if(ray.intersectObject(foot)[0]?.distance<body.distance)result.sole++
     else if(covered)result.underside++
     else result.unexplained.push({i,k,y:'underside'})
   }
 }
 return result
}
;(async()=>{
 const rows={}
 for(const slug of ['classic','burger','sushi','dumpling','taco']){
   const r=rows[slug]=await inspect(slug)
   console.log(slug,JSON.stringify(r).slice(0,410))
 }
 fs.writeFileSync('fit.json',JSON.stringify(rows,null,2))
 for(const [slug,r] of Object.entries(rows))if(slug!=='classic'){
   assert.equal(r.unexplained.length,0,slug+' radial coverage')
   assert.equal(r.underside+r.sole,72*r.poses,slug+' underside')
 }
})().catch(e=>{console.error(e);process.exitCode=1})
