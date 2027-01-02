'use strict'
const assert=require('node:assert/strict')
const {solve,validate}=require('./agent.cjs'),{compile,lab,priorDepth}=require('./face.cjs')
const job=require('./GuidedExample.json')
const a=solve(job),r=a.report,p=a.mesh.p
assert.equal(r.profileMode,'features')
assert.equal(r.depthPrior.families,12)
assert.equal(r.profileArcs.after.chinReturn,undefined)
assert.equal(r.after.frontRmsPx<.4,true)
assert.ok(r.cheekCheck.maxSag<.009)
const change=structuredClone(job)
for(const pt of change.silhouette)if(pt[1]<job.profile[0][1]||pt[1]>job.profileArcs.lowerLip.at(-1)[1])pt[0]+=300
for(const pt of change.profileArcs.chinReturn.slice(1))pt[0]-=100
change.profile[2][0]+=120
const b=solve(change)
assert.deepEqual(b.mesh.p,p)
assert.deepEqual(b.mesh.objs[0].v,a.mesh.objs[0].v)
const {profile,profileArcs,silhouette,profilePose,upperProfile,...frontal}=job
const base=solve({...frontal,format:'face-landmarks/v1'})
for(const k of priorDepth.frontKeys)if(k!=='orbitZ')assert.equal(p[k],base.mesh.p[k],k)
for(const k of ['noseAt','mouthAt','chinRound','jaw','taper'])assert.equal(p[k],base.mesh.p[k],k)
assert.ok(Math.abs(p.orbitZ-r.sideGuidance.eyeSeed)<=.012001&&p.orbitZ!==r.sideGuidance.eyeSeed)
for(const [k,m] of Object.entries(r.profileArcs.after))assert.ok(m.rmsPx<r.profileArcs.before[k].rmsPx,k)
assert.ok(lab.profileKeys.some(k=>p[k]))
const simple={format:job.format,points:job.points,profile}
const eye=solve(simple)
assert.deepEqual(compile({...simple,format:'face-landmarks/v1'}).mesh.p,eye.mesh.p)
assert.ok(!eye.report.profileArcs)
const fallback=solve({...simple,silhouette,lock:['orbitZ']})
assert.ok(fallback.report.profileArcs.after.bridge)
assert.equal(fallback.mesh.p.orbitZ,lab.base.orbitZ)
const moved=structuredClone(silhouette)
for(const pt of moved)if(pt[1]<profile[0][1]||pt[1]>1000)pt[0]+=250
assert.deepEqual(solve({...simple,silhouette:moved,lock:['orbitZ']}).mesh.p,fallback.mesh.p)
assert.throws(()=>validate({...simple,profileMode:'exact'}))
assert.throws(()=>validate({...simple,profileMode:'guess'}))
console.log('Guided mode, excluded contours invariant, depth from',r.depthPrior.families,'preset families, front RMS',r.after.frontRmsPx,'sag',r.cheekCheck.maxSag)
