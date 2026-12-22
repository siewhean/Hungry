const fs=require('fs'),T=require('three'),assert=require('node:assert/strict')
const {GLTFLoader}=require('three/examples/jsm/loaders/GLTFLoader.js')
const {MeshBVH}=require('three-mesh-bvh')
;(async()=>{
 const data=fs.readFileSync('sushi.glb')
 const {scene,animations}=await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.length),'')
 const mix=new T.AnimationMixer(scene),act=mix.clipAction(animations[0])
 act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play()
 const layers=['Ribbon','Knot','Tie','Silk_tail','Silk_tail_1'].map(name=>{
   const part=scene.getObjectByName(name)
   return {part,tree:new MeshBVH(part.geometry)}
 })
 const cuts=[]
 for(let i=0;i<=24;i++){
   mix.setTime(i/24);scene.updateMatrixWorld(true)
   for(const n of ['Arm_L','Arm_R']){
     const arm=scene.getObjectByName(n),g=arm.geometry.clone(),p=g.attributes.position,v=new T.Vector3()
     for(let j=0;j<p.count;j++)p.setXYZ(j,...arm.getVertexPosition(j,v).toArray())
     g.computeBoundingBox()
     g.boundsTree=new MeshBVH(g)
     for(const {part,tree} of layers)if(tree.intersectsGeometry(g,part.matrixWorld.clone().invert().multiply(arm.matrixWorld)))cuts.push([i,n,part.name])
   }
 }
 assert.deepEqual(cuts,[])
 console.log('PASS · Sushi knot, ribbon, and tail clearance at 25 keyframes')
})().catch(e=>{console.error(e);process.exitCode=1})
