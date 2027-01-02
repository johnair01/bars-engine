'use strict'
const assert=require('node:assert/strict'),path=require('node:path'),{spawnSync}=require('node:child_process')
const {validate,solve}=require('./agent.cjs')
const tag='NOT_PUBLIC_7349'
for(const script of ['agent.cjs','face.cjs']){
 for(const [src,input] of [[tag,''],['-',tag]]){
  const res=spawnSync(process.execPath,[path.join(__dirname,script),src,tag],{input,encoding:'utf8'})
  assert.ok(res.status)
  assert.ok(![tag,__dirname].some(x=>(res.stderr+res.stdout).includes(x)))
  assert.equal(JSON.parse(res.stderr).ok,false)
 }
}
const j=require('./FrontExample.json'),ear=require('./EarExample.json')
for(const bad of [{...j,estimated:[tag]},{...j,points:{...j.points,[tag]:7}},{...ear,frame:{...ear.frame,filename:tag}},{...j,[tag]:1}]){
 assert.throws(()=>validate(bad),e=>!String(e).includes(tag))
}
const {report}=solve(j)
assert.equal(report.depthPrior.source,'preset')
assert.equal(report.auricle.source,'preset')
console.log('Preset report and private input checks OK')

