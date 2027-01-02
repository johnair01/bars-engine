'use strict'
const assert=require('node:assert/strict')
const {lab,save}=require('./face.cjs'),{solve}=require('./agent.cjs')
const rows=require('node:fs').readFileSync(require('node:path').join(__dirname,'Parameters.csv'),'utf8').trim().split(/\r?\n/).slice(1)
assert.deepEqual(rows.map(s=>s.split(',')[0]).sort(),Object.keys({...lab.base,...lab.details}).sort())
const j={...require('./OpalExample.json'),profileMode:'exact'}
const {mesh,report:r}=solve(j)
assert.deepEqual(r.clamped,[])
assert.equal(r.profilePose,'expression')
assert.ok(r.after.frontRmsPx<1.5 && r.after.jawRmsPx<1.5)
const lipTest=r.profileArcs.lipRegistration
assert.equal(lipTest.length,9)
assert.ok(lipTest.every(s=>s.outsideW===0 && Math.abs(s.depthDeltaW)<s.upperW-s.lowerW))
const originalY=-(j.profileArcs.upperLip.at(-1)[1]-j.profile[0][1])/r.profileScale
const conflict=originalY<lipTest[4].lowerW || originalY>lipTest[4].upperW
// If the supplied side seam lies on intact skin, require a registered
// crease, audit the unmodified target separately and retain the warnings.
assert.ok(r.after.profileRmsPx<(conflict?.008*r.profileScale:1.7))
assert.ok(Math.abs(r.profileArcs.joinDyPx.mouthAt-(originalY-lipTest[4].contactW)*r.profileScale)<1e-6)
for(const line of Object.values(r.lines)){
 assert.equal(line.segments.length,6)
 assert.ok(line.segments.every(s=>s.rmsPx<1))
}
for(const [k,s] of Object.entries(r.profileArcs.after)){
 if(conflict&&['upperLip','lowerLip'].includes(k)){
  assert.ok(s.maxPx<.025*r.profileScale)
  if(s.maxPx>.008*r.profileScale)assert.ok(r.warnings.includes('check_arc_'+k))
 }else assert.ok(s.rmsPx<1)
}
for(const {name,sections} of r.profileArcs.lipRelief){
 assert.equal(sections.length,25)
 const center=sections[12]
 assert.ok(center.peakW>.005 && center.distanceW>.007 && center.distanceW<.016,name)
 for(const s of sections.slice(4,-4)){
  assert.ok(s.distanceW>0&&s.distanceW<.018&&s.peakW>.002,name+' roll misplaced')
  assert.ok(s.firstStepW>.002 && s.firstStepW<.007)
 }
 for(const s of [sections[0],sections.at(-1)])assert.ok(s.peakW<center.peakW*.18)
}
const make=delta=>lab.build({...mesh.p,...delta},mesh.palette)
for(const ratio of [0,.1,.5,.8,1]){
 const m=make({mouthGap:ratio*mesh.p.mouthGap})
 const line=lab.lipLine(m.p),contact=lab.lipContact(m.p,line)
 for(const [side,key] of [[0,'upperRoll'],[1,'lowerRoll']]){
  const flat=lab.surface({...m.p,[key]:0}),s=side?-1:1
  for(const f of [-.34,-.2,0,.2,.34]){
   const x=m.p.lipShift+f*m.p.mouth
   const delta=y=>m.a.rawZ(x,y)-flat.rawZ(x,y)
   assert.ok(delta(line.at(x,side)+s*.011)>.002)
   assert.ok(Math.abs(delta(line.at(x,1-side)-s*.011))<1e-9)
  }
 }
 assert.deepEqual(m.oralEdge,m.objs[1].v.slice(0,108))
 for(let i=1;i<54;i++){
  const x=m.p.lipShift+(i/54-.5)*m.p.mouth
  assert.ok(contact(x)<=line.at(x,0)+1e-4&&contact(x)>=line.at(x,1)-1e-4)
  if(!ratio){
   const a=m.oralEdge[65-i],b=m.oralEdge[(65+i)%108]
   assert.notEqual(a,b)
   assert.ok(a.every((v,j)=>Math.abs(v-b[j])<1e-8))
  }
 }
}
const crease=(m,side)=>{
 const v=m.objs.find(o=>o.name==='Brows_'+side).v
 return {orbital:v.slice(-74),lid:v.slice(-132,-74)}
}
for(const side of ['L','R']){
 const {orbital,lid}=crease(mesh,side)
 let last=lid[28][1]
 for(const blink of [.2,.4,.6,.8,.98]){
  const test=crease(make({blink}),side)
  assert.deepEqual(test.orbital,orbital)
  assert.ok(test.lid[28][1]<last)
  last=test.lid[28][1]
 }
 assert.deepEqual(crease(make({foldGap:.027}),side).orbital,orbital)
 assert.deepEqual(crease(make({orbitFold:.37,orbitArch:.071}),side).lid,lid)
 assert.deepEqual(make({orbitFold:0}).objs.find(o=>o.name==='Brows_'+side).v.slice(-58),lid)
}
const saved=JSON.parse(save.preset(mesh))
for(const k of ['profileLipDrop','orbitFold','orbitArch','foldGap','toothPeek','diamond','irisBand'])assert.ok(Math.abs(saved.parameters[k]-mesh.p[k])<1e-5)
console.log({blinkStages:6,stationaryOrbitalCrease:true,independent:true,warnings:r.warnings})

