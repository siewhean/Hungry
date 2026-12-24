const sharp=require('sharp')
async function build(){
 const layers=[],lineup=[],pair=[]
 for(const [row,name] of ['Classic','Burger','Sushi','Dumpling','Taco'].entries()){
 const slug=name.toLowerCase(),studio='studio-'+name+'.png'
 const ref=require('./inputs.cjs').art+(row?'reference/':'stills/')+slug+'.png'
 const files=[ref,require('./inputs.cjs').previous+studio,studio]
 for(const [col,f] of files.entries()){
 const input=await sharp(f).resize(540,540).png().toBuffer()
 layers.push({input,left:col*544,top:row*544+68})
 if(col!==1)pair.push({input,left:col*272,top:row*544+68})
 }
 lineup.push({input:await sharp(studio).resize(480,480).png().toBuffer(),left:row*480,top:0})
 }
 const board=(width,height)=>sharp({create:{width,height,channels:3,background:'#fff7ef'}})
 function header(labels){return {input:Buffer.from('<svg width="'+(544*labels.length-4)+'" height="68" xmlns="http://www.w3.org/2000/svg">'+labels.map((item,i)=>'<text x="'+(270+i*544)+'" y="43" text-anchor="middle" font-family="sans-serif" font-size="25" font-weight="bold" fill="#562919">'+item+'</text>').join('')+'</svg>'),left:0,top:0}}
 await board(1628,2784).composite([...layers,header(['Reference','Previous 3D','Shared step'])]).jpeg({quality:95}).toFile('review.jpg')
 await board(1084,2784).composite([...pair,header(['Reference','Shared step'])]).jpeg({quality:95}).toFile('match.jpg')
 await board(2400,480).composite(lineup).jpeg({quality:96}).toFile('studio.jpg')
}
build().catch(e=>{console.error(e);process.exitCode=1})
