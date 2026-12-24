const fs=require('fs'),esbuild=require('esbuild')
const opts={bundle:true,write:false,nodePaths:(process.env.NODE_PATH||'').split(':'),logLevel:'error'}
const slugs=['classic','burger','sushi','dumpling','taco'].filter(s=>s==='classic'||(!process.argv.includes('--classic')&&fs.existsSync(s+'.js')))
global.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
async function main(){
for(let s of slugs){
 if(process.argv.includes("--viewer"))continue
 if(process.env.BAO_ONLY && s!==process.env.BAO_ONLY)continue
 let code=esbuild.buildSync({...opts,platform:'node',stdin:{resolveDir:process.cwd(),contents:`
 import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js'
 import {bake} from './contact.js'
 import {make} from './bao.js'
 ${s==='classic'?'const costume=null':"import {costume} from './"+s+".js'"}
 const [scene,clips]=make(costume)
 bake(scene.getObjectByName("Bao"))
 scene.traverse(m=>{if(m.geometry&&!m.geometry.attributes.position.array.every(Number.isFinite))throw Error(m.name)})
 module.exports=new GLTFExporter().parseAsync(scene,{binary:true,animations:clips})`}}).outputFiles[0].text
 let obj={};new Function('module',code)(obj)
 let b=Buffer.from(await obj.exports);fs.writeFileSync(s+'.glb',b);console.log(s,b.length)
}
if(!process.env.BAO_ONLY&&fs.existsSync('template.html')&&fs.existsSync('view.js')){
 let bundle=esbuild.buildSync({...opts,entryPoints:['view.js'],minify:true}).outputFiles[0].text
 let files=Object.fromEntries(slugs.map(s=>[s,fs.readFileSync(s+'.glb','base64')]))
 const refs=Object.fromEntries(slugs.map(s=>[s,fs.readFileSync(require('./inputs.cjs').art+(s==='classic'?'stills/':'reference/')+s+'.png','base64')]))
 fs.writeFileSync('Bao.html',fs.readFileSync('template.html','utf8').replace('/*BUNDLE*/',()=> 'window.refs='+JSON.stringify(refs)+';window.files='+JSON.stringify(files)+';'+bundle))
}
}
main().catch(e=>{console.error(e);process.exitCode=1})
