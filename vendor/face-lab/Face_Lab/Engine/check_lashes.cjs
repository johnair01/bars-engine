'use strict'
const assert=require('node:assert/strict')
const {lab,save,compile,fit}=require('./face.cjs'),{solve,validate}=require('./agent.cjs')
const {faces,lashPresets}=require('./library.json')
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,[a,b].join(' / '))
const list=m=>m.objs.filter(o=>o.lashRows)
function verifySection(o){
 const [A,B,K]=o.lashCorner[0]
 assert.equal(A,o.lashRows[46][0]);assert.equal(B,o.lashRows[62][0])
 const faces=o.f.slice(0,o.lashShellCount)
 assert.ok(faces.filter(f=>f.includes(K)).length>=4)
 const edges=new Map()
 for(const face of faces){
  for(const [i,x] of face.entries()){
   const y=face[(i+1)%face.length],k=Math.min(x,y)*50000+Math.max(x,y)
   if(!edges.has(k))edges.set(k,[])
   edges.get(k).push(Math.sign(x-y))
  }
 }
 for(const v of edges.values())assert.ok(v.length===2&&v[0]===-v[1])
 assert.equal(new Set(faces.flat()).size-edges.size+faces.length,2)
 assert.equal(o.lashRows[0].length,1)
 assert.equal(o.lashRows.at(-1).length,1)
 assert.equal(K,o.lashRows[54][1])
 assert.ok(o.lashUpper.size>=64)
 for(const {rings,end,kind} of o.branches){
  assert.ok(o.v[end].every(Number.isFinite))
  if(kind==='skin')continue
  const root=rings[0]
  for(const [i,x] of root.entries()){
   const y=root[(i+1)%root.length]
   assert.equal(faces.filter(f=>f.includes(x)&&f.includes(y)).length,2)
  }
 }
 if(o.lashLower){
  assert.equal(o.lashCorner.at(-1),o.lashLower[0])
  assert.equal(o.lashLower.at(-1).length,1)
  for(const row of o.lashLower.slice(1,-1)){
   const [a,b,c]=row.map(i=>o.v[i])
   assert.ok(a[1]>c[1]&&c[1]>b[1]&&c[2]>a[2])
  }
 }else assert.equal(o.lashCorner.at(-1).length,1)
 for(const [axis,rows] of [o.lashCorner,o.lashRows].entries()){
  let prior=Infinity
  for(const row of rows.slice(1,-1)){
   assert.equal(row.length,3)
   const [a,b,c]=(axis?[row[0],row[2],row[1]]:row).map(i=>o.v[i])
   if(axis){close(a[0],b[0]);close(a[0],c[0])}
   const width=b[axis]-a[axis],t=(c[axis]-a[axis])/width
   assert.ok(t>0&&t<1)
   if(!axis)close(a[1]+t*(b[1]-a[1]),c[1])
   const depth=c[2]-(a[2]+(b[2]-a[2])*t)
   assert.ok(depth>0)
   if(!axis){
    const area=Math.abs(width)*depth/2
    assert.ok(area>0&&area<prior,JSON.stringify([area,prior]))
    prior=area
   }
  }
 }
}

