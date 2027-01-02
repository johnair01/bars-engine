'use strict'
// Surface regression on the editable front skin. No images, external modules or renderer.
const fs=require('node:fs')
const {lab}=require('./face.cjs')
const {inspect}=require('./check_nose.cjs')
const {min,max}=Math
function* stress(full){
 let cases=[
  {},{cheek:.058,orbitZ:.078,orbitTurn:.073,socket:.045,cheekY:.325},
  {cheek:-.051,orbitZ:-.078,orbitTurn:-.056,socket:.14,cheekY:.488},
  {mouthAt:.74,mouthGap:.04,smile:-.023,lip:.025,eyeW:.74,eyeH:.548,eyeX:.544},
  {mouthAt:.503,mouth:.54,mouthGap:.27,smile:.041,lip:.02,jaw:2.85,taper:.48},
  {cheek:.058,turn:-.044,lip:.023,eyeX:.417,eyeW:.526,socket:.045,orbitZ:.066,orbitTurn:-.048},
  {cheek:-.051,turn:.058,lip:.019,eyeX:.641,eyeW:.46,socket:.105,orbitZ:-.062,orbitTurn:.071}]
 let order=0
 for(const cheekSoft of (full?[0,.19,.41,.55,.66,.8,.87,.94,1]:[.33,.87,1]))
 for(const nose of (full?[.115,.168,.226,.30]:[.115,.3]))
 for(const noseAt of (full?[.16,.225,.335,.405]:[.16,.335,.405]))
 for(const bridge of (full?[.62,1,1.54]:[.62,1.54]))
 for(const height of (full?[.71,.86,1.4]:[.71,1.4])){
  let id=order++ % cases.length
  yield {cheekSoft,nose,noseAt,bridge,height,...cases[id]}
 }
 if(full)for(let i=0;i<=50;i++)yield {cheekSoft:i/50}
}
function examine(m){
 const {a,p}=m,sk=m.objs[0],r=inspect(m)
 let swing=0,crest=0,detMin=Infinity
 // The underside is wound away from a frontal camera. Test its
 // projected orientation separately from the face and oral collar.
 for(const [i,f] of sk.f.entries())for(let j=0;j<f.length;j++){
  let u=sk.v[f[j]],v=sk.v[f[(j+1)%f.length]],w=sk.v[f[(j+2)%f.length]]
  const det=(v[0]-u[0])*(w[1]-u[1])-(w[0]-u[0])*(v[1]-u[1])
  detMin=min(i>=sk.foreFaces?-det:det,detMin)
 }
 for(let j=0;j<46;j++){
  const d=(p.mouthAt-.067)*j/45
  let prev=Infinity,first=a.zAt(0,-d)
  for(let i=0;i<=26;i++){
   const u=.01*i,z=a.zAt(u,-d)
   crest=max(crest,z-first)
   prev=min(prev,z);swing=max(swing,z-prev)
  }
 }
 return {...r,swing,crest,fold:detMin<=0?1:0}
}

function check(source,full){
 const bounds={reversal_W:1e-6,side_excess_W:1e-6,tip_error_W:.00005,tip_height_error_H:.001,max_turn_deg:18,fold:0,swing:.00001,crest:.00001}
 const maxima={},failures={}
 let count=0
 for(const variation of stress(full)){
  const result=examine(lab.build({...source,...variation}))
  for(const [key,x] of Object.entries(result)){
   if(!Number.isFinite(x))throw new Error('Nonfinite '+key+' at '+count)
   maxima[key]=Math.max(maxima[key]??-Infinity,x)
   if(x>bounds[key]&&!failures[key])failures[key]={index:count,value:x,variation}
  }
  count++
 }
 return {count,maxima,failures}
}
// Probe the broad carrier separately from the intentional lip relief.
// A fixed seed keeps all programs and platforms on the same test cases.
function probeShell(){
 const failures={},count=3600
 let maxRise=0
 function sample(input){
  const p=lab.limit(input),a=lab.surface({...p,lip:0})
  for(let j=0;j<=46;j++){
   const d=(p.mouthAt-.067)*j/46
   let previous=Infinity
   for(let i=0;i<=26;i++){
    const u=.01*i,z=a.zAt(u,-d)
    if(!Number.isFinite(z))throw Error('Nonfinite depth')
    previous=min(previous,z)
    const rise=z-previous
    maxRise=max(maxRise,rise)
    if(rise>1e-5&&!failures.rise)failures.rise={input,u,d,rise}
   }
  }
 }
 let seed=9749
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const limits={...lab.bounds,...lab.detailBounds}
 const features=['bridge','height','noseAt','nose','lip','mouth','mouthAt','mouthGap','cheekSoft','taper','jaw','cheek','cheekY','orbitZ','socket','orbitTurn','turn','eyeX','eyeW','eyeH','lidAngle','smile','profileArc']
 for(let j=0;j<count;j++){
  const inp={}
  for(let k of features){
   const [a,b]=limits[k],u=rand(),x=j%3===1?u<.5?0:1:u
   inp[k]=a+(b-a)*x
  }
  if(j%4===0)inp.mouthGap=0
  sample(inp)
 }
 return {count,maxRise,failures}
}
if(require.main===module){
 if(process.argv.includes('--shell')){
  const result=probeShell()
  console.log(JSON.stringify(result,null,2))
  if(Object.keys(result.failures).length)process.exitCode=1
 }else{
 const source=process.argv.slice(2).find(v=>!v.startsWith('--'))
 const input=source?JSON.parse(fs.readFileSync(source,'utf8').replace(/^\uFEFF/,'')):{format:'face-lab/v1',parameters:{mouthGap:.165,mouth:.34,lip:.005,smile:.012}}
 if(input?.format!=='face-lab/v1'||!input.parameters)throw TypeError('Expected face-lab/v1 settings')
 const result=check(input.parameters,process.argv.includes('--full'))
 console.log(JSON.stringify(result,null,2))
 if(Object.keys(result.failures).length)process.exitCode=1
}
}
module.exports={stress,examine,check,probeShell}
