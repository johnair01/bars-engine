'use strict'
const assert=require('node:assert/strict')
const {lab,save}=require('./face.cjs'),{solve}=require('./agent.cjs')
const job={...require('./AzureExample.json'),profileMode:'exact'}
const {mesh:m,report:r}=solve(job),p=m.p
assert.equal(m.palette,12)
assert.equal(lab.validPalette(13),13)
assert.equal(lab.validPalette(14),0)
assert.equal(p.mouthGap,0)
assert.equal(p.lowerInkSpan??0,0)
assert.equal(p.lashSolid,1)
assert.equal(p.lowerWidth,0)
for(const span of [.25,1]){
 const lined=lab.build({...p,lowerWidth:undefined,lowerFrom:undefined,lowerTo:undefined,lowerInkSpan:span},12)
 assert.equal(lined.p.lowerFrom,1-span)
 assert.equal(lined.p.lowerTo,1)
 let eyes=0
 m.objs.forEach((o,i)=>{
  const alt=lined.objs[i]
  if(!o.name.startsWith('Lashes'))return assert.deepEqual(o.v,alt.v)
  eyes++
  assert.ok(o.lashRows&&alt.lashRows&&!o.lashLower&&alt.lashLower)
  assert.ok(alt.f.length>o.f.length)
 })
 assert.equal(eyes,2)
}
assert.equal(p.nostrilShade||0,0)
assert.deepEqual(r.clamped,[])
assert.ok(r.after.frontRmsPx<.4&&r.after.jawRmsPx<.2&&r.after.profileRmsPx<3)
assert.ok(Math.abs(r.after.irisGapErrorPx)<2)
for(const l of Object.values(r.lines)){
 assert.equal(l.segments.length,6)
 for(const v of l.segments)assert.ok(v.rmsPx<.4)
}
assert.ok(r.profileArcs.lipRegistration.every(v=>v.outsideW<1e-8))
assert.ok(m.oralEdge.length===108)
const skin=m.objs[0]
for(let j=1;j<54;j++){
 const a=65-j,b=(65+j)%108
 assert.deepEqual(m.oralEdge[a],m.oralEdge[b])
 assert.notEqual(skin.lipStart+a,skin.lipStart+b)
}
const z=t=>m.a.rawZ(0,lab.ordinate(t,p))
let prev=z(.30)
for(let i=31;i<=159;i++){
 const d=z(i/100)
 assert.ok(d<prev+1e-7,'forehead reversal')
 prev=d
}
const base=lab.build({...p,irisGlow:0},12)
assert.deepEqual(base.objs.map(o=>o.v),m.objs.map(o=>o.v))
assert.deepEqual(JSON.parse(save.preset(m)).parameters,p)
console.log('Azure',r.after.frontRmsPx,r.after.profileRmsPx,r.warnings)


