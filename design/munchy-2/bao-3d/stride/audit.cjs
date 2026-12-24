const {chromium}=require('playwright'),fs=require('fs'),sharp=require('sharp')
const {art,previous}=require('./inputs.cjs'),metrics=require('./visibility.json')
const names=['Classic','Burger','Sushi','Dumpling','Taco']
const css=`
@page{size:940px 1350px;margin:0}
*{box-sizing:border-box}body{margin:0;background:#fffaf5;font-family:"Avenir Next",Arial,sans-serif;color:#472615;-webkit-print-color-adjust:exact}
section{width:940px;height:1350px;break-after:page;padding:50px 58px;position:relative}section:last-child{break-after:auto}
header,footer,.captions{display:flex;justify-content:space-between;align-items:center;font-size:14px;letter-spacing:1.45px;text-transform:uppercase;font-weight:700;color:#9e431a}
header{border-bottom:2px solid #f1d8c7;padding-bottom:15px}footer{position:absolute;bottom:33px;left:58px;right:58px;border-top:1px solid #f1d8c7;padding-top:12px;color:#82543e;font-size:12px}
h1,h2,p{margin:0}h1{font-size:49px;line-height:1.13;letter-spacing:-1.6px;margin:28px 0 14px;font-weight:800}h2{font-size:25px;margin:21px 0 8px;font-weight:800}
p{font-size:19px;line-height:1.45}b{color:#a44013}.lead{font-size:21px;line-height:1.42}.small{font-size:15px;color:#73503c;line-height:1.45;margin-top:12px}
.gallery,.captions{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.gallery img{display:block;width:100%;border-radius:18px;background:#fff5ec}
.captions{font-size:12px;text-align:center;margin:9px 0 12px}.compact p{font-size:18px}
table{border-collapse:collapse;width:100%;font-size:17px}td,th{padding:7px 13px;text-align:right;border-bottom:1px solid #ecd2c0;font-variant-numeric:tabular-nums}td:first-child,th:first-child{text-align:left;font-weight:700}th{background:#f7e3cf}
.strip{width:775px;display:block;margin:auto;border-radius:16px}.five{grid-template-columns:repeat(5,1fr);width:775px;margin:14px auto 8px}
`
function page(i,title,content){
 return '<section><header><span>Hungry &nbsp; / &nbsp; Bao V1</span><span>Character review &nbsp; • &nbsp; 22 Dec 2026</span></header><h1>'+title+'</h1>'+content+'<footer><span>3D study &nbsp; / &nbsp; For design approval</span><span>0'+i+' &nbsp; / &nbsp; 04</span></footer></section>'
}
function triplet(i){
 const name=names[i],slug=name.toLowerCase(),file='studio-'+name+'.png'
 return '<div class="gallery">'+[art+(i?'reference/':'stills/')+slug+'.png',previous+file,file].map(x=>'<img src="'+x+'">').join('')+'</div><div class="captions"><span>Artwork</span><span>Previous 3D</span><span>Revised 3D</span></div>'
}
const table='<table><tr><th>Check</th><th>Previous</th><th>Revised</th></tr>'+
 '<tr><td>Classic · exposed height below bun</td><td>'+metrics.classic.toeReveal[0]+'%</td><td>'+metrics.classic.toeReveal[1]+'%</td></tr>'+
 metrics.sushi.occlusion.map(x=>'<tr><td>Sushi · '+(x.standing?'standing':'stepping')+' · '+(x.yaw?'three-quarter':'front')+'</td><td>'+x.old+'</td><td>'+x.current+'</td></tr>').join('')+'</table>'
const rows=[
 ['Burger','The patty, melted cheese, tomato and leaf edges fill the lower bun. The curve under each wrist allows the hand to rise.','The filling still dips more deeply at the side than in the illustration.'],
 ['Sushi','The shortened bow clears the hand and the floor. Curved salmon, three beads of roe, tamago, tuna and avocado now sit inside a border of rice.','Turn to the side to check the nori opening and how the knot sits below the palm.'],
 ['Dumpling','The pleats converge at the crown. Angled scallions, a fuller sleeve and a plain orange sash finish the wrapper.','The fold beneath the raised arm is easiest to see from the side.'],
 ['Taco','The folded shell opens at both ends to show mince, lettuce, tomato, cheddar, cream and chives. The brim sits on the filling.','The brim tilts less than in the drawing.']
]
function pair(i){
 return '<div class="compact"><h2>'+rows[i][0]+'</h2>'+triplet(i+1)+'<p>'+rows[i][1]+' <b>Review</b> '+rows[i][2]+'</p></div>'
}
const html='<!doctype html><meta charset="utf-8"><style>'+css+'</style>'+
page(1,'One step across five looks',`<p class="lead">Classic and all four costumes share the same feet, stance and movement. The step comes from a weight shift and a small toe lift.</p><h2>Classic · one fixed leg length</h2>`+triplet(0)+
`<p>The previous kick moved the ankles and enlarged the feet. Both legs now stay at 0.17 units through 97 sampled poses per look and all 450 movie frames.</p>
<h2>Standing height and hand visibility</h2>`+table+
`<p class="small">Classic measures the vertical gap between the ground and the lowest point of the bun as a share of bun width. Sushi counts arm samples hidden by the bow at a fixed resolution of 200 samples per bun width. Zero means the bow hid none of the visible arm in that view.</p>
<h2>What to review</h2><p>Watch motion/Bao-sync.mp4 at normal and half speed. The hems cover the upper part of the feet. Remove each outfit in Bao.html to see the same stance underneath.</p>`)+
page(2,'Fit around the hands.',pair(0)+pair(1))+
page(3,'Keep the food recognisable.',pair(2)+pair(3))+
page(4,'From a blink to a delighted step.',`<p>Idle loops for six seconds. React gathers, lifts and settles over 1.85 seconds. The five rows below come from the standalone viewer video.</p>
<div class="captions five"><span>Rest</span><span>Blink</span><span>Gather</span><span>Lift</span><span>Landing</span></div>
<img class="strip" src="motion/beats.jpg"><p class="small">In Bao.html, select a look and choose Idle or React. Turn to the side and remove the outfit to compare the pose. The viewer uses real-time lighting. The portraits use Blender Cycles. The GLBs carry the Step clip. The viewer supplies turns, blinking and reaction timing.</p>`)
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const p=await browser.newPage({offline:true,viewport:{width:940,height:1350}})
  await p.goto(require('url').pathToFileURL(process.cwd()+'/AUDIT.md').href)
  let printHtml=html
  for(const [,file] of html.matchAll(/<img src="([^"]+)"/g)){
    const photo=await sharp(file).resize(800,800).flatten({background:'#fff5ec'}).jpeg({quality:96}).toBuffer()
    printHtml=printHtml.replace('src="'+file+'"','src="data:image/jpeg;base64,'+photo.toString('base64')+'"')
  }
  await p.setContent(printHtml)
  await p.evaluate(async()=>{
    await Promise.all([...document.images].map(im=>im.decode()));await document.fonts.ready
    for(const s of document.querySelectorAll('section')){
      const foot=s.lastElementChild
      if(foot.previousElementSibling.getBoundingClientRect().bottom>foot.getBoundingClientRect().top-6)throw Error('Page overflow '+s.querySelector('h1').textContent)
    }
  })
  await p.pdf({path:'Bao-audit.pdf',preferCSSPageSize:true,printBackground:true})
  await p.screenshot({path:'/tmp/bao-audit-preview.png',fullPage:true})
  console.log('4 pages, images loaded and content fits')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
