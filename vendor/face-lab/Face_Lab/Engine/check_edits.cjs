'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {run,solve,validate}=require('./agent.cjs')
const {compile,save}=require('./face.cjs')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'fit-edit-'))
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const dir=(name,id)=>path.join(temp,name+id)
try{
 for(const name of ['Ear','Lines','Pair','Front','Guided','Azure','Opal']){
  const job=require('./'+name+'Example.json')
  const a=dir(name,1),b=dir(name,2)
  run(job,a)
  const edit=read(path.join(a,'Edit.json'))
  const base=read(path.join(a,'Fit.json'))
  run(edit,b)
  for(const file of ['Fit.json','Fit.obj','Fit.glb','Report.json','Edit.json','Preview.png']){
   assert.ok(fs.readFileSync(path.join(a,file)).equals(fs.readFileSync(path.join(b,file))),name+' changed '+file)
  }
  assert.equal(save.obj(compile(base).mesh),fs.readFileSync(path.join(a,'Fit.obj'),'utf8'))
  assert.throws(()=>validate({...edit,editDefaults:{extra:[]}}))
  assert.throws(()=>validate({...edit,editDefaults:{lashGuide:{tip:[0,1],upper:[[0,0],[0,0],[0,0]],extra:0}}}))
  if(name==='Lines'){
   assert.throws(()=>validate({...edit,body:{rib:1}}))
   const changed=structuredClone(edit)
   changed.mouthControls[7][1]-=.65
   const next=solve(changed)
   assert.notDeepEqual(next.report.lines.mouth.actual,read(path.join(a,'Report.json')).lines.mouth.actual)
   // A new lip fit can move the supporting skin in depth. Keep the lash design and projected tip.
   const prior=read(path.join(a,'Report.json')).lashes
   for(const key of Object.keys(base.parameters).filter(k=>k.startsWith('lash')))assert.equal(next.mesh.p[key],base.parameters[key],key)
   assert.deepEqual(next.report.lashes.tip,prior.tip)
   assert.deepEqual(next.report.lashes.branchPreset,prior.branchPreset)
   const lash=structuredClone(edit)
   lash.lashGuide.tip[0]+=2
   assert.notEqual(solve(lash).mesh.p.lashTail,base.parameters.lashTail)
  }
  if(name==='Pair'){
   const changed=structuredClone(edit)
   changed.eyeControls[7][1]-=1
   assert.notDeepEqual(solve(changed).report.lines.eye.actual,read(path.join(a,'Report.json')).lines.eye.actual)
  }
  if(name==='Ear'){
   const changed=structuredClone(edit)
   changed.earControls[8][0]+=1
   assert.notDeepEqual(solve(changed).report.ear.rim,read(path.join(a,'Report.json')).ear.rim)
  }
  console.log(name+' edit replay OK')
 }
}finally{
 for(const sub of fs.readdirSync(temp)){
  const folder=path.join(temp,sub)
  for(const file of fs.readdirSync(folder))fs.unlinkSync(path.join(folder,file))
  fs.rmdirSync(folder)
 }
 fs.rmdirSync(temp)
}
