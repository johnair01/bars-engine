'use strict'
const assert=require('node:assert/strict')
const {lab,save}=require('./face.cjs')
const {validate,solve}=require('./agent.cjs')
const j=require('./LinesExample.json')
const {mesh,report:r}=solve(j)
assert.deepEqual(r.warnings,[])
assert.equal(r.lines.eye.segments.length,6)
assert.equal(r.lines.mouth.segments.length,6)
assert.ok(mesh.p.mouthGap>mesh.p.mouth)
const close=(v,w)=>Math.abs(v-w)<1e-8
const triangle=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function quality(m){
 const g=m.objs[0],start=g.lipStart,end=start+108*17
 assert.deepEqual(m.oralEdge,m.objs[1].v.slice(0,108))
 for(const poly of g.f){
  if(!poly.some(i=>i>=start&&i<end))continue
  const v=poly.map(i=>g.v[i])
  for(let k=1;k<v.length-1;k++)assert.ok(triangle(v[0],v[k],v[k+1])>0,'flipped lip cell')
 }
 if(!m.p.mouthGap)for(let i=1;i<54;i++){
  const a=m.oralEdge[65-i],b=m.oralEdge[(65+i)%108]
  assert.notEqual(a,b)
  assert.ok(a.every((x,k)=>close(x,b[k])))
 }
}
quality(mesh)
assert.deepEqual(JSON.parse(save.preset(mesh)).parameters,lab.limit(mesh.p))
for(const v of Object.values(r.lines)){
 assert.ok(v.reverseMaxPx<1.25)
 assert.ok(v.segments.every(q=>q.rmsPx<.6))
}
const edit={...j,mouthControls:r.lines.mouth.controls,eyeControls:r.lines.eye.controls}
assert.deepEqual(solve(edit).mesh.oralEdge,mesh.oralEdge)
for(let k=0;k<6;k++){
 const job=structuredClone(edit)
 job.mouthControls[6+k][1]+=.8
 const changed=solve(job)
 assert.notDeepEqual(changed.report.lines.mouth.segments[k],r.lines.mouth.segments[k])
 assert.deepEqual(changed.report.lines.eye.actual,r.lines.eye.actual)
 job.eyeControls[6+k][1]+=1.5
 assert.ok(JSON.stringify(solve(job).report.lines.eye.actual)!==JSON.stringify(r.lines.eye.actual),'eye handle '+k)
}
for(const gap of [0,.012,.08,.17,.25,.34])quality(lab.build({...mesh.p,mouthGap:gap},0,mesh))
const closed=structuredClone(j)
closed.mouthPaths=closed.mouthPaths.slice(0,3).concat(closed.mouthPaths.slice(0,3))
const c=solve(closed).mesh
assert.equal(c.p.mouthGap,0);quality(c)
for(const bad of [a=>a.mouthPaths.pop(),a=>a.mouthPaths[0][0][0]++,a=>a.eyeControls=[],a=>a.frame.left=a.frame.right]){
 const v=structuredClone(j);bad(v);assert.throws(()=>validate(v))
}
const bad=structuredClone(edit)
bad.mouthControls[10][1]-=255
assert.throws(()=>solve(bad))
console.log({controls:12,upper:3,lower:3,separateContactPairs:53,eyeAndMouth:true})
