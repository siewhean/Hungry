// Render the approved three-dimensional rig, with its real contact shadow, to
// transparent frames. The source scene is read-only. Run from the checkout.
// BAO_STRIDE can point to an unpacked Bao-Step kit outside the checkout.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {chromium} = require('playwright')
const {buildSync} = require('esbuild')
const sharp = require('sharp')

const source = path.resolve(process.env.BAO_STRIDE || path.join(__dirname,'../../../design/munchy-2/bao-3d/stride'))
const output = path.resolve(process.env.BAO_CAPTURE_DIR || '/tmp/bao-riv-captures')
const looks = ['classic','burger','sushi','dumpling','taco']
const read = (file, format='utf8') => fs.readFileSync(path.join(source,file),format)
const rate = 30
const side = 512
const shots = {idle:6,react:1.85}

function bundle(){
  // Change only the background and alpha channel, keeping Three's standard
  // premultiplied framebuffer and the same rig, camera, light and animation.
  const src = read('view.js')
    .replace('canvas, antialias: true','canvas, alpha: true, antialias: true')
    .replace('scene.background = new T.Color(dark ? "#212022" : "#fff6ef");','scene.background = null;')
  assert(src.includes('alpha: true') && src.includes('scene.background = null;'))
  return buildSync({
    bundle:true, write:false, minify:true,
    nodePaths:(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean),
    stdin:{contents:src, resolveDir:source}
  }).outputFiles[0].text
}

async function capture(){
  const names = process.argv.length>2 ? process.argv.slice(2) : looks
  assert(names.every(name=>looks.includes(name)))
  const script = bundle()
  const browser = await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
  try {
    const page = await browser.newPage({offline:true,viewport:{width:512,height:512}})
    const errors = []
    page.on('pageerror', e=>errors.push(String(e)))
    page.on('console', msg=>{if(msg.type()==='error')errors.push(msg.text())})
    await page.setContent(read('template.html'))
    await page.evaluate(classic=>{window.files={classic}; window.refs={}},read('classic.glb','base64'))
    await page.addScriptTag({content:script})
    await page.waitForSelector('#classic[aria-pressed=true]')
    for(const name of names){
      const folder = path.join(output,name)
      fs.mkdirSync(folder,{recursive:true})
      if(name!=='classic') await page.evaluate(([name,data])=>{
        window.files[name] = data
        const b = document.createElement('button')
        b.id = name
        document.querySelector('nav').append(b)
      }, [name,read(name+'.glb','base64')])
      for(const [motion,duration] of Object.entries(shots)){
        const count = Math.ceil(duration*rate)
        for(let i=0;i<count;i++){
          // preview=false preserves the entire six-second idle. The comparison
          // video's one-second preview fades it out before the full glance.
          const data = await page.evaluate(({name,motion,time,side})=>
            window.showBao(name,false,-.19,.025,side,{motion,time,preview:false,center:[0,1.29,0],distance:10.72}),
            {name,motion,time:i/rate,side})
          const bytes = Buffer.from(data.split(',')[1],'base64')
          const file = path.join(folder,motion+'-'+String(i).padStart(3,'0')+'.webp')
          const encoded = await sharp(bytes).webp({quality:96,alphaQuality:100,smartSubsample:true,effort:3}).toBuffer()
          if(i===0 || i===21 || i===count-1){
            const {data:rgba,info} = await sharp(encoded).raw().toBuffer({resolveWithObject:true})
            assert.deepEqual([info.width,info.height,info.channels],[side,side,4])
            const alpha = (x,y)=>rgba[4*(y*side+x)+3]
            for(const x of [0,side-1])for(const y of [0,side-1])assert.equal(alpha(x,y),0,file)
            assert.equal(alpha(side/2,side/2),255,file)
            assert(Array.from({length:side},(_,x)=>alpha(x,462)).some(a=>a>10&&a<245),file+' missing contact shadow')
          }
          fs.writeFileSync(file,encoded)
        }
        assert.deepEqual(errors,[])
        console.log(name,motion,count,folder)
      }
    }
  } finally {
    await browser.close()
  }
}
capture().catch(e=>{console.error(e);process.exitCode=1})
