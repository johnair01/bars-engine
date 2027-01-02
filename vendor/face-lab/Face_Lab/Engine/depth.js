// Profile measurements and front landmarks take precedence over inferred depth.
function DepthPrior(lab,library,seamRatios){
 const {abs,min,max,exp,sqrt}=Math
 const defaults={...lab.base,...lab.details}
 const gains={socket:.84,orbitTurn:.72,lidAngle:.72,inset:.82,turn:.7,socketSet:.74,
  malarSet:.82,jawSet:.68,noseBed:.77,bridge:.58}
 // In the absence of a side view the preset median sagittal surface
 // is the starting point. Shrink deviations more than transverse offsets.
 const profile={nose:.82,orbitZ:.37,foreSet:.63,browSet:.25,bridgeBend:.15,midSet:.35,
  lipSet:.64,chinSet:.62,yawI:.72,leanI:.68,bowl:.76,basin:.76,ratio:.65}
 const frontKeys=[...Object.keys(gains),...Object.keys(profile),'cornerDepth']
 const clamp=(x,a,b)=>min(b,max(a,x))
 // Match only measurements available from the front. Use a broad kernel,
 // cap individual contributions, and keep extrapolations near the cohort.
 const features=p=>[p.height,lab.width(-.72,p),p.eyeX,p.eyeW,p.eyeH,p.slant,p.irisW,p.noseAt,p.mouthAt,p.mouth]
 const scales=[.165,.069,.056,.078,.10,.115,.081,.059,.061,.125]
 const rows=library.faces.map(({p},i)=>({id:i+1,p,features:features(p),recess:seamRatios[i]}))
 const distance=(x,r)=>sqrt(x.reduce((s,t,i)=>s+min(9,((t-r.features[i])/scales[i])**2),0)/x.length)
 // Keep one coherent shape. Transfer the corresponding jaw transition together with the ear.
 const earFields=['earBase','earLength','earReach','earHeight','earY','earPoint','neckCut','jawRise']
 function lashes(input,fixed=[],id=0){
  const p=lab.limit(input),x=features(p),kept=new Set(fixed)
  const best=id?rows[id-1]:rows.slice().sort((a,b)=>distance(x,a)-distance(x,b))[0]
  const seed=library.lashPresets[best.id-1]
  for(const k in lab.lashRanges)if(!kept.has(k))p[k]=seed[k]??lab.details[k]
  for(const u of [25,50,75])if(kept.has('lashD'+u)&&!kept.has('lashH'+u))p['lashH'+u]=0
  if(kept.has('lowerInkSpan')&&!kept.has('lowerWidth')){
   if(!input.lowerInkSpan)p.lowerWidth=0
   else{
    if(!kept.has('lowerFrom'))p.lowerFrom=1-input.lowerInkSpan
    if(!kept.has('lowerTo'))p.lowerTo=1
   }
  }
  return {p:lab.limit(p),id:best.id}
 }
 // Changing an ear contour must preserve the jaw landmark, not the
 // projected depth of its anterior control point.
 function jawEnd(p){
  const frame=lab.earFrame(p,lab.surface(p))
  return -frame.project(...frame.outer.reduce((a,b)=>a[1]<b[1]?a:b))[2]
 }
 function anchorEar(shape,source,allowReach=true){
  const target=jawEnd(source),offset=jawEnd(shape)-shape.earBase
  const [lo,hi]=lab.earRanges.earBase
  const earBase=clamp(target-offset,lo,hi)
  // At the forward stop on short faces reduce the posterior run so the
  // style cannot displace the jaw hinge. Frontal knots stay unchanged.
  if(allowReach&&offset>1e-7&&target-offset<lo)
   shape.earReach=clamp(shape.earReach*(target-earBase)/offset,...lab.earRanges.earReach)
  shape.earBase=earBase
  return shape
 }
 function presetEar(input,{fixed=[]}={}){
  const p=lab.limit({...input,ears:1}),kept=new Set(fixed)
  if(p.earTrace||earFields.every(k=>kept.has(k)))return {p,report:{source:'manual'}}
  const x=features(p)
  const original=rows.find(r=>distance(x,r)<1e-8)
  const type=kept.has('earPoint')?Number(p.earPoint>=.5):original?library.earPresets[original.id-1].earPoint:0
  const best=rows.filter(r=>library.earPresets[r.id-1].earPoint===type)
   .sort((a,b)=>distance(x,a)-distance(x,b))[0]
  const ear=library.earPresets[best.id-1],fields=earFields.filter(k=>!kept.has(k))
  for(const k of fields)p[k]=ear[k]
  return {p:lab.limit(p),report:{source:'preset',presetId:best.id,fields}}
 }
 function infer(input,{fixed=[],omit=0,corner=true,front=false}={}){
  const p=lab.limit(input),kept=new Set(fixed),x=features(p)
  const refs=rows.filter(r=>r.id!==omit).map(r=>{
   const d=distance(x,r)
   return {...r,d,w:exp(-1.8*d*d)}
  }).sort((a,b)=>a.d-b.d)
  const sum=refs.reduce((s,r)=>s+r.w,0),local=clamp(1.25-.53*refs[0].d,.18,.91)
  for(const r of refs)r.w=local*r.w/sum+(1-local)/refs.length
  const mean=fn=>refs.reduce((s,r)=>s+r.w*fn(r),0)
  const changes={},r=mean(a=>a.recess)
  // Short lower faces and narrow mouths have little room for lateral
  // displacement. Do not let the mouth-width gate drive eyelid depth.
  const lower=clamp((p.height-.85)/.29,.14,1)
  const jaw=lower*clamp((p.mouth-.155)/.14,.08,1)
  for(const [k,g] of Object.entries(front?{...gains,...profile}:gains)){
   if(kept.has(k))continue
   const values=refs.map(a=>a.p[k]).sort((a,b)=>a-b)
   let estimate=mean(a=>clamp(a.p[k],values[1],values.at(-2)))
   if(front&&k==='nose'){
    // Infer projection in units of eye-to-chin height. Keep the scale
    // responsive for short faces, even outside the preset range.
    const ratios=refs.map(a=>a.p.nose/a.p.height).sort((a,b)=>a-b)
    estimate=p.height*mean(a=>clamp(a.p.nose/a.p.height,ratios[1],ratios.at(-2)))
   }
   // A wide mouth and a narrow jaw leave a shorter, steeper return
   // to the cheek. Estimate lateral fields on that normalized span.
   if(front&&['jawSet','noseBed','malarSet','orbitZ','socketSet'].includes(k)){
    const span=t=>t.mouth/lab.width(-.72,t)
    const mid=mean(a=>span(a.p)),z=mean(a=>a.p[k])
    const slope=mean(a=>(span(a.p)-mid)*(a.p[k]-z))/(.012+mean(a=>(span(a.p)-mid)**2))
    estimate=clamp(z+slope*(span(p)-mid),values[1],values.at(-2))
   }
   const trust=k==='jawSet'?jaw:['noseBed','bridge','malarSet','turn'].includes(k)?lower:1
   const support=front&&['malarSet','socketSet','chinSet'].includes(k)?.52:1
   changes[k]=defaults[k]+support*trust*g*(estimate-defaults[k])
  }
  const q=lab.limit({...p,...changes})
  // Estimate missing depth of the mouth seam from the preset centre
  // to corner recession. Do not extrapolate a rest seam to an open mouth.
  if(corner&&!kept.has('cornerDepth')&&q.mouthGap<.01&&abs(q.smile)<.065){
   const a=lab.surface({...q,cornerDepth:0}),u=.5*q.mouth,y=-q.height*q.mouthAt
   const natural=a.rawZ(0,y)-a.rawZ(u,y+q.smile)
   changes.cornerDepth=clamp(.45*(r*u-natural),0,.58*lab.cornerLimit(q))
  }
  const out=lab.limit({...q,...changes})
  return {p:out,report:{source:'preset',families:refs.length,nearestDistance:refs[0].d,
   weights:refs.map(a=>[a.id,a.w]),recessPerHalfMouth:r,
   inferred:Object.fromEntries(Object.keys(changes).map(k=>[k,out[k]??0]))}}
 }
 function frontal(input,options={}){
  const result=infer(input,{...options,front:true})
  return {p:result.p,report:{mode:'auto',views:['front'],profileEstimated:true,...result.report}}
 }
 // One conservative step from the preset estimate. Never iterate towards
 // the raw gap of a stylized illustration, even when the gap is extreme.
 function guideEye(tool,p,distance,estimated=[]){
  const before=tool.measure(lab.build(p))
  const weak=estimated.some(k=>['profile.iris','profile.generated','profile','profile.bridge'].includes(k))
  const delta=before?(weak?.012:.020)*Math.tanh((before.gap-distance)/.036):0
  const q=lab.limit({...p,orbitZ:p.orbitZ+delta})
  const after=before&&tool.measure(lab.build(q))
  const accept=after&&abs(after.gap-distance)<abs(before.gap-distance)
  const best=accept?after:before
  return {p:accept?q:p,before,after:best,distance,error:best?abs(best.gap-distance):null,limited:!best}
 }
 return {infer,frontal,frontKeys,gains,guideEye,presetEar,jawEnd,anchorEar,lashes}
}
if(typeof module!=='undefined')module.exports=DepthPrior