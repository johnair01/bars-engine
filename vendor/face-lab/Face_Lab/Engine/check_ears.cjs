'use strict'
const assert=require('node:assert/strict'),{lab,compile,save}=require('./face.cjs'),{solve,validate}=require('./agent.cjs')
const j=require('./EarExample.json'),a=solve(j),{mesh,report:r}=a,g=mesh.objs[0]
assert.equal(r.ear.weight,1)
assert.ok(r.ear.segments.every(q=>q.rmsPx<1.5))
assert.equal(g.ears[1].edge.length,36)
const e=solve({...j,earControls:r.ear.controls})
for(let i=0;i<36;i++)assert.ok(Math.hypot(...r.ear.rim[i].map((v,k)=>v-e.report.ear.rim[i][k]))<.00001)
const again=compile(JSON.parse(save.preset(mesh))).mesh
assert.deepEqual(again.objs[0].v,g.v)
assert.deepEqual(again.objs[0].f,g.f)
const b=solve({...j,parameters:{}})
assert.equal(b.report.ear.weight,1)
assert.ok(b.mesh.p.earLength>.5)
const hidden=solve({...j,earPaths:j.earPaths.map((q,i)=>i===0||i===5?null:q)})
assert.equal(hidden.report.ear.segments[0],null)
assert.throws(()=>validate({...j,earControls:[[0,1]]}))
assert.throws(()=>validate({...j,earView:'side'}))
assert.throws(()=>validate({...j,earPaths:j.earPaths.slice(1)}))
const changes=r.ear.controls.map(q=>q.slice());changes[7][1]-=5
const next=solve({...j,earControls:changes})
assert.ok(next.report.ear.rim[9][1]<r.ear.rim[9][1]-2)
const adj=new Map()
for(const f of g.f)for(let i=0;i<f.length;i++){
 const x=f[i],y=f[(i+1)%f.length],id=Math.min(x,y)*65536+Math.max(x,y)
 if(!adj.has(id))adj.set(id,[])
 adj.get(id).push(Math.sign(x-y))
}
for(const v of adj.values())assert.ok(v.length===1||v.length===2&&v[0]===-v[1])
for(const side of [-1,1]){
 const A=g.ears[side]
 for(let i=0;i<36;i++){
  const x=A.root[i],y=A.root[(i+1)%36]
  assert.equal(adj.get(Math.min(x,y)*65536+Math.max(x,y)).length,2)
  const [a,b,c]=g.v[A.edge[i]]
  assert.deepEqual(g.v[g.ears[-side].edge[i]],[-a,b,c])
 }
}
const v=g.v.slice(g.foreCount)
assert.ok(v.some(([x,y,z])=>Math.abs(x)<1e-9&&Math.abs(y+(1-mesh.p.jawRise)*mesh.p.height)<1e-6&&Math.abs(z+mesh.p.neckCut)<1e-6))
console.log('Six arcs, editable fit, partial observation, root continuity and symmetry OK',r.mesh)
// Thickness changes the shell only. Keep the six fitted curves and topology.
const variants=[.72,1.35].map(earThickness=>lab.build({...mesh.p,earThickness},12).objs[0])
for(const shape of variants){
 assert.deepEqual(shape.f,g.f)
 for(const side of [-1,1]){
  for(const id of g.ears[side].edge)assert.deepEqual(shape.v[id],g.v[id])
 }
}
const rim=g.ears[1].edge[10],back=rim-72
assert.ok(Math.hypot(...variants[0].v[back].map((v,k)=>v-variants[1].v[back][k]))>.006)
// Reproject into the side calibration, then invert through the agent.
const job=require('./GuidedExample.json'),S=require('./face.cjs').side.target(mesh.p,...job.profile)
const frame=lab.earFrame(mesh.p,mesh.a),zero=mesh.a.xyz(0,0)[2]
const controls=frame.ctrl.map(([u,v])=>{
 const [,y,z]=frame.project(u,v)
 return [job.profile[0][0]+(z-zero)*S.scale*S.direction,job.profile[0][1]-y*S.scale]
})
const recovered=require('./earFit.cjs').adjust({frame:j.frame,parameters:mesh.p,earView:'side',earControls:controls,profile:job.profile},{mesh,report:{warnings:[]}}).mesh
for(const k of lab.earKeys)assert.ok(Math.abs(mesh.p[k]-recovered.p[k])<.00001,k)



