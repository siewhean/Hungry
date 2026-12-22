const {looks}=require('./atlas.cjs')
const {encode}=require('./encode.cjs')
const fs=require('node:fs')
const path=require('node:path')
const sharp=require('sharp')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
process.chdir(path.join(__dirname,'..'))
const master=fs.readFileSync('source/scene.rml','utf8')
const cli=process.env.RIVE_CLI||path.join(require('node:os').homedir(),'.rive/bin/rive')
function rive(...args){return execFileSync(cli,args,{encoding:'utf8'})}
async function build(){
  for(const tier of ['full','compact'])fs.mkdirSync('output/'+tier,{recursive:true})
  for(const slug of looks){
    const dir='projects/'+slug
    // Keep local edits safe. Each project is independently editable.
    const src=dir+'/scene.rml'
    if(!fs.existsSync(src))fs.copyFileSync('source/scene.rml',src)
    if(!fs.existsSync(dir+'/rive.yaml'))fs.writeFileSync(dir+'/rive.yaml','name: bao-'+slug+'\n')
    const rml=fs.readFileSync(src,'utf8')
    assert.equal(rml,master,'Review the edited timeline in '+src+' before building the common set')
    rive(dir,'--verify')
    const summary=JSON.parse(rive('inspect',dir,'--summary'))
    assert.deepEqual(summary.problems,[])
    assert.equal(summary.artboards[0].types.LinearAnimation,2)
    const image=fs.readFileSync(dir+'/poses.webp')
    const compact=await sharp(image).resize(2048).webp({quality:94,alphaQuality:100,smartSubsample:true}).toBuffer()
    for(const [tier,atlas] of [['full',image],['compact',compact]]){
      const bytes=encode(rml,atlas)
      const dest='output/'+tier+'/bao-'+slug+'.riv'
      fs.writeFileSync(dest,bytes)
      console.log(dest,bytes.length)
    }
  }
}
build().catch(e=>{console.error(e);process.exitCode=1})
