'use strict'
const fs=require('node:fs'),path=require('node:path')
const {lab,compile,priorDepth,save}=require('../Engine/face.cjs')
const fittedGLB=require('./texture.js')
const template=require('./template.json'),binding=require('./binding.json')
const solver=require('./wrap.js')(template,lab,binding)
const bodyFit=require('./body.js')(solver,binding,template)
function fit(input,stage='final'){
 let m=compile(input).mesh
 if(!m.objs[0].ears)m=lab.build(priorDepth.presetEar({...m.p,ears:1}).p,m.palette)
 if(!['low','final'].includes(stage))throw Error('Invalid fitting stage')
 return bodyFit.fit(solver.fitLow(m),input.body,stage)
}
const glb=r=>fittedGLB(solver,r,save)
const connect=r=>solver.connect(r,binding)
module.exports={fit,solver,binding,glb,connect,bodyFit}
async function main(){
 try{
  const [source,dir,stage]=process.argv.slice(2)
  if(source==='--body-ranges'){
   const ranges=Object.fromEntries(bodyFit.fields.map(([key,label,min,max])=>
    [key,{label,min,max,rangeType:'slider',manualMin:0,allowZero:min===0||key==='heightCm',manualMax:null,default:bodyFit.defaults[key],unit:key==='heightCm'?'cm':'ratio'}]))
   console.log(JSON.stringify(ranges))
   return
  }
  const input=JSON.parse(fs.readFileSync(source,'utf8').replace(/^\uFEFF/,''))
  if(input?.editDefaults!==undefined||['face-pair/v1','face-lines/v1'].includes(input?.format)){
   console.error('Solve the face job with Engine/agent.cjs first. Pass a copy of Fit.json with optional body settings.')
   process.exitCode=1
   return
  }
  const r=fit(input,stage)
  const head=solver.obj(r),body=solver.body(r,binding)
  const [look,full]=await Promise.all([glb(r),glb(connect(r))])
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir,'Head_Fitted.glb'),look)
  fs.writeFileSync(path.join(dir,'Body_Fitted.glb'),full)
  fs.writeFileSync(path.join(dir,'Head_Fitted.obj'),head)
  fs.writeFileSync(path.join(dir,'Body_Fitted.obj'),body)
  console.log(JSON.stringify({headQuads:r.f.length,bodySkinQuads:connect(r).f.length,neck:r.neck.length,
   bodyApplied:r.bodyParams??bodyFit.defaults,bodyAdjusted:!!r.adjusted,addedLoops:r.loops??{arm:0,leg:0}}))
 }catch{console.error('Check input JSON and provide a new output directory. Optional stage: low or final.');process.exitCode=1}
}
if(require.main===module)main()

