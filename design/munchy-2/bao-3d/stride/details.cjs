const sharp=require('sharp')
const {chromium}=require('playwright')
const {pathToFileURL}=require('url')
async function board(file,labels,frames,size){
 const width=4*size,height=width+76
 const header='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="76">'+labels.map((t,i)=>
   '<text x="'+size*(i+.5)+'" y="47" text-anchor="middle" font-size="24" font-family="sans-serif" font-weight="bold" fill="#582913">'+t+'</text>').join('')+'</svg>'
 const layers=frames.map((input,i)=>({input,left:i%4*size,top:76+Math.floor(i/4)*size}))
 layers.push({input:Buffer.from(header),left:0,top:0})
 await sharp({create:{width,height,channels:3,background:'#fff1e1'}}).composite(layers).jpeg({quality:96}).toFile(file+'.jpg')
}
async function run(){
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']})
 try{
   const page=await browser.newPage({offline:true})
   const errors=[]
   page.on('pageerror',err=>errors.push(String(err)))
   await page.goto(pathToFileURL(process.cwd()+'/Bao.html').href)
   await page.waitForSelector('#classic[aria-pressed=true]')
   const shot=async(...args)=>Buffer.from((await page.evaluate(a=>window.showBao(...a),args)).split(',')[1],'base64')
   const joints=[],pairs=[]
   for(const s of ['burger','sushi','dumpling','taco']){
     for(const step of [false,true]){
       joints.push(await shot(s,step,1.36,.02,520,{center:[1,step?.98:.65,.55],distance:3.35}))
     }
     for(const step of [false,true]){
       joints.push(await shot(s,step,-.20,-.61,520,{center:[0,.20,step?.29:.17],distance:6.15}))
       for(const bare of [true,false]){
         pairs.push(await shot(s,step,step?-.33:0,.005,440,{center:[0,1.29,0],distance:10.72,bare}))
       }
     }
   }
   if(errors.length)throw Error(errors.join('\n'))
   await board('seams',['Shoulder · standing','Shoulder · step','Feet · standing','Feet · step'],joints,520)
   await board('wardrobe',['Standing','Dressed','Stepping','Dressed'],pairs,440)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
