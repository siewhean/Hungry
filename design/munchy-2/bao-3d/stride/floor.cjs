const fs=require('fs'),T=require('three'),{GLTFLoader}=require('three/examples/jsm/loaders/GLTFLoader.js')
;(async()=>{
for(const slug of ['classic','burger','sushi','dumpling','taco']){
const b=fs.readFileSync(slug+'.glb')
const {scene,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')
const mixer=new T.AnimationMixer(scene),act=mixer.clipAction(animations[0]);act.setLoop(T.LoopOnce,1);act.clampWhenFinished=true;act.play()
for(let t of [0,1]){
mixer.setTime(t);scene.updateMatrixWorld(true)
let low=[],bad=[]
scene.traverse(m=>{if(m.isMesh){
const y=new T.Box3().setFromObject(m,true).min.y
if(y<.1)low.push([m.name,y.toFixed(3)])
if(y<-.001)bad.push(m.name)}})
console.log(slug,t,JSON.stringify(low))
if(bad.length)process.exitCode=1
}
}
})()
