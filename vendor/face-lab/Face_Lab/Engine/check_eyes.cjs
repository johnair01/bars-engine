'use strict'
// Offline regression test. No source meshes, artwork or external modules.
const assert=require('node:assert/strict')
const {lab,save,compile}=require('./face.cjs')
const {ink,faces}=require('./library.json')
const cases=[]
const add=(id,p)=>cases.push({id,p})
function checkSurface(m){
 let n=0
 for(const g of m.objs){
  for(const v of g.v)if(!v.every(Number.isFinite))throw new Error(g.name+' contains a non-finite coordinate')
  if(g.group==='white'){
   const rim=m.rims[g.side<0?0:1]
   assert.equal(rim.length,84)
   for(let i=0;i<84;i++)for(let k=0;k<3;k++)assert.equal(g.v[i][k],rim[i][k])
   continue
  }
  for(const [fi,face] of g.f.entries()){
   const count=face.length
   for(let i=0;i<(count===3?1:count);i++){
    const a=g.v[face[i]],b=g.v[face[(i+1)%count]],c=g.v[face[(i+2)%count]]
    const s=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
    // Ears, the jaw underside and oral walls wrap in depth. Test the cross
    // product in space. A dedicated BVH test covers mutual intersections.
    if((g.ears&&fi>=g.foreFaces)||g.group==='lip'||g.lashRows||g.presetId){
     const x=(b[1]-a[1])*(c[2]-a[2])-(b[2]-a[2])*(c[1]-a[1])
     const y=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])
     assert(Math.hypot(x,y,s)>1e-13,g.name+' has a degenerate triangle')
     continue
    }
    if(!(fi>=g.foreFaces?s<0:s>0))throw new Error(g.name+' contains a fold in front view')
   }
   n++
  }
 }
 return n
}
function main(full,mixed=false){
 for(const [i,v] of ink.entries())add('eye'+i,v.p)
 for(const f of faces)add('face'+f.label,f.p)
 add('landmarks',compile(require('./SixArcs.json')).mesh.p)
 if(full){
  for(const f of faces){
   const p=lab.limit(f.p)
   add('eyeOnly'+f.label,Object.fromEntries(lab.eyeKeys.map(k=>[k,p[k]])))
   for(const [i,u] of ink.entries()){
    const name=f.label+'/'+i
    const combined=lab.eyeStyle(p,u.p)
    add('style'+name,combined)
    add('fit'+name,lab.eyeStyle(p,u.p,true))
    for(const w of lab.bounds.eyeW)add('scale'+name+'/'+w,lab.resizeEyes(combined,w).p)
   }
  }
  for(const [i,f] of ink.entries())for(const w of [.24,.344,.373,.49,.50,.599,.637,.68,.752]){
   const p=lab.resizeEyes(f.p,w).p
   for(const k of ['eyeH','irisW','slant','corner'])assert(Math.abs(p[k]/p.eyeW-f.p[k]/f.p.eyeW)<1e-5)
   add('width'+i+'/'+w,p)
  }
 }
 let transferPixels=0
 if(mixed){
  cases.length=0
  const models=[lab.base,...ink.map(k=>lab.limit(k.p)),...faces.map(k=>lab.limit(k.p))]
  const start=lab.editorBase(lab.base)
  add('editable',start)
  const s=lab.lids(lab.base),e=lab.lids(start)
  for(let i=0;i<=252;i++)for(const side of [1,-1]){
   const q=Math.cos(i*Math.PI/252)
   transferPixels=Math.max(transferPixels,500*Math.abs(s.rim(q,side,0)[1]-e.rim(q,side,0)[1])/lab.base.eyeW)
  }
  assert(transferPixels<=.31)
  for(let i=0;i<models.length;i++)for(let j=i+1;j<models.length;j++){
   const b=models[j],a=j>=6&&i>0&&i<6?lab.eyeStyle(b,ink[i-1].p):models[i]
   assert.deepEqual(lab.blendForm(a,b,0),lab.limit(a))
   assert.deepEqual(lab.blendForm(a,b,1),lab.limit(b))
   for(const t of i<6&&j<6?[.1,.2,.3,.4,.5,.6,.7,.8,.9]:[.25,.5,.75]){
    const shape=lab.blendForm(a,b,t),reverse=lab.blendForm(b,a,1-t)
    for(const k of Object.keys(shape))assert(Math.abs(shape[k]-reverse[k])<1e-8)
    add('blend'+i+'/'+j+'/'+t,shape)
   }
  }
 }
 const steps=full?[0,.12,.25,.39,.5,.62,.75,.86,.918,.95,.98]:[0,.5,.98]
 let poses=0,inspected=0
 const withoutLashes=[0,1].map(ears=>save.counts({objs:lab.build({ears}).objs.filter(o=>!o.name.startsWith('Lashes'))}))
 for(const {id,p} of cases){
  try{
   const limited=lab.limit(p)
   const twice=lab.limit(limited)
   for(const k of Object.keys(lab.base))assert(Math.abs(limited[k]-twice[k])<1e-6)
   let topology
   for(const blink of steps){
    const m=lab.build({...p,blink})
    assert.equal(m.p.lashSolid,1)
    {
     // A closed cross-section can be edge-on. Check spatial area above
     // and preserve each style's exact connectivity through a blink.
     const fixed=m.objs.filter(o=>!(o.lashRows||o.presetId))
     assert.deepEqual(save.counts({objs:fixed}),withoutLashes[m.p.ears||0])
     const current=m.objs.filter(o=>(o.lashRows||o.presetId)).map(o=>o.f)
     assert.equal(current.length,2)
     if(topology)assert.deepEqual(current,topology)
     topology=current
    }
    const {rim}=m.a
    assert(Math.abs(rim(0,1)[1]-rim(0,-1)[1]-(1-blink)*m.p.eyeH)<1e-7)
    inspected+=checkSurface(m)
    poses++
   }
  }catch(err){console.error('Case',id);throw err}
 }
 console.log(JSON.stringify({...(mixed?{ellipse_transfer_pixels_at_500:transferPixels}:{}),controls:Object.keys(lab.base).length,styles:ink.length,ratios:faces.length,cases:cases.length,poses,checked_front_polygons:inspected,mesh:save.counts(lab.build())}))
}
if(require.main===module)main(process.argv.includes('--full'),process.argv.includes('--blend'))
module.exports={checkSurface}
