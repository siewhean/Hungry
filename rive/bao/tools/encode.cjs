// Independent script-free writer for Bao's fixed 2D scene. This is intentionally
// not a general RML compiler. Object and property keys are public Rive schema IDs.
// https://github.com/rive-app/help-center/blob/master/runtimes/advanced_topics/format.md
// https://github.com/rive-app/rive-runtime/tree/main/dev/defs
const fs = require('node:fs')
const assert = require('node:assert/strict')

function uint(n) {
  assert(Number.isSafeInteger(n) && n >= 0)
  const bytes = []
  do {
    const part = n % 128
    n = Math.floor(n / 128)
    bytes.push(n ? part | 128 : part)
  } while (n)
  return Buffer.from(bytes)
}

function timeline(source) {
  const attrs = tag => Object.fromEntries(Array.from(tag.matchAll(/(\w+)="([^"]*)"/g), m=>[m[1],m[2]]))
  const clips = []
  for (const [,tag,content] of source.matchAll(/<LinearAnimation\b([^>]+)>([\s\S]*?)<\/LinearAnimation>/g)) {
    const {name, fps='60', duration, loopValue='oneShot'} = attrs(tag)
    const tracks = []
    for (const [,target,body] of content.matchAll(/<KeyedProperty\b([^>]+)>([\s\S]*?)<\/KeyedProperty>/g)) {
      const id = Number(attrs(target).propertyKey)
      assert(id===13 || id===14, 'Expected only position tracks')
      const keys = []
      for (const [,frameTag] of body.matchAll(/<KeyFrameDouble\b([^>]+)>/g)) {
        const {frame='0', value='0', interpolationType='hold'} = attrs(frameTag)
        assert.equal(interpolationType, 'hold')
        assert(+frame>=0 && +frame<=+duration && +frame>(keys.at(-1)?.frame??-1))
        assert(+value<=0 && +value>=-3584 && +value%512===0)
        keys.push({frame:+frame, value:+value})
      }
      assert.equal(keys[0]?.frame,0)
      tracks.push({id,keys})
    }
    assert.deepEqual(tracks.map(t=>t.id).sort(),[13,14])
    assert.equal(+fps,60)
    assert.equal(loopValue, name==='Idle'?'loop':'oneShot')
    clips.push({name,fps:+fps,duration:+duration,loop:+(loopValue==='loop'),tracks})
  }
  assert.deepEqual(clips.map(c=>c.name),['Idle','React'])
  return clips
}

function encode(source,atlas) {
  const clips = timeline(source)
  assert.equal(atlas.toString('ascii',8,16),'WEBPVP8X')
  const side=atlas.readUIntLE(24,3)+1
  assert([2048,4096].includes(side))
  assert.equal(atlas.readUIntLE(27,3)+1,side)
  const scale=4096/side
  const floats = new Set([7,8,16,17,70,207,208,380,381])
  const fields = new Map()
  const body = []
  function record(type,props={}) {
    body.push(uint(type))
    for (const [key,value] of Object.entries(props)) {
      const id = Number(key)
      body.push(uint(id))
      let kind = 0
      if (floats.has(id)) {
        kind=2
        const bytes = Buffer.alloc(4)
        bytes.writeFloatLE(value)
        body.push(bytes)
      } else if (typeof value==='string'||Buffer.isBuffer(value)) {
        kind=1
        const bytes = Buffer.from(value)
        body.push(uint(bytes.length),bytes)
      } else body.push(uint(value))
      if (id>=160) fields.set(id,kind)
    }
    body.push(uint(0))
  }

  record(23) // Backboard
  record(105,{203:'Bao artwork',204:1,207:side,208:side})
  record(106,{212:atlas})
  record(435,{557:'MunchyViewModel'})
  for (const trigger of ['onTap','onEquip']) record(502,{557:trigger})
  record(437,{4:'Default',566:0})
  for (const index of [0,1]) record(501,{554:index})
  record(1,{4:'Bao',7:512,8:512,196:1,236:0,583:0})
  record(100,{4:'Poses',5:0,16:scale,17:scale,206:0,380:0,381:0})
  for (const clip of clips) {
    record(31,{55:clip.name,56:clip.fps,57:clip.duration,59:clip.loop})
    record(25,{51:1}) // Artboard component 1 is the atlas
    for (const {id,keys} of clip.tracks) {
      record(26,{53:id})
      for (const {frame,value} of keys) record(30,{67:frame,70:value})
    }
  }

  function triggerBinding(index,write=false) {
    record(503,{686:1})
    record(447,{586:686,587:write?1:0,588:Buffer.from([0,index])})
  }
  record(53,{55:'MunchyStateMachine'})
  record(114,{224:0,225:6}) // Click on artboard
  triggerBinding(0,true)
  record(487)
  record(57,{138:'Performance'})
  record(62) // Any
  record(64) // Exit
  record(63) // Entry
  record(65,{151:3})
  record(61,{149:0,536:2}) // Idle
  for (const index of [0,1]) {
    record(65,{151:4})
    record(482)
    triggerBinding(index)
    record(479)
    record(505)
  }
  record(61,{149:1,536:2}) // React
  record(65,{151:3,152:12,160:100}) // Exit at 100% of the animation

  const header = [Buffer.from('RIVE'),uint(7),uint(6),uint(0)]
  const ids = [...fields.keys()].sort((a,b)=>a-b)
  header.push(...ids.map(uint),uint(0))
  // RuntimeHeader stores four two-bit field kinds per little-endian word.
  for (let i=0;i<ids.length;i+=4) {
    const word = Buffer.alloc(4)
    ids.slice(i,i+4).forEach((id,j)=>word[0]|=fields.get(id)<<(j*2))
    header.push(word)
  }
  return Buffer.concat([...header,...body])
}

if (require.main===module) {
  const [source,atlas,out] = process.argv.slice(2)
  fs.writeFileSync(out,encode(fs.readFileSync(source,'utf8'),fs.readFileSync(atlas)))
}
module.exports = {encode}