function jawBend(mesh){
 // Measure changes in inclination down sections lateral to each commissure.
 // Intersect the exported skin triangles in XY, sample every .02W.
 const skin=mesh.objs[0],p=mesh.p
 const values=[]
 for(const side of [-1,1])for(const offset of [.02,.045,.07,.095]){
  const x=p.lipShift+side*(.5*p.mouth+offset),a=[]
  for(const f of skin.f){
   for(let j=2;j<f.length;j++){
    const pts=[f[0],f[j-1],f[j]].map(i=>skin.v[i])
    if(pts.every(q=>q[0]<x)||pts.every(q=>q[0]>x))continue
    const seg=[]
    for(let i=0;i<3;i++){
     const v=pts[i],w=pts[(i+1)%3]
     if((v[0]<x)===(w[0]<x))continue
     const t=(x-v[0])/(w[0]-v[0])
     seg.push([v[1]+t*(w[1]-v[1]),v[2]+t*(w[2]-v[2])])
    }
    if(seg.length===2)a.push(seg)
   }
  }
  const slopes=[],bends=[]
  let last
  for(let j=-5;j<=13;j++){
   const y=-p.mouthAt*p.height-.02*j
   let z=-Infinity
   for(const [v,w] of a)if((v[0]>y)!==(w[0]>y))z=Math.max(z,v[1]+(w[1]-v[1])*(y-v[0])/(w[0]-v[0]))
   if(!Number.isFinite(z))throw Error('missing section')
   if(j>-5)slopes.push(Math.atan((z-last)/.02)*180/Math.PI)
   last=z
  }
  for(let j=1;j<slopes.length;j++)bends.push(Math.abs(slopes[j]-slopes[j-1]))
  values.push({x,peak:Math.max(...bends),sum:bends.reduce((a,b)=>a+b)})
 }
 return {peakDeg:Math.max(...values.map(r=>r.peak)),meanTotalDeg:values.reduce((s,r)=>s+r.sum,0)/values.length,values}
}

for(const m of [mesh,make({mouthGap:0})]){
 const v=jawBend(m)
 assert.ok(v.peakDeg<6&&v.meanTotalDeg<25,'Ripple outside mouth corners')
 console.log('Jaw sections',m.p.mouthGap,v.peakDeg,v.meanTotalDeg)
}
