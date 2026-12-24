// Drive the exported binary's own state machine with fixed time steps. The
// frame and state tests have no dependency on the GLBs or the RML preview.
const {chromium}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const sharp=require('sharp')
const {looks}=require('./atlas.cjs')
process.chdir(path.join(__dirname,'..'))
const runtime=path.dirname(require.resolve('@rive-app/canvas'))
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'bao-playback-'))
const load=file=>fs.readFileSync(file).toString('base64')
async function check(browser,slug,tier){
 const page=await browser.newPage({offline:true})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 try{
  await page.setContent('<canvas width="512" height="512"></canvas>')
  await page.addScriptTag({path:runtime+'/rive.js'})
  const report=await page.evaluate(async ({riv,wasm,record})=>{
    const bytes=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0))
    rive.RuntimeLoader.setWasmBinary(bytes(wasm).buffer)
    const rt=await rive.RuntimeLoader.awaitInstance()
    const file=await rt.load(bytes(riv),undefined,false)
    const art=file.artboardByName('Bao')
    const instance=file.viewModelByName('MunchyViewModel').defaultInstance()
    const sm=new rt.StateMachineInstance(art.stateMachineByName('MunchyStateMachine'),art)
    sm.bindViewModelInstance(instance)
    const canvas=document.querySelector('canvas')
    canvas.getContext('2d',{willReadFrequently:true})
    const renderer=rt.makeRenderer(canvas)
    const history=[],frames={},ctx=canvas.getContext('2d')
    let maxJump=0,prior=null,soleMin=512,soleMax=0
    function advance(dt){
      sm.advanceAndApply(dt)
      for(let j=0;j<sm.stateChangedCount();j++)history.push(sm.stateChangedNameByIndex(j))
    }
    function sample(key){
      renderer.clear();renderer.save();art.draw(renderer);renderer.restore()
      renderer.flush();rt.resolveAnimationFrame()
      const pixels=ctx.getImageData(0,0,512,512).data
      let left=512,right=0,bottom=0,top=512,count=0,sole=0
      for(let i=3;i<pixels.length;i+=4)if(pixels[i]>190){
        const x=(i>>2)%512,y=i>>11
        // Keep the sash at far left out of the planted toe measurement.
        if(x>=165 && x<237)sole=Math.max(sole,y)
        left=Math.min(left,x);right=Math.max(right,x);bottom=Math.max(bottom,y);top=Math.min(top,y);count++
      }
      if(left<8||right>503||top<12||bottom<450||bottom>490||count<50000)throw Error('Framing '+[key,left,right,top,bottom,count])
      if(prior)maxJump=Math.max(maxJump,Math.abs(prior-bottom))
      prior=bottom
      soleMin=Math.min(soleMin,sole);soleMax=Math.max(soleMax,sole)
      if(key>=0&&(record||[0,16,51,88].includes(key)))frames[key]=canvas.toDataURL().split(',')[1]
    }
    advance(0)
    // Sample inside each frame so float time accumulation cannot pick the preceding tile.
    advance(1/120)
    sample(-1)
    for(let i=0;i<90;i++){
      if(i===30)instance.trigger('onTap').trigger()
      if(i)advance(1/30)
      sample(i)
    }
    // Complete each gesture before the next press. Alternate native click and binding.
    let frame=90
    for(const [event,count] of [['click',78],['onTap',42],['click',48]]){
      if(event==='click'){sm.pointerDown(256,256,0);sm.pointerUp(256,256,0)}
      else instance.trigger(event).trigger()
      const atRest=canvas.toDataURL()
      for(let i=0;i<count;i++){
        advance(1/30);sample(frame++)
        if(i===16&&canvas.toDataURL()===atRest)throw Error('No gesture response')
      }
    }
    instance.trigger('onEquip').trigger()
    for(let i=0;i<62;i++)advance(1/30)
    // Leave the machine alone. Every six seconds the next greeting should start.
    for(let i=0;i<720;i++)advance(1/30)
    return {history,frames,maxJump,soleMin,soleMax}
  },{riv:load('output/'+tier+'/bao-'+slug+'.riv'),wasm:load(runtime+'/rive.wasm'),record:tier==='full'})
  assert.deepEqual(errors,[])
  const {history,frames,maxJump,soleMin,soleMax}=report
  assert.deepEqual(history,['Idle','React','Idle','Wave','Idle','Wink','Idle','Cheer','Idle','React','Idle',
    'Wave','Idle','Wink','Idle','Cheer','Idle'])
  const scores=[]
  for(const [key,data] of Object.entries(frames)){
    const bytes=Buffer.from(data,'base64')
    if(tier==='full')fs.writeFileSync(path.join(dir,slug+'-'+key+'.png'),bytes)
    if(!['0','16','51','88'].includes(key))continue
    const id=({0:45,16:91,51:127,88:49})[key]
    const plate=sharp('projects/'+slug+'/poses.webp').extract({left:id%16*512,top:Math.floor(id/16)*512,width:512,height:512})
    const rgb=img=>img.flatten({background:'#fff6ef'}).raw().toBuffer()
    const a=await rgb(sharp(bytes)),b=await rgb(plate)
    const mae=a.reduce((s,v,i)=>s+Math.abs(v-b[i]),0)/a.length
    scores.push(+mae.toFixed(3))
  }
  console.log(slug,tier,history.join(' '),'silhouette delta',maxJump,'planted toe',soleMin,soleMax,'mean errors',scores)
  assert(soleMax-soleMin<=2)
  assert(maxJump<=3)
  assert(Math.max(...scores)<(tier==='full'?1.5:4))
  return {slug,tier,history,autoTestSeconds:24,maxSilhouetteDelta:maxJump,plantedToeRange:[soleMin,soleMax],meanErrors:scores}
 }finally{await page.close()}
}
async function run(){
 console.log('Frames',dir)
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
 const results=[]
 try{
  for(const slug of looks)for(const tier of ['full','compact'])results.push(await check(browser,slug,tier))
 }finally{await browser.close()}
 fs.writeFileSync('review/playback.json',JSON.stringify(results,null,2)+'\n')
 const ff=require('@ffmpeg-installer/ffmpeg').path
 const args=looks.flatMap(slug=>['-framerate','30','-i',path.join(dir,slug+'-%d.png')])
 const filters=looks.map((_,i)=>'['+i+':v]format=rgba[fg'+i+'];color=c=0xfff6ef:s=512x512:r=30[bg'+i+'];[bg'+i+'][fg'+i+']overlay=shortest=1[p'+i+']').join(';')
 const stack=looks.map((_,i)=>'[p'+i+']').join('')+'hstack=inputs=5,scale=1920:384:flags=lanczos'
 const result=spawnSync(ff,['-loglevel','error','-y',...args,'-filter_complex',filters+';'+stack,'-c:v','libx264','-pix_fmt','yuv420p','-crf','15','-movflags','+faststart','review/Bao-Rive.mp4'],{stdio:'inherit'})
 assert.equal(result.status,0)
 const images=[0,51,115,184,226].flatMap((key,row)=>looks.map((slug,i)=>({input:path.join(dir,slug+'-'+key+'.png'),left:512*i,top:512*row})))
 await sharp({create:{width:2560,height:2560,channels:3,background:'#fff6ef'}}).composite(images).jpeg({quality:96}).toFile('review/poses.jpg')
}
run().catch(e=>{console.error(e);process.exitCode=1})