// The visible perimeter must be one continuous, open skin boundary.
// Check its actual face incidence, mirror symmetry and posterior sweep.
function checkMask(skin){
 const loop=skin.maskBoundary
 assert.equal(loop[0],loop.at(-1))
 assert.equal(new Set(loop).size,loop.length-1)
 const key=(a,b)=>Math.min(a,b)*65536+Math.max(a,b),edges=new Map()
 for(const f of skin.f)f.forEach((a,i)=>{
  const k=key(a,f[(i+1)%f.length])
  edges.set(k,(edges.get(k)||0)+1)
 })
 let y0=-Infinity,z0=Infinity
 for(let i=0;i<loop.length-1;i++){
  assert.equal(edges.get(key(loop[i],loop[i+1])),1)
  const [x,y,z]=skin.v[loop[i]],other=skin.v[loop.at(-i-1)]
  assert.ok(Math.hypot(x+other[0],y-other[1],z-other[2])<1e-6)
  if(i<loop.length/2&&y<=0){
   assert.ok(y>y0&&z<z0,'under-jaw boundary doubled back')
   y0=y;z0=z
  }
 }
}
checkMask(g)
for(const maskTop of [1.30,1.58])for(const maskBack of [1.14,1.31]){
 const skin=lab.build({...mesh.p,maskTop,maskBack},12).objs[0]
 assert.deepEqual(skin.f,g.f)
 checkMask(skin)
}
console.log('Open mask perimeter and parameter limits OK')


// Opposite chords of the inner bowl should pass in front of its center.
// Project along the local ear normal, so cant and jaw tilt do not bias it.
function bowlSag(skin){
 const start=skin.ears[1].edge[0]+9*36
 const C=skin.v[start+36],points=skin.v.slice(start,start+36)
 const diff=(a,b)=>a.map((x,i)=>x-b[i])
 const u=diff(points[12],points[30]),v=diff(points[3],points[21])
 const n=u.map((_,i)=>u[(i+1)%3]*v[(i+2)%3]-u[(i+2)%3]*v[(i+1)%3])
 const unit=n.map(x=>x*Math.sign(n[0])/Math.hypot(...n))
 const h=p=>diff(p,C).reduce((s,x,k)=>s+x*unit[k],0)
 return Array.from({length:18},(_,k)=>(h(points[k])+h(points[k+18]))*.5)
}

for(const skin of [g,...variants,lab.build({ears:1}).objs[0]]){
 assert.ok(bowlSag(skin).every(value=>value>0),'Raised ear center')
}
console.log('Recessed ear center OK')

// Compare the normals one loop before and after the medial fitting line.
function medialAngles(skin,indices=[31,32,33,34,35,0,1]){
 const {norm}=require('./paint.js')(()=>{}).prepare(skin)
 const angle=(i,j)=>{
  let dot=0
  for(let d=0;d<3;d++)dot+=norm[i*3+d]*norm[j*3+d]
  return Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI
 }
 return indices.map(i=>{
  const k=skin.ears[1].edge[i]
  return angle(k-36,k+36)
 })
}

assert.ok(Math.max(...medialAngles(lab.build({ears:1}).objs[0]))<4)
assert.ok(Math.max(...medialAngles(g))<10)
console.log('Cheek to ear transition OK')

// Upper and lower transitions immediately outside the medial span.
const ends=[29,30,31,2,3,4]
for(const skin of [lab.build({ears:1}).objs[0],g]){
 assert.ok(Math.max(...medialAngles(skin,ends))<20,'Abrupt ear attachment')
}

// Hidden ears use a single nearest compatible preset across both entry points.
{
 const simple={format:'face-landmarks/v1',points:require('./FrontExample.json').points}
 const job=solve(simple),match=job.report.auricle,library=require('./library.json')
 assert.equal(match.source,'preset')
 assert.equal(match.fields.length,8)
 assert.equal(job.mesh.p.earPoint,0)
 for(const k of match.fields)assert.equal(job.mesh.p[k],library.earPresets[match.presetId-1][k])
 assert.deepEqual(compile(simple).mesh.p,job.mesh.p)
 const occluded=solve({...simple,earPaths:Array(6).fill(null)})
 assert.deepEqual(occluded.mesh.p,job.mesh.p)
 assert.ok(!occluded.report.ear)
 const fixed=solve({...simple,parameters:{earLength:.34,earPoint:1,neckCut:.71}})
 assert.equal(fixed.mesh.p.earLength,.34)
 assert.equal(fixed.mesh.p.neckCut,.71)
 assert.equal(library.earPresets[fixed.report.auricle.presetId-1].earPoint,1)
 assert.ok(!solve({...simple,parameters:{ears:0}}).mesh.p.ears)
 assert.equal(r.auricle.source,'curves')
 const {priorDepth}=require('./face.cjs')
 library.earPresets.forEach((v,i)=>{
  assert.equal(priorDepth.presetEar(library.faces[i].p).report.presetId,i+1)
 })
 console.log('Hidden ear presets OK')
}

