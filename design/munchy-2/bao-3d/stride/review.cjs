const sharp=require('sharp'),fs=require('fs'),{chromium}=require('playwright'),{spawn}=require('child_process'),{once}=require('events')
const slugs=['classic','burger','sushi','dumpling','taco'].filter(s=>fs.existsSync(s+'.glb'))
const mode=process.argv[2]||'proof'
async function main(){
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--allow-file-access-from-files']})
 try{
 const page=await browser.newPage()
 page.on('pageerror',e=>console.error(e));page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text())})
 await page.goto(require('url').pathToFileURL(process.cwd()+'/Bao.html').href)
 await page.waitForFunction(()=>typeof window.showBao==='function')
 // One projection for the entire set keeps the model scale comparable.
 const frame=async(slug,step,yaw,el,n)=>{
   const args=[slug,step,yaw,el,n,{center:[0,1.29,0],distance:10.72}]
   return Buffer.from((await page.evaluate(a=>window.showBao(...a),args)).split(',')[1],'base64')
 }
 const board=async(file,pics,n,size)=>sharp({create:{width:size*n,height:size*Math.ceil(pics.length/n),channels:3,background:'#fff7ee'}}).composite(pics.map((input,i)=>({input,left:i%n*size,top:Math.floor(i/n)*size}))).jpeg({quality:94}).toFile(file+'.jpg')
 const all=[],compare=[],overview=[]
 for(let s of slugs){
 if(mode==='video'){
 let ff=spawn(require('@ffmpeg-installer/ffmpeg').path,['-loglevel','error','-y','-f','image2pipe','-framerate','24','-i','-','-c:v','libx264','-pix_fmt','yuv420p','-crf','17','-movflags','+faststart',s+'.mp4'],{stdio:['pipe','inherit','inherit']})
 const done=once(ff,'close')
 for(let i=0;i<144;i++)if(!ff.stdin.write(await frame(s,false,i*Math.PI/72,.1,720)))await once(ff.stdin,'drain')
 ff.stdin.end();if((await done)[0])throw Error(s)
 }else if(mode==='proof'){
 for(let a of [0,.78,1.57,3.14])all.push(await frame(s,false,a,.055,320))
 }else{
 const pics=[]
 let ref=sharp(require('./inputs.cjs').art+(s==='classic'?'stills':'reference')+'/'+s+'.png').resize(440,440).flatten({background:'#fff7ee'})
 compare.push(await ref.png().toBuffer())
 for(let step of [false,true]){
 let hero=await frame(s,step,0,.005,1600)
 fs.writeFileSync(s+(step?'-step':'')+'.png',hero)
 compare.push(await sharp(hero).resize(440).png().toBuffer())
 overview.push(await sharp(hero).resize(320).png().toBuffer())
 for(let i=0;i<10;i++)pics.push(await frame(s,step,i<8?i*Math.PI/4:0,i<8?.045:i===8?1.569:-1.569,300))
 }
 await board(s+'-fit',pics,5,300)
 }
 console.log(s,mode)
 }
 if(mode==='proof')await board('proof',all,4,320)
 if(mode==='final'){await board('comparison',compare,3,440);await board('poses',[...overview.filter((_,i)=>!(i%2)),...overview.filter((_,i)=>i%2)],5,320)}
 }finally{await browser.close()}
}
// These are standalone exporters. Once the encoders and browser have closed,
// don't let idle IPC handles hold up the next command in the build.
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exitCode=1})
