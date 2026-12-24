import * as T from 'three'
// Recut in Bao coordinates. Carry trim, fillings and decorations along
// the same profile, even when nested in rotated or scaled subassemblies.
export function grade(wardrobe){
 const specs={
   'Lower bun':[.051,.685,1.07],
   'Roasted nori':[-.032,.695,1.055],
   'Pleated wrapper':[-.031,.68,1.034],
   'Folded corn tortilla':[-.026,.645,1.045]
 }
 const [bottom,waist,width]=specs[wardrobe.children.find(m=>specs[m.name]).name]
 const upper=1.46
 const lift=y=>y<.55?bottom+(waist-bottom)*y/.55:
   y<upper?waist+(upper-waist)*(y-.55)/(upper-.55):y
 const point=new T.Vector3()
 wardrobe.updateWorldMatrix(true,true)
 const invRoot=wardrobe.matrixWorld.clone().invert()
 wardrobe.traverse(m=>{
   if(!m.isMesh)return
   const toBody=invRoot.clone().multiply(m.matrixWorld),back=toBody.clone().invert()
   const g=m.geometry=m.geometry.clone(),p=g.attributes.position
   for(let i=0;i<p.count;i++){
     point.fromBufferAttribute(p,i).applyMatrix4(toBody)
     const y=point.y
     point.x*=width;point.z*=width
     point.y=lift(y)
     point.applyMatrix4(back)
     p.setXYZ(i,point.x,point.y,point.z)
   }
   if(g.index){
     const original=g.attributes.normal.clone()
     g.computeVertexNormals()
     const n=g.attributes.normal
     for(let i=0;i<n.count;i++)if(point.fromBufferAttribute(n,i).lengthSq()<.25){
       point.fromBufferAttribute(original,i).normalize()
       if(!point.lengthSq())point.set(0,1,0)
       n.setXYZ(i,...point.toArray())
     }
   }
   g.computeBoundingSphere()
 })
}