// Measure the jaw at the actual lobe ordinate, including the six presets
// without a visible traced ear. An anchor on the cheek is too far forward.
{
 const library=require('./library.json')
 for(const [i,row] of library.faces.entries()){
  for(const [key,value] of Object.entries(library.earPresets[i]))assert.equal(row.p[key],value)
  const {priorDepth}=require('./face.cjs')
  const base=lab.limit(row.p)
  const long=priorDepth.anchorEar({...base,earPoint:1,earTilt:.04,earReach:.65,earLength:.74,earHeight:.48,earY:-.11},base)
  assert.ok(Math.abs(priorDepth.jawEnd(lab.limit(long))-priorDepth.jawEnd(base))<1e-5)
  checkLobe(lab.build(long).objs[0])
  const skin=lab.build(row.p).objs[0]
  checkLobe(skin)
  const end=skin.ears[1].edge.map(k=>skin.v[k]).reduce((a,b)=>a[1]<b[1]?a:b)
  const j=skin.outline.findIndex(q=>q[1]>=end[1])
  assert.ok(j>0)
  const [,y,z]=skin.outline[j], [,h,d]=skin.outline[j-1]
  assert.ok(Math.abs(z+(end[1]-y)*(z-d)/(y-h)-end[2])<.002,'Jaw alignment '+i)
 }
 const pair=require('./GuidedExample.json')
 const S=require('./face.cjs').side,ear=require('./earFit.cjs')
 assert.throws(()=>validate({...pair,earPlacement:'side'}))
 assert.throws(()=>validate({...pair,earPlacement:'auto'}))
 const m=lab.build({...mesh.p,ears:1})
 for(const mirror of [1,-1]){
  const profile=pair.profile.map(([x,y])=>[mirror*x,y])
  const scale=S.target(m.p,...profile).scale
  const mark=d=>[profile[0][0]-mirror*(d+m.a.xyz(0,0)[2])*scale,profile[0][1]]
  const q={profile,format:'face-pair/v1',earSide:{root:mark(1.26)}}
  const result={mesh:m,report:{warnings:[]}}
  ear.validate(q);ear.place(q,result)
  assert.equal(result.mesh,m)
  assert.equal(result.report.earSide,undefined)
  q.earPlacement='side'
  ear.validate(q);ear.place(q,result)
  assert.ok(Math.abs(result.report.earSide.points.root.dx)<1e-5)
  assert.ok(result.mesh.p.earBase>1.21)
 }
 assert.throws(()=>validate({...pair,earSide:{root:[0]}}))
 console.log('Jaw alignment and mirrored ear anchors OK')
}

// Opposite corners of a lobe quad must agree on the facing direction.
function checkLobe(skin){
 checkJawArc(skin)
 const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u]
 const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
 const {v}=skin
 for(const f of skin.f){
  if(f.length!==4||!f.every(k=>Math.abs(v[k][0])>.4&&v[k][1]<-.1&&v[k][2]<-.71))continue
  const e=f.map((a,i)=>v[a].map((x,j)=>x-v[f[(i+1)%4]][j]))
  const n=e.map((d,i)=>cross(d,e[(i+1)%4]))
  assert.ok(dot(n[0],n[2])>0&&dot(n[1],n[3])>0,'Twisted lobe or jaw quad')
 }
}
{
 const q={ears:1,earTrace:1,earY:-.106,earHeight:.60,earBase:1.39,earSweep:-.24,earReach:.83,earLength:.21,neckCut:.83,height:1.34}
 const uv=[.033,.095,.493,.492,1.138,.229,.621,-.177,.111,-.506,.044,-.305,-.126,.33,1.207,.533,1.122,-.021,.231,-.328,.071,-.502,.001,-.112]
 lab.earKeys.forEach((name,i)=>q[name]=uv[i])
 checkLobe(lab.build(q).objs[0])
 console.log('Lower ear and jaw winding OK')
}

// Rows below the ear transition must bow outward up to the rear cut.
// A reversal in this section casts a long diagonal groove on the jaw.
function checkJawArc(skin){
 const columns=18
 for(let j=6;j<=26;j++){
  const start=skin.foreFaces+j*columns
  const band=skin.f.slice(start,start+columns)
  const points=[skin.v[band[0][3]],...band.map(face=>skin.v[face[2]])]
  const back=points[columns]
  for(let k=0;k<columns-1;k++){
   const a=points[k]
   for(let i=k+1;i<columns;i++){
    const q=points[i],t=(q[2]-a[2])/(back[2]-a[2])
    assert.ok((1-t)*a[0]+t*back[0]-q[0]<.001,'Hollow on the cheek to jaw transition, row '+j)
   }
  }
 }
}
