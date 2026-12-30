'use strict'
const assert=require('node:assert/strict')
const {fit,bodyFit,connect}=require('./fit.cjs')
const low=fit({format:'face-lab/v1',parameters:{}},'low')
const cage=p=>connect(bodyFit.fit(low,p,'low'))
const cases=[...bodyFit.examples,{arm:1.5,leg:1.5},{arm:.64,leg:.65},
 {pelvis:.8,legWidth:1.29,shoulder:.8,rib:1.23,waist:.74,neck:.73,torso:.79,breast:2.5},
 {frame:.74,leg:.65,arm:.64,foot:1.35,hand:1.35,waist:1.33,rib:.8,pelvis:.8}]
for(const [k,p] of cases.entries()){
 const a=cage(p),b=connect(bodyFit.fit(low,{...p,heightCm:165}))
 assert.equal(b.f.length,a.f.length*4)
 const y=b.positions.map(q=>q[1])
 assert(Math.abs(Math.min(...y))<1e-9&&Math.abs(Math.max(...y)-1.65)<1e-9)
 for(const m of [a,b]){
  const counts=new Map(),n=m.v.length
  for(const face of m.f){
   assert.equal(new Set(face).size,4)
   face.forEach((i,j)=>{
    assert(m.positions[i].every(Number.isFinite))
    const b=face[(j+1)%4],id=Math.min(i,b)*n+Math.max(i,b)
    counts.set(id,(counts.get(id)||0)+1)
   })
  }
  const edges=q=>[...q.values()].filter(n=>n===1).length
  assert.equal(edges(counts),edgesOfHead(m.head)-m.neck.length)
  assert([...counts.values()].every(c=>c===1||c===2))
  m.headIndex.forEach((i,j)=>assert.deepEqual(m.positions[i],m.head.positions[j]))
  if(k===4||k===5)assert(m.loops.arm>0&&m.loops.leg>0)
 }
}
function edgesOfHead(head){
 const active=new Set(),n=head.v.length
 for(const face of head.f)face.forEach((i,j)=>{
  const b=face[(j+1)%4],id=Math.min(i,b)*n+Math.max(i,b)
  if(!active.delete(id))active.add(id)
 })
 return active.size
}
const shallow=cage({breast:0}),full=cage({breast:2.5}),wide=cage({rib:1.23,breast:0})
const at=i=>Math.hypot(...shallow.v[i].map((x,k)=>x-full.v[i][k]))
assert(at(1425)>.4)
// Keep the back fixed and allow submillimetre blending at the side.
assert(at(1327)<1e-9)
assert(at(541)*full.scale<.00025)
assert(wide.positions[541][0]-shallow.positions[541][0]>.01)
// The rib control still moves the sternum. Volume must not do so, even
// through the edge and vertex averaging of the subdivided surface.
assert(wide.positions[1304][2]-shallow.positions[1304][2]>.01)
// Compare added depth and outward travel against each cage's own
// zero-volume surface. Test both stages, including very different frames.
const excursions=new Map()
for(const stage of ['low','final'])for(const rib of [.55,.8,1,1.25,1.65]){
 const mesh=breast=>connect(bodyFit.fit(low,{rib,breast},stage))
 const ref=mesh(0)
 // A parent corner is the first corner of its corresponding child quad.
 const id=i=>{
  if(stage==='low')return i
  const face=shallow.f.findIndex(f=>f.includes(i))
  return ref.f[face*4+shallow.f[face].indexOf(i)][0]
 }
 const strip=ref.positions.map((_,i)=>i).filter(i=>{
  const [x,y,z]=ref.positions[i]
  return Math.abs(x)<1e-8 && y>1.24 && y<1.45 && z>.02
 })
 assert(strip.length>=(stage==='low'?8:16))
 for(const breast of [.4,1,2,3.5]){
  const next=mesh(breast)
  assert(!next.head.adjusted)
  const key=stage+' '+breast
  const delta=(i,k)=>next.positions[id(i)][k]-ref.positions[id(i)][k]
  const motion=[delta(1425,2),delta(1419,0)]
  const expected=excursions.get(key)||motion
  excursions.set(key,expected)
  assert(motion.every((x,k)=>Math.abs(x-expected[k])<.00025),'Cage scaling changed added volume at '+rib+' '+key)
  // Subdivision blends a small part of the transition into its neighbours.
  assert(Math.abs(delta(1327,2))<1e-6 && Math.abs(delta(541,0))<.00025)
  assert(next.positions[id(1429)][0]>0)
  if(rib<=.8 && breast>=2)assert(delta(1419,0)>.035)
  for(const i of strip)assert(Math.abs(next.positions[i][2]-ref.positions[i][2])<1e-9)
 }
}
assert.throws(()=>bodyFit.normalize({arm:'long'}))
// Probe one control ring per segment. Wrist and ankle edits stop short
// of the fingers and toes. The seam belongs to both exported meshes.
const sites={neckWidth:low.neck[3],upperArmWidth:602,forearmWidth:650,wristWidth:682,
 thighWidth:16,kneeWidth:40,shinWidth:64,ankleWidth:395}
