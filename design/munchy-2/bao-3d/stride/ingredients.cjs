// Check that topping meshes meet other food geometry, not just its projection.
const T=require('three'),fs=require('fs'),assert=require('node:assert/strict')
const {GLTFLoader}=require('three/examples/jsm/loaders/GLTFLoader.js')
const {MeshBVH}=require('three-mesh-bvh')
async function ingredients(slug){
 const b=fs.readFileSync(slug+'.glb')
 const {scene}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')
 scene.updateMatrixWorld(true)
 const food=[],results={}
 scene.getObjectByName('Wardrobe').traverse(m=>{
   if(!m.isMesh || m.isSkinnedMesh)return
   if(!m.geometry.index)m.geometry.setIndex(Array.from({length:m.geometry.attributes.position.count},(_,i)=>i))
   m.geometry.computeBoundingBox()
   m.geometry.boundsTree = new MeshBVH(m.geometry)
   food.push({m,box:m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)})
 })
 for(const {m,box} of food){
   if(!/^(Ikura|Avocado_skin|Tamago|Tuna|Salmon|Cheddar_curl|Diced_salsa|Crema|Sombrero)(_|$)/.test(m.name))continue
   const tree=m.geometry.boundsTree
   const contacts=food.filter(({m:other,box:b})=>other!==m && box.intersectsBox(b) &&
     tree.intersectsGeometry(other.geometry,m.matrixWorld.clone().invert().multiply(other.matrixWorld)))
   results[m.name]=[...new Set(contacts.map(({m})=>m.name.replace(/_\d+$/,'')))]
 }
 console.log(slug,JSON.stringify(results))
 assert(Object.keys(results).length>=7)
 return results
}
;(async()=>{
 const data={taco:await ingredients('taco'),sushi:await ingredients('sushi')}
 fs.writeFileSync('ingredients.json',JSON.stringify(data,null,2))
 for(const group of Object.values(data))for(const [name,neighbors] of Object.entries(group))
   assert(neighbors.length>0,'Detached food mesh '+name)
})().catch(e=>{console.error(e);process.exitCode=1})
