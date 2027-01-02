'use strict'
/* Run with Node 18+ using only local files. Use a new output directory. */
const fs=require('node:fs'),path=require('node:path')
const lab=require('./model.js')(require('./prior.json'))
const fit=require('./fit.js')(lab)
const side=require('./side.js')(lab)
const reader=require('./trace.js')(lab)
const paint=require('./paint.js')(()=>{throw new Error('A canvas factory is required for image rendering.')})
const save=require('./export.js')(paint)
const priorDepth=require('./depth.js')(lab,require('./library.json'),require('./seamRatios.json'))
function compile(input){
 if(input?.format!=='face-lab/v1'&&input?.format!=='face-landmarks/v1')throw new TypeError('Expected face-lab/v1 or face-landmarks/v1 JSON')
 if(input.profileMode!==undefined&&!['features','exact'].includes(input.profileMode))throw Error('Invalid profile mode')
 const values=input.parameters??{}
 for(const [k,v] of Object.entries(values))if(!((Object.hasOwn(lab.base,k)||Object.hasOwn(lab.details,k))&&Number.isFinite(v)))throw new Error('Invalid parameter')
 let p=lab.limit(input.format==='face-landmarks/v1'?{ears:1,...values}:values),summary={}
 if(input.format==='face-landmarks/v1'){
  const points=input.points??{}
  for(const k of fit.keys)if(!Array.isArray(points[k])||points[k].length!==2||!points[k].every(v=>Number.isFinite(v)&&Math.abs(v)<1e7))throw new Error('Missing or invalid point '+k)
  const guess=fit.fit(points,p)
  p=guess.p;summary={rms_px:guess.rms,relative_rms:guess.relative,clamped:guess.limited}
 }
 if(input.eyelids){
  p=reader.paths(input.eyelids,p,input.keepHeight===true)
  summary.aperture={heightToWidth:p.eyeH/p.eyeW,cornerRiseToWidth:p.slant/p.eyeW}
 }
 if(input.profile&&!['features','exact'].includes(input.profileMode??'features'))throw new Error('Invalid profileMode')
 if(input.format==='face-landmarks/v1'&&(!input.profile||input.profileMode!=='exact')){
  if(!['off','auto'].includes(input.depthPrior??'auto'))throw new Error('Invalid depthPrior')
  if(input.depthPrior!=='off'){
   const result=priorDepth.frontal(p,{fixed:Object.keys(values)})
   p=result.p;summary.depthPrior=result.report
  }else summary.depthPrior={mode:'off'}
 }
 if(input.profile){
  const pts=input.profile
  if(!(Array.isArray(pts)&&pts.length===3&&pts.every(q=>Array.isArray(q)&&q.length===2&&q.every(Number.isFinite))))throw new Error('Expected three pixel pairs in profile')
  const target=side.target(p,...pts),result=input.profileMode==='exact'?side.solve(p,target.distance):priorDepth.guideEye(side,p,target.distance,input.estimated)
  p=result.p
  summary.profile={mode:input.profileMode??'features',target:target.distance,error:result.error,limited:result.limited}
 }
 if(input.format==='face-landmarks/v1'&&input.profileMode!=='exact'){
  p=priorDepth.lashes(p,Object.keys(values)).p
 }
 if(input.format==='face-landmarks/v1'&&values.ears!==0){
  const match=priorDepth.presetEar(p,{fixed:Object.keys(values)})
  p=match.p;summary.auricle=match.report
 }
 const mesh=lab.build(p,lab.validPalette(input.palette))
 return {mesh,summary:{...summary,...save.counts(mesh)}}
}
if(require.main===module){try{
 const [source,folder]=process.argv.slice(2)
 if(!source||!folder){
  console.error('Usage: node face.cjs settings.json new-folder')
  process.exitCode=2
 }else{
  const {mesh,summary}=compile(JSON.parse(fs.readFileSync(source,'utf8').replace(/^\uFEFF/,'')))
  const files={'Face.json':save.preset(mesh),'Face.glb':save.glb(mesh),'Face.obj':save.obj(mesh),
   'Contours.obj':save.contours(mesh),'Face_Sliders.glb':save.glb(mesh,save.variants(mesh,lab))}
  fs.mkdirSync(folder,{recursive:false})
  for(const [name,b] of Object.entries(files))fs.writeFileSync(path.join(folder,name),b,{flag:'wx'})
  console.log(JSON.stringify(summary,null,2))
 }
 }catch(e){
  console.error(JSON.stringify({ok:false,error:e.code?'Cannot read input or write new output directory':'Invalid face input'}))
  process.exitCode=1
 }
}
module.exports={lab,fit,side,reader,paint,save,compile,priorDepth}