const middle=[],projection=[],wing=[]
for(const [idx,f] of faces.entries()){
 const seed=lashPresets[idx],m=lab.build({...f.p,lashPreset:0},12),[l,r]=list(m),E=m.p.eyeW
 assert.equal(r.lashRows.length,65)
 const ring=r.lashRows
 assert.ok(r.lashLower)
 verifySection(r);verifySection(l)
 const active=Array.from({length:9},(_,i)=>i).filter(i=>Math.hypot(m.p['tuft'+i+'X'],m.p['tuft'+i+'Y'])>0)
 if(m.p.lashFork>0)active.push(9)
 assert.deepEqual(r.branches.map(b=>b.index).sort((a,b)=>a-b),active)
 assert.ok(r.branches.every(b=>b.kind!=='skin'))
 for(let i=0;i<r.lashShellCount;i++)assert.deepEqual(l.f[i],[r.f[i][0],...r.f[i].slice(1).reverse()])
 for(const [k,row] of [18,30,42].entries()){
  const [bottom,peak,top]=ring[row].map(v=>r.v[v])
  const depth=(peak[2]-m.a.at(...m.a.rim(k*.5-.5,1)))/E
  close((top[1]-bottom[1])/E,seed['lashT'+25*(k+1)])
  const dy=top[1]-bottom[1],dz=top[2]-bottom[2]
  const h=(dy*(peak[2]-bottom[2])-dz*(peak[1]-bottom[1]))/Math.hypot(dy,dz)/E
  assert.ok(h>0&&h<=seed['lashH'+25*(k+1)]+.0001&&h<.125)
  assert.ok(Math.abs(h-seed['lashH'+25*(k+1)])<.012)
  for(const row of ring.slice(1,-1)){
   const [a,b,c]=row.map(i=>r.v[i]),y=c[1]-a[1],z=c[2]-a[2]
   assert.ok((y*(b[2]-a[2])-z*(b[1]-a[1]))/Math.hypot(y,z)/E<.13)
  }
  if(k===1){middle.push((top[1]-bottom[1])/E);projection.push(depth)}
 }
 wing.push((r.v[ring.at(-1)[0]][0]-m.a.rim(1,1)[0])/E)
 close(wing.at(-1),seed.lashTail)
 for(const [i,[x,y,z]] of r.v.entries()){
  assert.ok([x,y,z].every(Number.isFinite));assert.deepEqual(l.v[i],[-x,y,z])
 }
 for(const blink of [.4,.98,1]){
  const next=list(lab.build({...f.p,lashPreset:0,blink},12))[1]
  verifySection(next);assert.deepEqual(next.f,r.f);assert.ok(next.v.flat().every(Number.isFinite))
 }
 assert.deepEqual(list(compile(JSON.parse(save.preset(m))).mesh)[1].v,r.v)
}
const simple={format:'face-landmarks/v1',points:require('./FrontExample.json').points}
const test=solve(simple),report=test.report.lashes,frame=fit.transform(simple.points)
const upper=report.stations.map(v=>v.upper.slice());upper[1][1]-=1
const m=test.mesh,prof=lab.lashProfile(m.p,m.a),b=prof.at(.57)
const target=frame.map([b.x+.07*m.p.eyeW,b.y+.71*b.h+.121*m.p.eyeW])
const lashGuide={upper,tip:report.tip,depth:[null,.215,null],tufts:[{index:0,u:.57,tip:target,width:.051,bend:-.009}]}
const fitted=solve({...simple,lashGuide}),shape=fitted.report.lashes
for(const v of shape.stations)close(v.errorPx,0)
close(shape.tipErrorPx,0);close(shape.tufts[0].errorPx,0);close(shape.stations[1].depth,.215)
const thin=solve({...simple,lashGuide:{thickness:[null,.062,null]}})
close(thin.report.lashes.stations[1].thickness,.062)
assert.throws(()=>validate({...simple,lashGuide:{thickness:[null,-1,null]}}))
const locked=solve({...simple,parameters:{lashD50:.192},lock:['lashD50'],lashGuide})
close(locked.mesh.p.lashD50,.192)
const bare=solve({...simple,parameters:{lowerInkSpan:0}})
assert.equal(bare.mesh.p.lowerWidth,0)
const unlined=list(bare.mesh)[1];assert.ok(!unlined.lashLower);verifySection(unlined)
assert.equal(lab.details.lashSolid,1)
for(const parameters of [{},{lashSolid:0},{lashSolid:0,lashWrap:.1},{lashFan:1},{lashPreset:4,lashSolid:0}]){
 const job={...simple,parameters}
 validate(job)
 for(const m of [lab.build(parameters),solve(job).mesh,compile(job).mesh,compile({format:'face-lab/v1',parameters}).mesh]){
  assert.equal(m.p.lashSolid,1)
  const lashes=m.objs.filter(o=>o.lashRows||o.presetId)
  assert.equal(lashes.length,2)
  assert.ok(lashes.every(o=>parameters.lashPreset?o.presetId===4:o.lashRows&&o.lashCorner))
  assert.equal(JSON.parse(save.preset(m)).parameters.lashSolid,1)
 }
}
assert.throws(()=>validate({...simple,lashGuide:{upper:[[0,1]]}}))
assert.throws(()=>validate({...simple,lashGuide:{tufts:[{index:9,tip:[0,1]}]}}))
assert.throws(()=>validate({...simple,lashGuide:{extra:123}}))
const med=a=>{a.sort((a,b)=>a-b);return (a[5]+a[6])*50}
console.log('12 presets, triangular upper and corner shells, mirrors, blink, round trips, pixel fit, locks OK', [middle,projection,wing].map(med))


