const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp')
const {looks}=require('./atlas.cjs')
const runtime=path.dirname(require.resolve('@rive-app/canvas'))
process.chdir(path.join(__dirname,'..'))
async function build(){
 const b64=file=>fs.readFileSync(file,'base64')
 const assets={wasm:b64(runtime+'/rive.wasm'),thumbs:{},full:{},compact:{}}
 for(const slug of looks){
  const thumb=await sharp('projects/'+slug+'/poses.webp').extract({left:13*512,top:2*512,width:512,height:512}).resize(200).webp({quality:91}).toBuffer()
  assets.thumbs[slug]=thumb.toString('base64')
  for(const tier of ['full','compact'])assets[tier][slug]=b64('output/'+tier+'/bao-'+slug+'.riv')
 }
 const js=fs.readFileSync(runtime+'/rive.js','utf8').replace(/<\/script/gi,'<\\/script').replace(/\/\/# sourceMappingURL=.*$/m,'')
 const license=fs.readFileSync('RIVE-LICENSE.txt','utf8')
 const html=fs.readFileSync('source/preview.html','utf8').replace('/*RUNTIME*/',()=>'/*'+license+'*/\n'+js+'\n').replace('/*ASSETS*/',()=>JSON.stringify(assets))
 fs.writeFileSync('Bao.html',html)
}
build().catch(e=>{console.error(e);process.exitCode=1})
