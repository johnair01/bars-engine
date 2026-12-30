'use strict'
const assert=require('node:assert/strict')
const {contract,validate,solve}=require('./agent.cjs')
const j={...require('./PairExample.json'),profileMode:'exact'}
const copy=()=>structuredClone(j)
for(const fn of [a=>a.silhouette.reverse(),a=>delete a.points.nose,a=>a.parameters.pupilWidth=0,a=>a.eyelids.pop(),a=>a.upperProfile='hair',a=>a.unknown=2,a=>a.profileArcs.bridge[0].reverse(),a=>a.profileArcs.lowerLip[0][1]++]){
 const a=copy();fn(a);assert.throws(()=>validate(a))
}
assert.equal(contract.defaults.nostrilShade,0)
const {mesh,report:r}=solve(j)
assert.ok(r.after.profileRmsPx<r.before.profileRmsPx&&r.after.profileRmsPx<3)
assert.ok(r.after.frontRmsPx<1.2&&r.after.jawRmsPx<1.5)
assert.deepEqual(r.warnings,['worse_frontRmsPx','corner_depth_limited','check_lip_corner'])
for(const [k,v] of Object.entries(r.profileArcs.after)){
 assert.ok(v.maxPx<.55&&v.rmsPx<r.profileArcs.before[k].rmsPx,k)
}
assert.ok(r.profileArcs.seamPx.after<r.profileArcs.seamPx.requested)
assert.ok(r.cheekCheck.limited&&r.cheekCheck.maxSag<.001)
assert.equal(r.upperProfile.hiddenFore,1)
assert.equal(r.upperProfile.hiddenRoot,1)
assert.ok(r.upperProfile.excluded>0&&r.profileArcs.after.bridge.dxPx[0]===null)
const observed=solve({...copy(),upperProfile:'observed'})
assert.ok(!observed.mesh.p.hiddenRoot&&!observed.mesh.p.hiddenFore)
assert.equal(observed.report.upperProfile.excluded,0)
for(const y of [-.26,-.33,-.48,-.66])assert.equal(mesh.a.rawZ(0,y),observed.mesh.a.rawZ(0,y))
const {lab}=require('./face.cjs')
const {cheekCheck}=require('./agent.cjs')
const lib=require('./library.json')
let tested=0
for(const row of lib.faces){
 const p=lab.limit({...row.p,mouthGap:0,cheekPad:.57,cornerDepth:.055})
 const b=lab.surface(p),f=lab.surface({...p,cornerDepth:0})
 assert.equal(p.cornerDepth,lab.cornerLimit(p))
 const hidden=lab.surface(lab.limit({...p,hiddenFore:1,hiddenRoot:1}))
 const z=y=>hidden.rawZ(0,y)
 for(let y=.151;y<.69;y+=.005)assert.ok(z(y)>z(y-.005),'brow to root '+y)
 for(let y=.695;y<.88;y+=.005)assert.ok(z(y)<z(y-.005),'crest '+y)
 for(let y=.14;y>-.52*p.height*p.noseAt+.05;y-=.005)assert.ok(z(y)>z(y+.005),'root to nose '+y)
 for(const y of [-p.height*p.noseAt,-p.height*p.mouthAt])assert.equal(z(y),b.rawZ(0,y))
 const check=cheekCheck({p,a:b})
 assert.ok(Number.isFinite(check.maxSag)&&check.maxSag<.009,JSON.stringify(check))
 for(const s of check.sections){
  const d=s.dy-p.height*p.mouthAt+p.smile
  assert.equal(f.rawZ(0,d),b.rawZ(0,d))
  for(const x of [0.5,1,1.5,2,2.75,3,3.7,4].map(t=>t*p.mouth*.5)){
   if(x>=lab.width(d/p.height,p))continue
   const delta=f.rawZ(x,d)-b.rawZ(x,d)
   assert.ok(delta>=-1e-10&&delta<=1.14*p.cornerDepth+1e-10)
   if(x>=p.mouth*.5+3.35*Math.min(.115,.39*p.mouth))assert.ok(Math.abs(delta)<1e-9)
  }
 }
 tested++
}
assert.equal(tested,12)
const simple=copy()
delete simple.profileArcs;delete simple.lipCorner;simple.estimated=[];assert.ok(!solve(simple).mesh.p.hiddenRoot)
assert.ok(solve(simple).report.after.frontRmsPx<.5)
const partial=copy()
delete partial.lipCorner;partial.profileArcs={underside:partial.profileArcs.underside}
assert.ok(solve(partial).report.profileArcs.after.underside.rmsPx<.4)
const left=copy()
for(const pt of [...left.profile,...left.silhouette,...Object.values(left.profileArcs).flat(),left.lipCorner])pt[0]=2000-pt[0]
const mirror=solve(left)
assert.ok(Math.abs(mirror.report.after.profileRmsPx-r.after.profileRmsPx)<1e-5)
const locked=copy()
locked.lock=['lipSet','chinSet'];locked.parameters.lipSet=.02
assert.equal(solve(locked).mesh.p.lipSet,.02)
assert.equal(mesh.p.pupilWidth,j.parameters.pupilWidth)
console.log(JSON.stringify({ok:true,mirror:true,lock:true,cheekProfiles:tested,upperProfiles:tested,invalidInputs:8,profileError:r.after.profileRmsPx}))
