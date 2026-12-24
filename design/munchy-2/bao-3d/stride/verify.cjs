// Run with node verify.cjs next to the five GLBs. No generator imports.
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const {createHash} = require('node:crypto')
const T = require('three')
const {GLTFLoader} = require('three/examples/jsm/loaders/GLTFLoader.js')

const limbs = ['Arm_L', 'Arm_R', 'Foot_L', 'Foot_R']
const epsilon = .002
const bytes = a => createHash('sha256')
  .update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex')

function attribute(a, label) {
  assert(a.count > 0 && a.array.every(Number.isFinite), label + ' empty or nonfinite')
  assert(!a.isInterleavedBufferAttribute, label + ' unexpected interleaved buffer')
  return [a.array.constructor.name, a.itemSize, a.count, a.normalized, bytes(a.array)]
}

function describeMesh(m, label, nodes) {
  const g = m.geometry, attrs = {}, n = g.attributes.position.count
  for (const [key,a] of Object.entries(g.attributes)) {
    assert.equal(a.count, n, label + ' ' + key)
    attrs[key] = attribute(a, label + ' ' + key)
  }
  if (g.index) {
    assert(g.index.array.every(i => i < n), label + ' invalid topology')
    attrs.index = attribute(g.index, label + ' index')
  }
  assert.equal((g.index?.count ?? n) % 3, 0, label + ' incomplete triangle')
  for (const [key,targets] of Object.entries(g.morphAttributes))
    attrs['morph_'+key] = targets.map(a => attribute(a,label+' '+key))
  const materials = [m.material].flat().map(material => {
    const {uuid,metadata,...settings} = material.toJSON()
    return settings
  })
  let rig
  if (m.isSkinnedMesh) {
    const {bones, boneInverses} = m.skeleton
    assert(bones.length && bones.length === boneInverses.length, label + ' bind matrices')
    const joints = bones.map(b => {
      assert(b.isBone && nodes.includes(b), label + ' detached bone ' + b.name)
      return nodes.indexOf(b)
    })
    const {skinIndex:ids, skinWeight:w} = g.attributes
    assert(ids.itemSize === 4 && w.itemSize === 4, label + ' skin attributes')
    assert(ids.array.every(i => Number.isInteger(i) && i>=0 && i<bones.length), label + ' joint index')
    assert(w.array.every(v => v>=0), label + ' negative weight')
    for (let i=0;i<n;i++)
      assert(Math.abs(w.getX(i)+w.getY(i)+w.getZ(i)+w.getW(i)-1)<1e-5, label+' weight sum '+i)
    const bind = [m.bindMatrix,...boneInverses].map(matrix => {
      assert(matrix.elements.every(Number.isFinite) && matrix.determinant() !== 0, label+' invalid bind')
      return matrix.toArray()
    })
    rig = {joints,bind,mode:m.bindMode}
  }
  return {attrs,materials,groups:g.groups,rig}
}

