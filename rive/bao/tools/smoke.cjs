const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const assert=require('node:assert/strict')
const {looks}=require('./atlas.cjs')
async function smoke(){
 const browser=await chromium.launch({channel:'chrome'})
 const errors=[]
 try{
  const page=await browser.newPage({offline:true,viewport:{width:390,height:844}})
  page.on('console',m=>{if(['warning','error'].includes(m.type())){console.log(m.type(),m.text().slice(0,240));if(m.type()==='error')errors.push(m.text())}})
  page.on('request',req=>{if(/^https?:/.test(req.url()))errors.push(req.url())})
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,240))})
  await page.goto(pathToFileURL(path.join(__dirname,'../Bao.html')).href)
  const ready=async()=>page.waitForFunction(()=>document.getElementById('info').textContent.includes('MB'),null,{timeout:5000})
  await ready()
  const bounds=async()=>page.evaluate(()=>{
   const c=document.querySelector('canvas'),p=c.getContext('2d').getImageData(0,0,512,512).data
   let l=512,r=0,y=0
   for(let i=3;i<p.length;i+=4)if(p[i]>190){l=Math.min(l,(i>>2)%512);r=Math.max(r,(i>>2)%512);y=Math.max(y,i>>11)}
   return [l,r,y]
  })
  await page.waitForTimeout(180)
  await page.screenshot({path:'/tmp/bao-rive-mobile.png'})
  assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth))
  const start=await bounds()
  await page.click('#bao');await page.waitForTimeout(700)
  const peak=await bounds()
  console.log('Classic',start,peak)
  assert(peak[1]>start[1]+10)
  await page.waitForTimeout(1400)
  await page.click('#pause')
  const before=await page.evaluate(()=>document.querySelector('canvas').toDataURL())
  await page.waitForTimeout(450)
  assert(before===await page.evaluate(()=>document.querySelector('canvas').toDataURL()))
  await page.click('#react');await page.waitForTimeout(720)
  assert((await bounds())[1]>start[1]+10)
  await page.click('#theme')
  await page.setViewportSize({width:1280,height:850})
  for(const tier of ['full','compact']){
   await page.selectOption('#size',tier);await ready()
   for(const name of looks){
    await page.click('button[value='+name+']');await ready()
    await page.waitForTimeout(700)
    const [l,r,y]=await bounds()
    assert(l>0 && l<95 && r>415 && r<507 && y>=450 && y<480,name+' '+[l,r,y])
    if(name==='taco'&&tier==='full')await page.screenshot({path:'/tmp/bao-rive-desktop.png'})
    console.log(tier,name,l,r,y)
   }
  }
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}
smoke().catch(e=>{console.error(e);process.exitCode=1})