const base=cage({}),extreme=axis=>Object.fromEntries(bodyFit.fields.slice(1).map(row=>[row[0],row[axis]]))
// Default, explicit neutral and restored presets all use the shaped cage.
assert.deepEqual(base.positions,connect(low).positions)
assert.deepEqual(cage({breast:1,glutes:1}).positions,base.positions)
assert(base.positions[1425][1]<1.324 && base.positions[1425][0]<.051)
// Inner rails close without crossing, the outside widens and the bottom
// rounds up on both sides. The side apex stays above the lower turn.
let prior=base.positions
for(const breast of [1.5,2,2.5,3,3.5]){
 const next=cage({breast}),v=next.positions
 assert(!next.head.adjusted)
 assert(v[1429][0]>0 && v[1429][0]<prior[1429][0])
 assert(v[1419][0]>prior[1419][0])
 assert(v[1411][1]<Math.min(v[1391][1],v[1366][1]))
 assert(v[1423][1]>1.305 && v[1423][2]>v[1349][2])
 prior=v
}
const smallSeat=cage({glutes:0}),largeSeat=cage({glutes:2.5})
assert(!smallSeat.head.adjusted&&!largeSeat.head.adjusted)
assert(smallSeat.positions[1460][2]>base.positions[1460][2]+.03)
assert(largeSeat.positions[1460][2]<base.positions[1460][2]-.05)
assert(Math.abs(largeSeat.positions[483][0]-smallSeat.positions[483][0])<.002)
// Three blending passes can reach the thigh. Keep its axis and limit drift to 0.01 mm.
assert.equal(smallSeat.positions[16][0],largeSeat.positions[16][0])
assert(Math.hypot(...smallSeat.positions[16].map((q,k)=>q-largeSeat.positions[16][k]))<1e-5)
for(const i of [541,1425])assert.deepEqual(smallSeat.positions[i],largeSeat.positions[i])
assert.deepEqual(shallow.positions[1460],full.positions[1460])
for(const [key,id] of Object.entries(sites)){
 const a=cage({[key]:extreme(2)[key]}),b=cage({[key]:extreme(3)[key]})
 const index=key==='neckWidth'?base.headIndex[id]:id
 assert(!a.head.adjusted&&!b.head.adjusted,key)
 assert(Math.hypot(...a.v[index].map((x,k)=>x-b.v[index][k]))>.1,key)
 for(const k of [96,738])assert.deepEqual(a.v[k],b.v[k])
}
// The ranges describe slider travel, including when parameters come from JSON.
for(const [key,,min,max] of bodyFit.fields){
 for(const value of [min/2,max*1.4]){
  assert.equal(bodyFit.normalize({[key]:value})[key],value)
 }
 assert.throws(()=>bodyFit.normalize({[key]:-1}))
 if(min>0 && key!=='heightCm')assert.throws(()=>bodyFit.normalize({[key]:0}))
}
assert.equal(bodyFit.normalize({heightCm:0}).heightCm,0)
for(const [key,value] of Object.entries({arm:3.05,leg:3.6,waist:.45,breast:4.25})){
 const m=cage({[key]:value})
 assert.equal(m.head.bodyParams[key],value)
 assert(m.positions.every(v=>v.every(Number.isFinite)))
 const [,,min,max]=bodyFit.fields.find(row=>row[0]===key)
 const endpoint=cage({[key]:value<min?min:max})
 assert.notDeepEqual(m.positions,endpoint.positions)
}
for(const heightCm of [35,50,320,380]){
 const ys=cage({heightCm}).positions.map(q=>q[1])
 assert(Math.abs(Math.max(...ys)-Math.min(...ys)-heightCm*.01)<1e-9)
}
console.log('Body checks passed',cases.length)
