// Run node rigid.cjs beside the exported GLBs. Measure the actual Three.js
// skinning result, including interpolation between the authored keys.
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const T = require('three')
const {GLTFLoader} = require('three/examples/jsm/loaders/GLTFLoader.js')

const tolerance = 1e-5, floorTolerance = .002
const keys = Float32Array.from({length:25}, (_,i) => i/24)
const samples = [0]
for (let i=1;i<keys.length;i++)
  for (let j=1;j<=4;j++) samples.push(T.MathUtils.lerp(keys[i-1],keys[i],j/4))

function sharedNodes(scene) {
  const nodes = []
  function visit(node) {
    if (node.name === 'Wardrobe') return
    nodes.push(node)
    node.children.forEach(visit)
  }
  visit(scene.getObjectByName('Bao'))
  return nodes
}

function leg(scene, side, slug) {
  const hip = scene.getObjectByName('Hip_'+side)
  const ankle = scene.getObjectByName('Ankle_'+side)
  const foot = scene.getObjectByName('Foot_'+side)
  const name = slug+' '+side
  assert(hip?.isBone && ankle?.parent===hip && foot?.isSkinnedMesh, name+' missing leg rig')
  const count = foot.geometry.attributes.position.count
  assert(count>0, name+' empty foot')
  const rest = new Float64Array(count*3)
  const offsets = [hip,ankle].map(joint=>[joint,joint.position.clone()])
  const lengths = [], soles = []
  let maxDrift = 0
  const p = new T.Vector3(), origin = new T.Vector3(), inverse = new T.Matrix4()

  function measure(time) {
    const label = name+' t='+time
    for (const [joint,offset] of offsets) {
      assert(joint.position.distanceTo(offset)<tolerance,label+' translated '+joint.name)
      const scale = joint.getWorldScale(p)
      assert(Math.max(Math.abs(scale.x-1),Math.abs(scale.y-1),Math.abs(scale.z-1))<tolerance,
        label+' scaled '+joint.name)
    }
    const length = hip.getWorldPosition(origin).distanceTo(ankle.getWorldPosition(p))
    lengths.push(length)
    assert(length>0 && Math.abs(length-lengths[0])<tolerance, label+' changed leg length '+length)
    inverse.copy(ankle.matrixWorld).invert()
    let floor = Infinity
    for (let i=0;i<count;i++) {
      foot.getVertexPosition(i,p).applyMatrix4(foot.matrixWorld)
      floor = Math.min(floor,p.y)
      p.applyMatrix4(inverse)
      if (time==='default') p.toArray(rest,i*3)
      else maxDrift = Math.max(maxDrift,p.distanceTo(origin.fromArray(rest,i*3)))
    }
    assert(maxDrift<tolerance, label+' ankle-local vertex drift '+maxDrift)
    assert(floor>=-floorTolerance,label+' penetrated floor '+floor)
    if (side==='L' || time==='default' || time===0)
      assert(Math.abs(floor)<=floorTolerance,label+' floating support '+floor)
    if (side==='R' && time===1) assert(floor>floorTolerance,label+' missing step')
    soles.push(floor)
  }
  const range = values => [Math.min(...values),Math.max(...values)].map(x=>x.toFixed(8)).join('..')
  return {measure,rest,report() {
    console.log(name,'hip–ankle',range(lengths),'sole Y',range(soles),'max vertex drift',maxDrift.toExponential(2))
  }}
}

async function check(slug,reference) {
  const b = readFileSync(join(__dirname,slug+'.glb'))
  const {scene,animations} = await new GLTFLoader().parseAsync(
    b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
  assert.deepEqual(animations.map(c=>c.name),['Step'],slug+' expected one shared Step')
  const clip = animations[0]
  assert(clip.validate() && clip.duration===1,slug+' invalid Step')
  const tracks = clip.tracks.map(track=>{
    assert.deepEqual(track.times,keys,slug+' key times '+track.name)
    return [track.name,track.getInterpolation(),track.values]
  })
  scene.updateMatrixWorld(true)
  const nodes = sharedNodes(scene)
  const pose = nodes.map(n=>[n.name,n.matrixWorld.toArray()])
  const legs = ['L','R'].map(side=>leg(scene,side,slug))
  for (const l of legs) l.measure('default')
  const result = {tracks,pose,feet:legs.map(l=>l.rest)}
  if (reference) assert.deepEqual(result,reference,slug+' differs from Classic')

  const mixer = new T.AnimationMixer(scene), action = mixer.clipAction(clip)
  action.setLoop(T.LoopOnce,1)
  action.clampWhenFinished = true
  action.play()
  for (const t of samples) {
    mixer.setTime(t)
    scene.updateMatrixWorld(true)
    if (t===0) nodes.forEach((n,i)=>{
      assert(n.matrixWorld.elements.every((v,j)=>Math.abs(v-pose[i][1][j])<tolerance),
        slug+' first key jumps from default '+n.name)
    })
    for (const l of legs) l.measure(t)
  }
  // Sample the same 90 timestamps as the movie. The viewer adds a parent
  // transform after mixing Step, so a clip-only test would miss global scaling.
  const {createPerformance} = await import('data:text/javascript;base64,'+
    readFileSync(join(__dirname,'motion.js')).toString('base64'))
  const perf = createPerformance(scene,action,mixer)
  for (let i=0;i<90;i++) {
    if(i<30) perf.idle(i/30,true)
    else perf.react(i/30-1,true)
    scene.updateMatrixWorld(true)
    for (const l of legs) l.measure('movie frame '+i)
  }
  for (const l of legs) l.report()
  return result
}

;(async()=>{
  const classic = await check('classic')
  for (const slug of ['burger','sushi','dumpling','taco']) await check(slug,classic)
  console.log('PASS · 5 matching defaults and Step clips · 25 keys + 72 interpolated poses per model · 450 movie frame samples')
})().catch(error=>{console.error(error.message);process.exitCode=1})
