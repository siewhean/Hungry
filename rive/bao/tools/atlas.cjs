// Build contact sheets from the approved 3D rig. The timeline uses one tile per
// distinct pose, spending most of the keys on blinks, lift and landing.
const sharp=require('sharp')
const fs=require('node:fs')
const path=require('node:path')
const rows={
  idle:[0,10,15,16,18,19,26,30, 33,36,39,42,47,64,70,76,
        82,88,95,108,113,115,116,118, 119,121,124,125,127,129,151,161],
  react:[0,3,4,5,7,8,9,10, 11,12,13,14,15,16,17,21,
         28,29,30,31,32,33,34,35, 36,37,38,39,40,42,43,47]
}
const looks=['classic','burger','sushi','dumpling','taco']
const base=path.resolve(__dirname,'..')
async function atlas(look,captures) {
  const dir=path.join(base,'projects',look)
  fs.mkdirSync(dir,{recursive:true})
  const images=Object.entries(rows).flatMap(([key,frames])=>frames.map(frame=>
    path.join(captures,look,key+'-'+String(frame).padStart(3,'0')+'.webp')))
  const sheet=sharp({create:{width:4096,height:4096,channels:4,background:'#00000000'}})
    .composite(images.map((input,i)=>({input,left:512*(i%8),top:512*Math.floor(i/8)})))
  const result=await sheet.webp({quality:93,alphaQuality:100,smartSubsample:true,effort:4})
    .toFile(path.join(dir,'poses.webp'))
  console.log(look,result.size)
}
async function main(){
  for(const look of looks) await atlas(look,process.argv[2]||'/tmp/bao-riv-captures')
}
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1})
module.exports={looks,rows}