// Identity, topology, and uniform frontal scale of the preset meshes. Depth tracks skin curvature.
const expected=[[662,606],[494,450],[642,620],[2644,1208],[440,478],[846,762],[908,396],[356,414],[380,424],[700,858],[558,496],[688,826]]
const paired=m=>m.objs.filter(o=>o.presetId)
for(const [idx,f] of faces.entries()){
 const id=idx+1,m=lab.build(f.p,12),pair=paired(m)
 assert.equal(pair.length,2)
 assert.deepEqual(['v','f'].map(k=>pair[0][k].length+pair[1][k].length),expected[idx])
 const restored=paired(compile(JSON.parse(save.preset(m))).mesh)
 for(const [i,g] of pair.entries()){
  assert.equal(g.presetId,id)
  assert.deepEqual(g.v,restored[i].v)
  assert.deepEqual(g.f,restored[i].f)
  assert.ok(g.f.every(t=>t.length===3&&t.every(k=>Number.isInteger(k)&&g.v[k])))
 }
 for(const blink of [.4,.98]){
  const next=paired(lab.build({...f.p,blink},12))
  for(const [i,g] of next.entries()){
   assert.deepEqual(g.f,pair[i].f)
   assert.ok(g.v.flat().every(Number.isFinite))
  }
 }
 // Verify actual triangle-to-skin contact independently from the fitter.
 for(const g of pair){
  const gaps=distanceAt(m,g).sort((a,b)=>a-b)
  assert.ok(gaps[13]<.03&&gaps[25]<.065,JSON.stringify([id,gaps[13],gaps[25]]))
  if(id===8||id===5)assert.ok(gaps[25]<.016)
 }
 const shifted=paired(lab.build({...f.p,lashOffsetZ:.05}))
 for(const [i,g] of shifted.entries())for(const [j,v] of g.v.entries())
  close(v[2]-pair[i].v[j][2],.05*m.p.eyeW)
 const scaled=lab.build({...f.p,eyeW:m.p.eyeW*.85,eyeH:m.p.eyeH*.85,slant:m.p.slant*.85,corner:m.p.corner*.85})
 for(const [i,g] of paired(scaled).entries())for(const [j,v] of g.v.entries())for(let k=0;k<2;k++)
  close((v[k]-g.v[0][k])/scaled.p.eyeW,(pair[i].v[j][k]-pair[i].v[0][k])/m.p.eyeW)
}
const exact=solve({...simple,parameters:{lashPreset:7}})
assert.equal(exact.report.lashes.mode,'preset')
assert.equal(exact.report.lashes.presetId,7)
assert.throws(()=>validate({...simple,parameters:{lashPreset:1.5}}))
assert.throws(()=>validate({...simple,parameters:{lashPreset:3},lashGuide}))
console.log('12 bilateral preset meshes, topology, scale, blink and serialization OK')

