const sharp=require('sharp'), fs=require('fs')
async function trace(){
 const {data,info:{width:w,height:h}}=await sharp(require('./inputs.cjs').art+'source/parts/body.png').ensureAlpha().raw().toBuffer({resolveWithObject:true})
 const rows=[]
 for(let y=0;y<h;y++){
 let left=w,right=-1
 for(let x=0;x<w;x++)if(data[4*(y*w+x)+3]>155){left=Math.min(left,x);right=x}
 if(right-left>14)rows.push([y,(right-left)/2])
 }
 let scale=Math.max(...rows.map(v=>v[1])),bottom=rows.at(-1)[0],top=rows[0][0]
 const smooth=rows.map(([y,r],i)=>[.1+(bottom-y)/(bottom-top)*1.97,rows.slice(Math.max(0,i-4),i+5).reduce((v,a,_,arr)=>v+a[1]/arr.length,0)/scale])
 let points=smooth.filter((v,i)=>i%12===6&&v[0]>.116&&v[0]<2.036).reverse()
 points.unshift([.1,0],[.105,points[0][1]*.56]);points.push([2.052,.071],[2.07,0])
 fs.writeFileSync('profile.json',JSON.stringify(points.map(p=>p.map(v=>+v.toFixed(5)))))
 console.log({scale,top,bottom})
}
trace()