async function inspect(slug,reference) {
  const b=readFileSync(join(__dirname,slug+'.glb'))
  const {scene,animations}=await new GLTFLoader().parseAsync(
    b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
  const bao=scene.getObjectByName('Bao')
  assert(bao && scene.children.length===1 && bao.parent===scene, slug+' expected one Bao root')
  const outfit=new Set(), nodes=[], meshes=[]
  const wardrobe=bao.getObjectByName('Wardrobe')
  if (wardrobe) wardrobe.traverse(m=>outfit.add(m))
  assert.equal([...outfit].some(m=>m.isMesh),slug!=='classic', slug+' unexpected wardrobe')
  bao.traverse(m=>{
    if (!outfit.has(m)) nodes.push(m)
    if (m.isMesh) meshes.push(m)
  })
  for (const name of ['Mandarin','Smile',...limbs]) {
    const found=nodes.filter(m=>m.name===name)
    assert.equal(found.length,1,slug+' missing or duplicate '+name)
    if (limbs.includes(name)) assert(found[0].isSkinnedMesh,slug+' no skin on '+name)
  }
  assert(nodes.find(m=>m.name==='Smile').getObjectByProperty('isMesh',true), slug+' missing face')
  for (const m of meshes) if(outfit.has(m)) describeMesh(m,slug+' '+m.name,nodes)
  // Check the sole shared clip in every export, including its default stance.
  scene.updateMatrixWorld(true)
  assert.equal(animations.length,1)
  {
    const compact=animations[0]
    assert.equal(compact.name,'Step')
    assert(compact.validate() && compact.duration===1)
    const skinMin=new T.Box3().setFromObject(bao.getObjectByName('Mandarin'),true).min.y
    assert(Math.abs(skinMin-.14267)<.001, slug+' toe reveal '+skinMin)
    const test=new T.AnimationMixer(scene),action=test.clipAction(compact)
    action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play()
    for(let k=0;k<=24;k++){
      test.setTime(k/24);scene.updateMatrixWorld(true)
      for(const n of ['Foot_L','Foot_R']){
        const y=new T.Box3().setFromObject(bao.getObjectByName(n),true).min.y
        assert(y>=-epsilon && (k && n==='Foot_R' || Math.abs(y)<epsilon),n+' compact contact '+k+' '+y)
      }
    }
    test.stopAllAction()
    console.log('PASS '+slug+' compact stance and contact at 25 keys. Toe reveal',skinMin)
  }
  const atRest=new T.AnimationMixer(scene)
  atRest.clipAction(T.AnimationClip.findByName(animations,'Step')).play()
  atRest.update(0);scene.updateMatrixWorld(true)
  for (const m of outfit) assert(!/^(Monogram|Terminal|Crossbar|Emblem|H)(_|$)/i.test(m.name),slug+' has lettering '+m.name)
  const model=nodes.map(m=>({
    name:m.name,type:m.type,parent:nodes.indexOf(m.parent),local:m.matrix.toArray(),
    geometry:m.isMesh?describeMesh(m,slug+' '+m.name,nodes):null
  }))
  if(reference) assert.deepEqual(model,reference.model,slug+' character data changed')
  const clip=T.AnimationClip.findByName(animations,'Step')
  assert(clip && clip.duration===1 && clip.validate(),slug+' invalid Step clip')
  const motion=clip.tracks.map(t=>[t.name,t.getInterpolation(),bytes(t.times),bytes(t.values)])
  if(reference) assert.deepEqual(motion,reference.motion,slug+' motion tracks changed')
  const mixer=new T.AnimationMixer(scene),action=mixer.clipAction(clip)
  action.setLoop(T.LoopOnce,1)
  action.clampWhenFinished=true
  action.play()
  const frames=[],point=new T.Vector3(),heights=[]
  for(let step=0;step<=12;step++){
    const t=step/12, foot={}, tag=slug+' t='+t
    mixer.setTime(t)
    scene.updateMatrixWorld(true)
    const frame=nodes.map(m=>{
      assert(m.matrixWorld.elements.every(Number.isFinite),tag+' nonfinite '+m.name)
      return {matrix:m.matrixWorld.toArray()}
    })
    for(const m of meshes){
      const n=m.geometry.attributes.position.count
      const positions=outfit.has(m)?null:new Float64Array(3*n)
      let floor=Infinity
      for(let i=0;i<n;i++){
        m.getVertexPosition(i,point).applyMatrix4(m.matrixWorld)
        if(!Number.isFinite(point.x+point.y+point.z)) assert.fail(tag+' invalid vertex '+m.name+' '+i)
        if(positions) point.toArray(positions,i*3)
        floor=Math.min(floor,point.y)
      }
      assert(floor>=-epsilon,tag+' floor penetration '+m.name+' '+floor)
      if(positions) frame[nodes.indexOf(m)].worldXYZ=bytes(positions)
      if(m.name==='Foot_L'||m.name==='Foot_R') foot[m.name]=floor
    }
    assert(Math.abs(foot.Foot_L)<=epsilon,tag+' support foot '+foot.Foot_L)
    if(step===0) assert(Math.abs(foot.Foot_R)<=epsilon,tag+' raised at rest')
    if(step===12) assert(foot.Foot_R>epsilon,tag+' no step')
    heights.push([foot.Foot_L,foot.Foot_R])
    if(reference) assert.deepEqual(frame,reference.frames[step],tag+' world pose changed')
    frames.push(frame)
  }
  assert.notDeepEqual(frames[0],frames.at(-1),slug+' static pose')
  console.log(slug, 'shared meshes',nodes.filter(m=>m.isMesh).length,'bones',nodes.filter(m=>m.isBone).length,
    'frames',frames.length,'max support error',Math.max(...heights.map(([y])=>Math.abs(y))),
    'final raised sole',heights.at(-1)[1])
  return {model,motion,frames}
}

;(async()=>{
  const reference=await inspect('classic')
  for(const slug of ['burger','sushi','dumpling','taco']) await inspect(slug,reference)
  console.log('PASS · 5 models · 65 poses · matching character geometry, materials, rig and world vertices')
})().catch(error=>{console.error(error);process.exitCode=1})