// Project the lid segments under the upper shell and the descending wing.
function exposed(m,yaw=0){
 const g=m.objs.find(o=>o.lashRows&&o.side===1),E=m.p.eyeW
 const map=([x,y,z])=>[(x+z*Math.tan(yaw*Math.PI/180))/E,y/E]
 const v=g.v.map(map),r=m.rims[1].map(map)
 const triangles=g.f.slice(0,g.lashShellCount).flatMap(([i,j,k,l])=>l===undefined?[[v[i],v[j],v[k]]]:[[v[i],v[j],v[k]],[v[i],v[k],v[l]]])
 const det=([a,b],[x,y],[u,v])=>(x-a)*(v-b)-(y-b)*(u-a)
 const holes=[]
 for(let i=-11;i<42;i++){
  const a=r[(84+i)%84],b=r[(85+i)%84]
  const p=a.map((x,j)=>.5*(x+b[j]))
  if(!triangles.some(([a,b,c])=>{
   const u=det(a,b,p),v=det(b,c,p),w=det(c,a,p)
   return Math.min(u,v,w)>=-1e-9||Math.max(u,v,w)<=1e-9
  }))holes.push(i)
 }
 return holes
}

for(const i of [0,3,4]){
 const m=lab.build(require('./library.json').ink[i].p)
 for(const angle of [-40,0,40])assert.deepEqual(exposed(m,angle),[],[i,angle].join(' / '))
}
const src=faces[0].p, base=lab.build(src), narrow=lab.build({...src,eyeH:base.p.eyeH*.6})
for(const [i,g] of paired(narrow).entries()){
 const other=paired(base)[i]
 assert.deepEqual(g.f,other.f)
 assert.ok(g.v.some((v,j)=>Math.abs(v[1]-other.v[j][1])>1e-4))
}
console.log('Lid coverage and preset transfer OK')

// Probe actual lash triangles at the upper skin edge and four points
// along the adjacent skin quad. Distances are fractions of eye width.
function distanceAt(m,g) {
 const skin=m.objs[0].v,r=m.rims[g.side<0?0:1],start=skin.indexOf(r[0]),E=m.p.eyeW
 const gaps=[]
 for(let i=8;i<34;i++){
  let best=Infinity
  for(const t of [0,.2,.4,.6,.8,1]){
   const [x,y,z]=r[i].map((a,k)=>.5*((1-t)*(a+r[i+1][k])+t*(skin[start+84+i][k]+skin[start+85+i][k])))
   for(const tri of g.f){
    const cuts=[]
    for(let j=0;j<3;j++){
     const a=g.v[tri[j]],b=g.v[tri[(j+1)%3]]
     if((a[0]>x)===(b[0]>x))continue
     const f=(x-a[0])/(b[0]-a[0])
     cuts.push([a[1]+(b[1]-a[1])*f-y,a[2]+(b[2]-a[2])*f-z])
    }
    if(!cuts.length)continue
    const [[u,v],[w,h]]=cuts,dy=w-u,dz=h-v
    const a=Math.min(1,Math.max(0,-(u*dy+v*dz)/(dy*dy+dz*dz||1)))
    best=Math.min(best,Math.hypot(u+a*dy,v+a*dz)/E)
   }
  }
  gaps.push(best)
 }
 return gaps
}

const patternJob=solve({...simple,parameters:{lashTail:.31},lashGuide:{branchPreset:8}})
assert.equal(patternJob.report.lashes.branchPreset,8)
close(patternJob.mesh.p.lashTail,.31)
assert.equal(patternJob.report.lashes.branches.length,4)
assert.ok(patternJob.report.lashes.branches.every(t=>t.tip3D.every(Number.isFinite)))
assert.throws(()=>validate({...simple,lashGuide:{branchPreset:13}}))
const kept=lab.branchPattern({...faces[1].p,tuft0Y:.11},lashPresets[4],['tuft0Y'])
close(kept.tuft0Y,.11)
assert.equal(kept.lashPreset,0)
const naked=list(lab.build({lowerWidth:0}))[1]
assert.ok(naked.branches.some(b=>b.kind==='skin'))
assert.ok(!naked.lashLower)
console.log('Branch patterns, closed roots, placement, locks and reports OK')
