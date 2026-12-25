import * as T from 'three'
import {band,group,sash,polar,radius,mesh,grid} from './shape.js'

const {cos,sin,PI,max,min} = Math
// Resample the radial sections densely enough for both shoulders of each crease.
function dough(parent,name,section) {
  const n=224
  const paths=Array.from({length:n},(_,i)=>new T.CatmullRomCurve3(
    section(i*2*PI/n).map(([r,y])=>new T.Vector3(r,y,0)),true))
  const h=paths[0].points.length*3
  return mesh(parent,name,'#ffe7c9',grid(n,h,(i,j)=>{
    const q=paths[i].getPoint(j/h)
    return polar(i*2*PI/n,max(.0002,q.x),q.y)
  },true),.47)
}

export function costume(parent) {
  const hood=dough(parent,'Gathered bun',a=>{
    // Rounded cheek cutaway with a soft return into the sash at the back.
    const front=max(0,cos(a))
    const edge=.742+.772*front**1.78
    const p=(y,m)=>[radius(y)+m*min(1,.39+max(0,y-.864)*3.6),y]
    function fold(y,r,d) {
      const t=(y-1.6)/.585
      // Curl the pleat toward a plump pinched tip. Raise the ridges as
      // well as insetting the valleys, preserving coverage of the bun.
      const phase=10*a+.36*sin(3*a)+.21*sin(5*a)+1.63*t*t-.16*t
      const v=(1-cos(phase))*.5
      const crease=(.42*v+.58*v**3)*d*(.91+.09*cos(4*a))
      const lift=d*(.34+.09*t)*(1-v*v)
      const h=y+lift-crease*(.28+.36*t)
      const width=r+d*.37-crease*(1.14-.26*t)
      return [max(width,radius(h)+.032),h]
    }
    return [p(edge,.042),p(edge+.019,.099),p(edge+.053,.133),
      ...[.27,.55,.8].map(t=>p(edge+.053+t*(1.61-edge-.053),.139)),
      fold(1.61,.912,.026),fold(1.72,.832,.114),
      fold(1.827,.707,.16),fold(1.915,.549,.153),
      fold(1.984,.376,.127),fold(2.044,.248,.095),
      fold(2.123,.178,.056),fold(2.171,.122,.027),
      [.056,2.188],[.001,2.192],[.001,2.04],[.06,2.005],[.205,1.885],[.422,1.802],
      [.569,1.72],p(1.61,-.025),p((edge+1.61)/2,-.025),p(edge+.03,-.022),p(edge,.003)]
  })

  dough(parent,'Pleated wrapper',a=>{
    const h=.53+.34*(1-max(0,cos(a))**2.4)
    const r=radius(h)
    // Keep the folds in increasing height order even under the chin,
    // where the cloth compresses to less than half the shoulder height.
    const drape=(t,rad,depth)=>{
      const y=.306+(h-.306)*t
      const theta=11*a+.33*sin(4*a)+1.1*(1-t)
      const v=.5-.5*cos(theta)
      return [rad-depth*(.37*v+.63*v**3),y]
    }
    return [[.001,.065],[.30,.069],[.56,.098],[.75,.143],[.873,.214],[.941,.306],
      drape(.28,.987,.024),drape(.54,.999+.055*(h-.53),.063),
      drape(.77,r+.138,.064),drape(.925,r+.11,.019),
      [r+.063,h],[r+.012,h],[r-.024,h-.035],
      [.807,.455],[.66,.32],[.54,.229],[.41,.165],[.22,.145],[.001,.137]]
  })
  sash(parent,.955,.292,'#f56117')
  // Tie at the side seam. Rotate the knot and tails together so the bow
  // wraps the hip and both tapered ends remain visible in three-quarter.
  const bow=parent.getObjectByName('Bow')
  bow.position.set(...polar(-.916,.982,.292))
  bow.rotation.y=-.916
  const tails=bow.children.filter(o=>o.name==='Silk tail')
  tails[0].rotation.z=-.105
  tails[1].rotation.z=.465
  for(const tail of tails)tail.scale.set(1.17,.79,1.12)
  for(const name of ['Knot','Tie']){
    const knot=bow.getObjectByName(name)
    knot.scale.multiply(new T.Vector3(1.09,.73,1.04))
  }

  // Project garnishes onto the sculpted surface before the body gets its lift.
  for(const [a,r,size,lean,twist] of [[-.69,.6,.113,.33,-.38],[-1.29,.533,.078,.43,.54],[-.99,.343,.094,.22,.73],[-1.13,.774,.058,.49,-.58]]){
    const onion=group(parent,'Spring onion')
    const ray=new T.Raycaster(new T.Vector3(...polar(a,r,3)),new T.Vector3(0,-1,0))
    const hit=ray.intersectObject(hood)[0]
    // Tip each opening gently toward the viewer. Keep enough of its base
    // inside the sculpt for a continuous contact shadow.
    const n=hit.normal.clone().lerp(new T.Vector3(...polar(a+twist,lean,1)),.79).normalize()
    onion.position.copy(hit.point).addScaledVector(n,-size*.24)
    onion.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),n)
    onion.rotateY(twist)
    onion.scale.set(size,size*1.13,size*.89)
    const ring=band(onion,'Scallion','#95b914',[[1,-.24],[1,.70],[.944,.78],[.665,.78],[.6,.705],[.6,-.24],[.68,-.29],[.92,-.29]],.39)
    const xyz=ring.geometry.attributes.position,tints=[]
    for(let j=0;j<xyz.count;j++){
      const inner=Math.hypot(xyz.getX(j),xyz.getZ(j))<.65
      const light=xyz.getY(j)>.71 ? 1.32 : inner ? .39 : .83
      tints.push(light,light,light)
    }
    ring.geometry.setAttribute('color',new T.Float32BufferAttribute(tints,3))
    ring.material=ring.material.clone()
    ring.material.vertexColors=true
  }
}
