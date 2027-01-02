'use strict'
// Agent entry point. Accept observations in image pixels, never raw paths embedded in jobs.
const fs=require('node:fs'),path=require('node:path')
const {lab,fit,side,reader,save}=require('./face.cjs')
const ear=require('./earFit.cjs')
const lines=require('./lines.cjs')
const {priorDepth}=require('./face.cjs')
const bounds={...lab.bounds,...lab.detailBounds},defaults={...lab.base,...lab.details}
// Guides refer to the screen-right eye after the lid fit.
const lashSpec={editDefaults:'Generated pixel handles in Edit.json. Leave this section unchanged. Only modified groups override observations.',lashGuide:'upper: [point|null] at 25, 50, 75% of eye width, tip: outer wing pixel, depth: [fraction|null] along +Z at the same stations. thickness: [fraction|null] perpendicular to the chord, preferred over depth. branchPreset: 1..12 transfers only the branch layout before individual edits. Optional tufts: {index,u,tip:[x,y],width,bend} entries, units of eye width except pixel tips.'}
function checkLashGuide(g){
 if(g===undefined)return
 const keys=(v,names)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length&&Object.keys(v).every(k=>names.includes(k))
 requireThat(keys(g,['upper','tip','depth','thickness','tufts','branchPreset']),'Invalid lash guide')
 if(g.branchPreset!==undefined)requireThat(Number.isInteger(g.branchPreset)&&g.branchPreset>=1&&g.branchPreset<=12,'Invalid branch preset')
 if(g.tip!==undefined)requireThat(point(g.tip),'Invalid lash tip')
 for(const name of ['upper','depth','thickness'])if(g[name]!==undefined){
  const list=g[name]
  requireThat(Array.isArray(list)&&list.length===3&&list.every(v=>v===null||(name==='upper'?point(v):Number.isFinite(v)&&(name==='thickness'?v>=.001&&v<=.18:v>=.025&&v<=.34))),'Invalid lash stations')
 }
 if(g.tufts!==undefined){
  const used=new Set()
  requireThat(Array.isArray(g.tufts)&&g.tufts.length<=9,'Invalid tufts')
  for(const t of g.tufts){
   requireThat(keys(t,['index','u','tip','width','bend'])&&Number.isInteger(t.index)&&t.index>=0&&t.index<9&&!used.has(t.index)&&point(t.tip),'Invalid tuft')
   used.add(t.index)
   for(const [k,s] of [['u','U'],['width','W'],['bend','B']])if(t[k]!==undefined){
    const [lo,hi]=bounds['tuft'+t.index+s]
    requireThat(Number.isFinite(t[k])&&t[k]>=lo&&t[k]<=hi,'Invalid tuft parameter')
   }
  }
 }
}
function applyLashGuide(j,result){
 const g=j.lashGuide,frame=fit.transform(j.points||j.frame),locked=new Set(j.lock||[])
 const {p,a}=result.mesh,q={...p},E=p.eyeW,limited=[]
 const set=(key,x)=>{
  if(locked.has(key))return
  const [lo,hi]=bounds[key]
  q[key]=Math.min(hi,Math.max(lo,x))
  if(Math.abs(q[key]-x)>1e-7)limited.push(key)
 }
 if(g){
  if(g.branchPreset)Object.assign(q,lab.branchPattern(p,require('./library.json').lashPresets[g.branchPreset-1],[...locked,...Object.keys(j.parameters||{})]))
  const initial=lab.lashProfile(p,a)
  for(const [i,n] of [25,50,75].entries()){
   const v=initial.at(n/100)
   if(g.upper?.[i])set('lashT'+n,(frame.unmap(g.upper[i])[1]-v.y)/(E*(1-.31*p.blink)))
   if(g.thickness?.[i]!=null)set('lashH'+n,g.thickness[i]/(1-.31*p.blink))
   else if(g.depth?.[i]!=null&&!locked.has('lashH'+n)){
    set('lashH'+n,0)
    set('lashD'+n,g.depth[i]/(1-.31*p.blink))
   }
  }
  if(g.tip){
   const [x,y]=frame.unmap(g.tip),[ox,oy]=a.rim(1,1)
   set('lashTail',(x-ox)/E);set('lashRise',(y-oy)/(E*(1-.31*p.blink)))
  }
  const profile=lab.lashProfile(q,a)
  for(const t of g.tufts||[]){
   const key='tuft'+t.index
   for(const [k,s] of [['u','U'],['width','W'],['bend','B']])if(t[k]!==undefined)set(key+s,t[k])
   const [x,y]=frame.unmap(t.tip),u=q[key+'U'],v=profile.at(u),up=t.index<4
   const scale=E*(1-(up?.29:.87)*q.blink)
   set(key+'X',(x-v.x)/scale);set(key+'Y',(y-(up?v.y+.71*v.h:a.rim(2*u-1,-1)[1]+.003*E))/scale)
  }
  result.mesh=lab.build(q,result.mesh.palette)
 }
 const mesh=result.mesh,o=mesh.objs.find(o=>o.name==='Lashes_L'),rows=o.lashRows
 if(o.presetId){
  result.report.lashes={mode:'preset',presetId:o.presetId,sides:mesh.objs.filter(g=>g.presetId).map(g=>({side:g.side,vertices:g.v.length,triangles:g.f.length}))}
  return
 }
 const xyz=(i,j)=>o.v[rows[i][j]]
 const stations=[18,30,42].map((i,k)=>{
  const bot=xyz(i,0),top=xyz(i,2),[x,y]=mesh.a.rim(k*.5-.5,1)
  const actual=frame.map(top),target=g?.upper?.[k]
  const peak=xyz(i,1),dy=top[1]-bot[1],dz=top[2]-bot[2]
  const thickness=(dy*(peak[2]-bot[2])-dz*(peak[1]-bot[1]))/(E*Math.hypot(dy,dz))
  const goal=g?.thickness?.[k]
  if(goal!=null&&Math.abs(thickness-goal)>.0001&&!limited.includes('lashH'+(k+1)*25))limited.push('lashH'+(k+1)*25)
  return {upper:actual,thickness,width:(top[1]-bot[1])/E,depth:(xyz(i,1)[2]-mesh.a.at(x,y))/E,
    errorPx:target?Math.hypot(...target.map((a,j)=>a-actual[j])):null}
 })
 const tip=frame.map(xyz(rows.length-1,0))
 const tufts=(g?.tufts||[]).map(t=>{
  const key='tuft'+t.index,u=q[key+'U'],up=t.index<4,b=lab.lashProfile(q,a).at(u)
  const scale=E*(1-(up?.29:.87)*q.blink)
  const built=o.branches.find(v=>v.index===t.index)
  const tip=built?frame.map(o.v[built.end]):frame.map([b.x+scale*q[key+'X'],(up?b.y+.71*b.h:a.rim(2*u-1,-1)[1]+.003*E)+scale*q[key+'Y']])
  return {index:t.index,tip,errorPx:Math.hypot(...t.tip.map((a,j)=>a-tip[j]))}
 })
 const section=row=>row.map(i=>o.v[i])
 const sections={upper:[18,30,42].map(i=>section(rows[i])),corner:[4,8,12].map(i=>section(o.lashCorner[i]))}
 if(o.lashLower)sections.lower=[9,18,27].map(i=>section(o.lashLower[i]))
 const branches=o.branches.map(({index,kind,rings,end})=>({
  index,kind,root:rings[0].map(i=>o.v[i]),tip:frame.map(o.v[end]),tip3D:o.v[end]
 }))
 result.report.lashes={stations,sections,tufts,branches,branchPreset:g?.branchPreset??null,tip,tipErrorPx:g?.tip?Math.hypot(...g.tip.map((a,j)=>a-tip[j])):null,limited}
 result.report.mesh=save.counts(mesh)
}
const arcNames=['bridge','underside','philtrum','upperLip','lowerLip','chinReturn']
function checkArcs(arcs){
 requireThat(arcs&&typeof arcs==='object'&&Object.keys(arcs).length,'Expected one or more profile arcs')
 for(const [k,v] of Object.entries(arcs)){
  requireThat(arcNames.includes(k)&&Array.isArray(v)&&v.length>=3&&v.length<=96&&v.every(point),'Invalid profile arc')
  requireThat(v.every((q,i)=>!i||q[1]>v[i-1][1]),'Sort profile arc '+k+' downwards')
 }
 let last=-2
 for(const [i,k] of arcNames.entries())if(arcs[k]){
  const a=arcs[k][0],b=arcs[arcNames[last]]?.at(-1)
  if(b)requireThat(i===last+1?a[0]===b[0]&&a[1]===b[1]:a[1]>b[1],'Check join at '+k)
  last=i
 }
}
// Return the supporting edge at every sample. Evaluating the two vertex
// weights gives the projected depth derivative even off the centre plane.
function skinEdges(mesh,rows){
 const skin=mesh.objs[0],v=skin.v
 const polys=skin.f.map(f=>f.map(i=>v[i]))
 return rows.map(({y})=>{
  let z=-Infinity,edge
  for(const f of polys){
   for(let i=0;i<f.length+(f.length===4?1:0);i++){
    const a=i===4?f[0]:f[i],b=i===4?f[2]:f[(i+1)%f.length]
    if((a[1]>y)===(b[1]>y))continue
    const t=(y-a[1])/(b[1]-a[1]),h=a[2]+t*(b[2]-a[2])
    if(h>z){z=h;edge={z,a,b,t}}
   }
  }
  requireThat(edge,'Arc sample outside skin')
  return edge
 })
}
// Select observations in the frontal frame. Ignore the slide of the
// drawn jaw, lip corner and forehead, and never infer missing arcs from
// the silhouette when the agent has already identified visible paths.
function featureLines(j,p,target){
 const y0=j.profile[0][1],H=p.height,S=target.scale
 const lip=p.lipTrace?-lab.lipContact(p)(p.lipShift)/H:p.mouthAt
 const limit=lip+.18*(1-lip)
 const hidden=['bridge','hidden'].includes(j.upperProfile)||
  ((!j.upperProfile||j.upperProfile==='auto')&&j.estimated?.some(k=>k==='profile.bridge'||k==='bridge.start'))
 const masked=y=>y>0||y<=-limit*H||(hidden&&y>-.6*p.noseAt*H)
 const arcs={}
 for(const [k,path] of Object.entries(j.profileArcs||{bridge:j.silhouette||[]})){
  if(k==='chinReturn')continue
  const visible=path.filter(([,v])=>!masked((y0-v)/S))
  if(!j.profileArcs){
   for(const pt of visible){
    const t=(pt[1]-y0)/(H*S),f=(t-p.noseAt)/(lip-p.noseAt)
    const name=f<=0?'bridge':f<.42?'underside':f<.77?'philtrum':f<=1?'upperLip':'lowerLip'
    ;(arcs[name]??=[]).push(pt)
   }
  }else if(visible.length)arcs[k]=visible
 }
 const lock=[...(j.lock||[]),'noseAt','mouthAt','profileLipDrop',...lab.profileKeys.slice(18)]
 return {masked,job:{...j,profileMode:'features',lipCorner:undefined,lock,profileArcs:Object.keys(arcs).length?arcs:null}}
}
function traceProfile(j,base,target,palette){
 const guided=j.profileMode==='features'
 const arcs=j.profileArcs,[[x0,y0]]=j.profile,S=target.scale,dir=target.direction
 const rows=[{y:0}],groups={}
 for(const k of arcNames)if(arcs[k]){
  groups[k]=arcs[k].map(([x,y])=>rows.push({x:dir*(x-x0)/S,y:(y0-y)/S,k})-1)
 }
 const H=base.p.height
 requireThat(rows.every(a=>a.y<=.25*H&&a.y>-.98*H),'Check profile arc heights')
 const posed=j.profilePose==='expression'
 requireThat(posed||!base.p.mouthGap,'Trace the closed lips before opening the mouth')
 const locked=j.lock||[],keys=lab.profileKeys.filter(k=>!locked.includes(k))
 const params={...base.p}
 const joins={}
 for(const [k,a,b] of [['noseAt','bridge','underside'],['mouthAt','upperLip','lowerLip']]){
  if(guided||!arcs[a]&&!arcs[b])continue
  if(posed&&k==='mouthAt'){
   const y=(arcs[a]?.at(-1)||arcs[b][0])[1]
   if(!locked.includes('profileLipDrop'))params.profileLipDrop=(y-y0)/S-params.mouthAt*H
   joins[k]=y;continue
  }
  const y=(arcs[a]?.at(-1)||arcs[b][0])[1],v=(y-y0)/(H*S)
  requireThat(Math.abs(v-params[k])<.08,'Check front and profile alignment at '+k)
  if(!locked.includes(k))params[k]+=Math.max(-.014,Math.min(.014,v-params[k]))
  joins[k]=y
 }
 let mesh=lab.build(params,palette)
 const seam=m=>S*(Math.max(...m.oralEdge.map(q=>q[2]))-Math.min(...m.oralEdge.map(q=>q[2])))
 const requested=j.lipCorner?dir*(arcs.upperLip.at(-1)[0]-j.lipCorner[0]):null
 if(requested!==null)requireThat(requested>0&&requested<.26*S,'Check mouth corner direction or scale')
 const basis=lab.profileBasis(mesh.p)
 const scales=Object.fromEntries(keys.map(k=>[k,.023]))
 const inspect=m=>{
  const edges=skinEdges(m,rows),metrics={}
  for(const [k,indices] of Object.entries(groups)){
   const dx=indices.map(i=>(edges[i].z-edges[0].z-rows[i].x)*S*dir)
   metrics[k]={rmsPx:rms(dx),maxPx:Math.max(...dx.map(Math.abs)),dxPx:dx}
  }
  return {edges,metrics}
 }
 const initial=inspect(base),before=initial.metrics
 // Limit each local correction independently and keep reporting raw
 // residuals. The seed is fixed across iterations to avoid drift.
 const weak=j.estimated?.some(k=>['profile.generated','profile'].includes(k))
 const targets=rows.slice(1).map(({x},i)=>{
  const z=initial.edges[i+1].z-initial.edges[0].z
  return guided?z+(weak?.021:.032)*Math.tanh((x-z)/.048):x
 })
 for(let step=0;step<3;step++){
  const {edges}=inspect(mesh),p=mesh.p
  const coeff=edges.map(({a,b,t})=>[...basis(a[0],a[1]).map(([k,w])=>[k,w*(1-t)]),...basis(b[0],b[1]).map(([k,w])=>[k,w*t])])
  // Keep opposing rims close in depth. A profile drawn at a different
  // height must not tip the small aperture away from the facial plane.
  const pairs=[]
  if(posed){
   const line=lab.lipLine(p)
   for(const f of [-.35,-.18,0,.18,.35]){
    const x=p.lipShift+p.mouth*f,hi=line.at(x,0),lo=line.at(x,1)
    const gap=hi-lo
    if(gap<1e-5)continue
    const residual=mesh.a.at(x,hi)-mesh.a.at(x,lo)-.52*gap
    const coeff=[...basis(x,hi),...basis(x,lo).map(([k,w])=>[k,-w])]
    pairs.push({residual,coeff,weight:1.6*Math.min(1,.055/gap)})

   }
  }
  const loss=q=>{
   const d=i=>edges[i].z+coeff[i].reduce((s,[k,w])=>s+w*((q[k]||0)-(p[k]||0)),0)
   // Stabilize both ends of the lip fit. In an expression the side
   // view may place the seam below the visible opening. Let the traced
   // rims carry fine relief instead of fitting a ripple under the lip.
   const ref=d(0),v=rows.slice(1).map(({x,k},i)=>(d(i+1)-ref-targets[i])*Math.sqrt((posed&&p.lipTrace&&['philtrum','chinReturn'].includes(k)?48:12)/groups[k].length))
   for(const {residual,coeff,weight} of pairs)v.push(weight*(residual+coeff.reduce((s,[k,w])=>s+w*((q[k]||0)-(p[k]||0)),0)))
   const b=lab.profileKeys.map(k=>q[k]||0)
   for(let i=1;i<b.length-1;i++)v.push((posed&&p.lipTrace&&i>=10&&i<=20?1.05:posed&&i>=10&&i<=17?.36:.15)*(b[i-1]-2*b[i]+b[i+1]))
   return v
  }
  const next=refine(p,scales,loss,locked,guided?.013:.001)
  if(requested!==null&&!locked.includes('cornerDepth'))next.cornerDepth=(p.cornerDepth||0)+(requested-seam(mesh))/S
  mesh=lab.build(next,palette)
  if(keys.every(k=>Math.abs((next[k]||0)-(p[k]||0))<.00004))break
 }
 const after=inspect(mesh).metrics
 const contact=posed?lab.lipContact(mesh.p):null
 const joinDyPx=Object.fromEntries(Object.entries(joins).map(([k,y])=>[k,y0+(k==='mouthAt'&&contact?-contact(mesh.p.lipShift):mesh.p[k]*H)*S-y]))
 const lipFit={}
 if(contact){
  const p=mesh.p,line=lab.lipLine(p)
  // Audit the actual skin vertices against a copy with both lip rolls
  // disabled. Profile and cheek volume are identical in the two samples.
  const carrier=lab.surface({...p,upperRoll:0,lowerRoll:0,lipOffset:0})
  const skin=mesh.objs[0],count=skin.lipEnd-skin.lipStart
  lipFit.lipRelief=['upper','lower'].map((name,side)=>{
   const sections=[]
   const [xL,yL]=line.rows[side][0]
   const left=mesh.oralEdge.findIndex(([x,y])=>Math.hypot(x-xL,y-yL)<1e-7)
   requireThat(left>=0,'Missing left lip corner')
   for(let j=3;j<=51;j+=2){
    const [x0,y0]=line.rows[side][j]
    const col=(left+(side?j:-j)+count)%count
    const [cx,cy]=mesh.oralEdge[col]
    requireThat(Math.hypot(cx-x0,cy-y0)<1e-7,'Misordered lip rim')
    let peakW=0,distanceW=0,firstStepW=null
    for(let i=1;i<=6;i++){
     const [x,y,z]=skin.v[skin.lipStart+col+i*count]
     const d=(side?-1:1)*(y-line.at(x,side))
     if(i===1)firstStepW=d
     const dz=z-carrier.rawZ(x,y)
     if(dz>peakW){peakW=dz;distanceW=d}
    }
    sections.push({j,x0,peakW,distanceW,firstStepW})
   }
   return {name,sections}
  })
  lipFit.lipRegistration=Array.from({length:9},(_,i)=>{
   const x=p.lipShift+(i-4)*p.mouth*.10,hi=line.at(x,0),lo=line.at(x,1),y=contact(x)
   return {xW:x,upperW:hi,lowerW:lo,contactW:y,outsideW:Math.max(lo-y,y-hi,0),depthDeltaW:mesh.a.at(x,hi)-mesh.a.at(x,lo)}
  })
 }
 const seamPx=requested===null?null:{requested,before:seam(base),after:seam(mesh)}
 return {mesh,report:{before,after,joinDyPx,...lipFit,seamPx,atLimit:keys.filter(k=>Math.abs(mesh.p[k]||0)>=.03999)}}
}
// Only schema labels may reach a report or an editable job.
const estimatedLabels=[...fit.keys,'bridge.start','profile','profile.generated','profile.forehead',
 'profile.bridge','profile.iris','profile.chin','profile.nose','profile.mouth','profile.lip',
 'silhouette','jawline','eyelids','mouthPaths','earPaths','profile.ear','profile.jaw',...arcNames,...arcNames.map(k=>'profile.'+k)]
const contract={
 frontJob:{format:'face-landmarks/v1',required:['format','points'],optional:[...Object.keys(ear.spec),...Object.keys(lashSpec),'parameters','palette','eyelids','eyeControls','mouthPaths','mouthControls','jawline','refineEye','estimated','lock','depthPrior'],depthPrior:'auto unless off, no profile input'},
 format:'face-pair/v1',required:['format','points','profile'],profilePolicy:'features by default. Use exact only on explicit request for a full side fit. Exact requires silhouette.',
 coordinates:'Upright pixels, x right y down. Front points on screen right except left. Side may face either way.',
 points: Object.fromEntries(fit.keys.map((k,i)=>[k,fit.hints[i]])),
 profile:['bridge at eye level','visible near iris center at that height','lowest chin'],
 optional:{...ear.spec,...lashSpec,profileMode:['features','exact'],silhouette:'4..128 [x,y] samples along side skin from brow through nose and lips to just above chin, sorted by y',
 depthPrior:['auto','off'],profilePose:'rest (default) or expression for matching front and side apertures',mouthPaths:'Six pixel paths, top L to R then bottom L to R, shared corners, 3..2500 samples per arc',eyeControls:'12 pixel points, 6 knots then 6 quadratic handles',mouthControls:'12 pixel points, 6 knots then 6 quadratic handles',refineEye:'boolean, refine the six eyelid curves',upperProfile:['auto','hidden','forehead','bridge','observed'],lipCorner:'[x,y] rear end of side mouth seam at rest, requires both lip arcs. Soft constraint, capped for cheek volume',profileArcs:{order:arcNames,input:'Optional named [x,y] paths, 3..96 points each, y increasing. Share exact endpoints. For parted lips use profilePose=expression with mouth paths. Nose tip joins bridge/underside. Lip contact joins upperLip/lowerLip.'},jawline:'2..128 right cheek and jaw contour samples from eye level down',eyelids:'6 pixel paths, upper then lower, each in 3 sections inner to outer, 3..2500 points each',estimated:estimatedLabels,palette:[0,13],parameters:bounds,lock:'array of parameter names excluded from contour refinement'},
 lineJob:{format:'face-lines/v1',frame:'left and right pixel points at eye height',parameters:'base fit parameters',editDefaults:lashSpec.editDefaults,input:'lashGuide, eyelids or eyeControls, mouthPaths or mouthControls, earPaths or earControls (at least one)'},defaults,lineOrder:{knots:['left','upper1','upper2','right','lower1','lower2'],segments:lab.lipLinks,controls:'Six knots then one quadratic handle per segment. For eye left means inner. Controls override paths. Paths remain scoring targets.'},conditionalOutputs:{lines:'Lines.svg, Edit.json',profileArcs:'Profile.svg'},outputs:['Fit.json','Fit.glb','Fit.obj','Report.json','Preview.png']
}
const requireThat=(condition,message)=>{if(!condition)throw Object.assign(new Error(message),{publicReason:message})}
const point=v=>Array.isArray(v)&&v.length===2&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1e7)
// Generated handles are measurements, not instructions to change the solver.
// Only accept the same bounded pixel data that the editor can generate.
function resolveEdits(job){
 if(job?.editDefaults===undefined)return job
 const {editDefaults,...j}=job
 const valid=ok=>requireThat(ok,'Invalid generated edit controls')
 valid(editDefaults&&typeof editDefaults==='object'&&!Array.isArray(editDefaults))
 for(const [key,v] of Object.entries(editDefaults)){
  if(key==='lashGuide'){
   valid(v&&typeof v==='object'&&Object.keys(v).length===2&&point(v.tip)&&
    Array.isArray(v.upper)&&v.upper.length===3&&v.upper.every(point))
  }else{
   valid(['eyeControls','mouthControls','earControls'].includes(key)&&
    Array.isArray(v)&&v.length===12&&v.every(point))
  }
  if(require('node:util').isDeepStrictEqual(j[key],v))delete j[key]
 }
 return j
}
function validate(j){
 j=resolveEdits(j)
 if(Object.hasOwn(j??{},'body'))requireThat(false,'Add body to a copy of the solved Fit.json and run Wrap/fit.cjs')
 if(j){
  ear.validate(j);checkLashGuide(j.lashGuide)
  const id=j.parameters?.lashPreset
  if(id!=null)requireThat(Number.isInteger(id)&&id>=0&&id<=12,'lashPreset must be 0..12')
  requireThat(!(id&&j.lashGuide),'Set lashPreset to 0 for lashGuide fitting')
 }
 if(j?.frame)requireThat(Object.keys(j.frame).every(k=>k==='left'||k==='right'),'Unexpected frame field')
 if(j?.points)requireThat(Object.keys(j.points).every(k=>fit.keys.includes(k)),'Unexpected landmark')
 if(j?.format==='face-lines/v1'){
  for(const k of Object.keys(j))requireThat([...Object.keys(ear.spec),...Object.keys(lashSpec),'format','frame','palette','parameters','eyelids','mouthPaths','eyeControls','mouthControls','refineEye','lock'].includes(k),'Unknown field')
  requireThat(point(j.frame?.left)&&point(j.frame?.right)&&j.frame.right[0]>j.frame.left[0],'Expected frame.left and frame.right')
  requireThat(j.lashGuide||j.earControls||j.earPaths?.some(Boolean)||j.eyelids||j.eyeControls||j.mouthControls||j.mouthPaths,'Expected eye or mouth lines')
  fit.transform(j.frame)
 }else{
 const front=j?.format===contract.frontJob.format
 requireThat(front||j?.format===contract.format,'Expected face-pair/v1 or face-landmarks/v1')
 if(front)for(const k of Object.keys(j))requireThat(contract.frontJob.required.includes(k)||contract.frontJob.optional.includes(k),'Invalid front field')
 for(const k of Object.keys(j))requireThat(contract.required.includes(k)||Object.hasOwn(contract.optional,k),'Unknown field')
 for(const k of fit.keys)requireThat(point(j.points?.[k]),'Invalid front landmark '+k)
 requireThat(j.points.right[0]>j.points.left[0]&&j.points.chin[1]>j.points.left[1]&&j.points.outer[0]>j.points.inner[0]&&j.points.upper[1]<j.points.lower[1],'Check front axis, eye and chin order')
 if(!front)requireThat(Array.isArray(j.profile)&&j.profile.length===3&&j.profile.every(point),'Expected bridge, iris, chin')
 for(const [k,n] of [['silhouette',4],['jawline',2]]){
  if(j[k]===undefined&&(k==='jawline'||j.profileMode!=='exact'))continue
  const v=j[k]
  requireThat(Array.isArray(v)&&v.length>=n&&v.length<=128&&v.every(point),'Invalid '+k)
  requireThat(v.every((q,i)=>!i||q[1]>v[i-1][1]),'Sort '+k+' from top to bottom')
 }
 if(j.profileMode!==undefined)requireThat(contract.optional.profileMode.includes(j.profileMode),'Invalid profileMode')
 if(j.depthPrior!==undefined)requireThat(contract.optional.depthPrior.includes(j.depthPrior),'Invalid depthPrior')
 if(j.profileArcs!==undefined)checkArcs(j.profileArcs)
 if(j.profilePose!==undefined)requireThat(j.profilePose==='rest'||(j.profilePose==='expression'&&(j.mouthPaths||j.mouthControls)&&!j.lipCorner),'Expression profile requires mouth lines and no rest lipCorner')
 if(j.lipCorner!==undefined)requireThat(point(j.lipCorner)&&j.profileArcs?.upperLip&&j.profileArcs?.lowerLip,'Expected lip corner and both lip arcs')
 }
 if(j.eyelids!==undefined)requireThat(Array.isArray(j.eyelids)&&j.eyelids.length===6&&j.eyelids.every(a=>Array.isArray(a)&&a.length>=3&&a.length<=2500&&a.every(point)),'Expected six eyelid paths')
 if(j.refineEye!==undefined)requireThat(typeof j.refineEye==='boolean','Expected boolean refineEye')
 for(const key of ['eyeControls','mouthControls'])if(j[key]!==undefined)requireThat(Array.isArray(j[key])&&j[key].length===12&&j[key].every(point),'Expected 12 points in '+key)
 if(j.mouthPaths!==undefined){
  const paths=j.mouthPaths
  requireThat(Array.isArray(paths)&&paths.length===6&&paths.every(a=>Array.isArray(a)&&a.length>=3&&a.length<=2500&&a.every(point)),'Expected six mouth paths')
  for(const [i,j,end] of [[0,1],[1,2],[3,4],[4,5],[0,3,'left'],[2,5,'right']]){
   const a=paths[i].at(end==='left'?0:-1),b=paths[j].at(end==='right'?-1:0)
   requireThat(Math.hypot(a[0]-b[0],a[1]-b[1])<1e-4,'Share mouth knots at segments '+i+' and '+j)
  }
 }
 if(j.palette!==undefined)requireThat(lab.validPalette(j.palette)===j.palette,'Invalid palette')
 if(j.parameters!==undefined)requireThat(j.parameters&&typeof j.parameters==='object'&&!Array.isArray(j.parameters),'Invalid parameters')
 for(const [k,v] of Object.entries(j.parameters||{}))requireThat(Object.hasOwn(bounds,k)&&Number.isFinite(v)&&(k==='lashSolid'&&v===0||v>=bounds[k][0]&&v<=bounds[k][1]),'Invalid parameter')
 if(j.lock!==undefined)requireThat(Array.isArray(j.lock)&&j.lock.every(k=>typeof k==='string'&&Object.hasOwn(bounds,k)),'Invalid parameter lock')
 if(j.upperProfile!==undefined)requireThat(contract.optional.upperProfile.includes(j.upperProfile),'Invalid upperProfile')
 if(j.estimated!==undefined)requireThat(Array.isArray(j.estimated)&&j.estimated.every(k=>estimatedLabels.includes(k)),'Invalid estimated labels')
}
// Bounded, damped least squares. Penalize departure from the fitted carrier.
// Each step must reduce the regularized error, including when a bound is reached.
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0)
function refine(initial,scales,loss,lock=[],penalty=.006){
 const keys=Object.keys(scales).filter(k=>!lock.includes(k)),n=keys.length
 if(!n)return initial
 const residual=p=>loss(p).concat(keys.map(k=>penalty*((p[k]??defaults[k])-(initial[k]??defaults[k]))/scales[k]))
 let p=initial,r=residual(p)
 for(let it=0;it<4;it++){
  const J=keys.map(k=>{
   const step=((p[k]??defaults[k])>=bounds[k][1]-.01?-1:1)*.01
   const y=residual(lab.limit({...p,[k]:(p[k]??defaults[k])+scales[k]*step}))
   return y.map((v,i)=>(v-r[i])/step)
  })
  const A=J.map((v,i)=>J.map((u,j)=>dot(u,v)+(i===j?.00001:0)).concat(-dot(v,r)))
  for(let i=0;i<n;i++){
   const pivot=A[i][i]
   for(let k=i;k<=n;k++)A[i][k]/=pivot
   for(let j=0;j<n;j++)if(j!==i){
    const a=A[j][i]
    for(let k=i;k<=n;k++)A[j][k]-=a*A[i][k]
   }
  }
  let accepted=false
  for(const t of [1,.5,.25]){
   const q={...p}
   keys.forEach((k,i)=>q[k]=(p[k]??defaults[k])+scales[k]*t*A[i][n])
   const next=lab.limit(q),v=residual(next)
   if(dot(v,v)+1e-10<dot(r,r)){p=next;r=v;accepted=true;break}
  }
  if(!accepted)break
 }
 return p
}
const rms=a=>a.length?Math.sqrt(dot(a,a)/a.length):null
// Quantify inward sag relative to the chord spanning each cheek section.
// Sample the generating surface, outside the slit, across several heights.
function cheekCheck(mesh){
 const {p,a}=mesh,r=p.mouth/2,limit=lab.cornerLimit(p)
 const sections=[-.080,-.035,0,.035,.080].map(dy=>{
  const y=-p.height*p.mouthAt+p.smile+dy
  const lo=.77*r,hi=Math.min(r+.29,3.3*r,.88*lab.width(y/p.height,p))
  if(hi<=lo)return null
  const start=a.rawZ(lo,y),end=a.rawZ(hi,y)
  let sag=0
  for(let i=1;i<32;i++){
   const t=i/32
   sag=Math.max(sag,start+t*(end-start)-a.rawZ(lo+(hi-lo)*t,y))
  }
  return {dy,lo,hi,sag}
 }).filter(Boolean)
 return {units:'front half-width',depth:p.cornerDepth||0,limit,limited:(p.cornerDepth||0)>=limit-1e-8,
  cheekPad:p.cheekPad||0,maxSag:Math.max(0,...sections.map(s=>s.sag)),sections}
}
// Use the pre-fill bridge as a virtual registration mark. A recessed root
// must not translate every measured point from the tip to the chin.
function fillUpper(j,fitted,ys,palette){
 const mode=j.upperProfile??'auto',labels=j.estimated||[],params=j.parameters||{}
 const auto=mode==='auto'
 const forehead=mode==='hidden'||mode==='forehead'||(auto&&(labels.includes('profile.forehead')||!ys.some(([,y])=>y>.23)))
 const bridge=mode==='hidden'||mode==='bridge'||(auto&&['profile.bridge','bridge.start'].some(k=>labels.includes(k)))
 const value=(k,use)=>mode==='observed'?0:params[k]??(use&&!j.lock?.includes(k)?1:0)
 const hiddenFore=value('hiddenFore',forehead),hiddenRoot=value('hiddenRoot',bridge)
 const rootReach=params.rootReach??lab.details.rootReach
 const from=hiddenRoot?-rootReach*fitted.p.height*fitted.p.noseAt:.23,to=hiddenFore?1.35:.53
 const active=!!(hiddenFore||hiddenRoot)
 const masked=y=>active&&y>from&&y<to
 const mesh=active?lab.build({...fitted.p,hiddenFore,hiddenRoot,rootReach},palette):fitted
 const datum=skinEdges(fitted,[{y:0}])[0].z
 const info={mode,hiddenFore,hiddenRoot,datum,estimatedY:active?[from,to]:null,excluded:ys.filter(([,y])=>masked(y)).length}
 return {mesh,masked,info}
}
function lineReport(input,mesh,frame,warnings){
 const report=lines.measure(input,mesh,frame)
 for(const [name,v] of Object.entries(report)){
  if(v.limits.length)warnings.push(name+'_line_limited')
  const tol=Math.max(1.5,.009*frame.W)
  if(v.reverseMaxPx>tol||v.segments.some(s=>s.maxPx>tol))warnings.push('check_'+name+'_lines')
 }
 return report
}
function solve(j){
 j=resolveEdits(j)
 if(j?.parameters?.lashSolid===0)j={...j,parameters:{...j.parameters,lashSolid:1}}
 if(j?.parameters&&j.parameters.ears===undefined&&Object.keys(j.parameters).some(k=>k in lab.earRanges))j={...j,parameters:{...j.parameters,ears:1}}
 const result=solveFace(j)
 const autoLash=j.format!=='face-lines/v1'&&j.profileMode!=='exact'
 if(j.lashGuide||autoLash){
  const fixed=[...Object.keys(j.parameters||{}),...(j.lock||[])]
  const match=priorDepth.lashes(result.mesh.p,fixed)
  result.mesh=lab.build(match.p,result.mesh.palette)
  applyLashGuide(j,result)
  if(result.report.lashes){
   result.report.lashes.presetId=result.mesh.p.lashPreset||match.id
   if(!result.mesh.p.lashPreset)result.report.lashes.branchPreset??=match.id
  }
 }else applyLashGuide(j,result)
 const sideEar=j.earPlacement==='side'
 const observed=(sideEar||j.earView!=='side')&&(j.earControls||j.earPaths?.some(Boolean))
 const fresh=j.format!=='face-lines/v1'
 if(observed||(j.parameters?.ears??fresh)){
  let selection={source:'manual'}
  if(observed){
   ear.adjust(j,result)
   selection={source:'curves'}
   // A frontal tracing observes width and height but cannot fix depth.
   if(fresh&&!sideEar){
    const fixed=[...Object.keys(j.parameters||{}),...(j.lock||[])]
    const p=result.mesh.p
    const match=priorDepth.presetEar({...p,earTrace:0},{fixed:[...fixed,'earPoint','earLength','earHeight','earY']})
    const fields=match.report.fields||[]
    if(fields.length){
     const next={...p,...Object.fromEntries(fields.map(k=>[k,match.p[k]]))}
     // Keep the inferior attachment at the preset jaw even if the
     // observed front curves move the lowest knot across the ear.
     if(fields.includes('earBase')){
      const seed=lab.limit(require('./library.json').faces[match.report.presetId-1].p)
      priorDepth.anchorEar(next,seed,fields.includes('earReach'))
     }
     result.mesh=lab.build(next,result.mesh.palette)
     selection.depthPreset=match.report.presetId
     selection.depthFields=fields
    }
   }
  }else if(fresh){
   const match=priorDepth.presetEar(result.mesh.p,{fixed:[...Object.keys(j.parameters||{}),...(j.lock||[])]})
   result.mesh=lab.build(match.p,result.mesh.palette)
   selection=match.report
  }
  ear.place(j,result)
  const {mesh,report}=result
  report.mesh=save.counts(mesh)
  report.auricle={...selection,placement:sideEar?'side':selection.source==='manual'?'manual':'preset',sideIgnored:!sideEar&&!!(j.earSide||j.earView==='side'),roundSamples:9,pointedSamples:2,curves:6,rootVertices:36,thicknessScale:mesh.p.earThickness,baseDepth:mesh.p.earBase,cutDepth:mesh.p.neckCut,riseH:mesh.p.jawRise}
 }
 return result
}
function solveFace(j){
 validate(j)
 if(j.format==='face-lines/v1'){
  const frame=fit.transform(j.frame),input=lines.prepare(j,frame),warnings=[]
  let p=lab.limit(j.parameters)
  if(input.eye)p=lines.eyeFit(p,input.eye,j.lock)
  if(input.mouth)p=lines.fitMouth(p,input.mouth)
  const mesh=lab.build(p,j.palette??0)
  const report={format:'face-check/v1',frontHalfWidth:frame.W,mesh:save.counts(mesh),warnings,lines:lineReport(input,mesh,frame,warnings)}
  return {mesh,input,report}
 }
 const palette=j.palette??0,guess=fit.fit(j.points,lab.limit({...j.parameters,hiddenRoot:0,hiddenFore:0})),frame=fit.transform(j.points)
 const input=lines.prepare(j,frame)
 let p=guess.p
 if(input.eye&&(j.eyeControls||j.refineEye))p=lines.eyeFit(p,input.eye,j.lock)
 else if(j.eyelids)p=reader.paths(j.eyelids.map(s=>s.map(pt=>frame.unmap(pt))),p)
 if(j.format===contract.frontJob.format){
  const jaw=(j.jawline||[]).map(q=>frame.unmap(q))
  requireThat(jaw.every(([x,y])=>x>0&&y<=0&&y> -p.height),'Jaw outside front lower face')
  const jawDiff=q=>jaw.map(([x,y])=>lab.width(y/q.height,q)-x)
  if(jaw.length)p=refine(p,{taper:.06,jaw:.56,chinEase:.02,chinRound:.29,jawArc:.014,faceArc:.014},jawDiff,j.lock)
  if(input.mouth)p=lines.fitMouth(p,input.mouth)
  const result=j.depthPrior==='off'?{p,report:{mode:'off',views:['front'],profileEstimated:true}}:
   priorDepth.frontal(p,{fixed:[...Object.keys(j.parameters||{}),...(j.lock||[])]})
  const mesh=lab.build(result.p,palette),f=fit.evaluate(j.points,mesh.p)
  const warnings=[],cheek=cheekCheck(mesh)
  const jawDxPx=jawDiff(mesh.p).map(x=>x*frame.W)
  if(guess.limited.length)warnings.push('front_clamped')
  if(f.rms>.025*frame.W)warnings.push('check_front_points')
  if(rms(jawDxPx)>.024*frame.W)warnings.push('check_jaw')
  if(cheek.maxSag>.009)warnings.push('check_cheek_sag')
  const report={format:'face-check/v1',frontHalfWidth:frame.W,estimated:[...new Set([...(j.estimated||[]),'profile'])],
   depthPrior:result.report,clamped:guess.limited,warnings,cheekCheck:cheek,mesh:save.counts(mesh),
   after:{frontRmsPx:f.rms,frontErrorPx:Object.fromEntries(fit.keys.map((k,i)=>[k,f.errors[i]])),
    jawDxPx,jawRmsPx:rms(jawDxPx),profileRmsPx:null}}
  if(Object.keys(input).length)report.lines=lineReport(input,mesh,frame,warnings)
  return {mesh,report,input}
 }
 const posed=j.profilePose==='expression'
 if(posed)p=lines.fitMouth(p,input.mouth)
 const start=lab.build(p,palette),target=side.target(p,...j.profile),[[x0,y0]]=j.profile
 const guided=j.profileMode!=='exact'
 const ys=(j.silhouette||[]).map(([x,y])=>[(x-x0)*target.direction/target.scale,(y0-y)/target.scale])
 const jaw=(j.jawline||[]).map(q=>frame.unmap(q))
 requireThat(guided||ys.every(([,y])=>y> -p.height&&y<1.65),'Profile height outside face')
 requireThat(jaw.every(([x,y])=>x>0&&y<=0&&y> -p.height),'Jaw outside front lower face')
 const jawDiff=q=>jaw.map(([x,y])=>lab.width(y/q.height,q)-x)
 const profileDiff=q=>{
  const f=lab.surface(q),base=f.rawZ(0,0)
  return ys.map(([x,y])=>f.rawZ(0,y)-base-x)
 }
 if(jaw.length)p=refine(p,{taper:.06,jaw:.56,chinEase:.02,chinRound:.29,jawArc:.014,faceArc:.014},jawDiff,j.lock)
 // Finish the visible frontal contours first. Estimate only unspecified
 // transverse controls, then fit the observed profile and iris separation.
 const depth=j.depthPrior==='off'?null:(guided?priorDepth.frontal:priorDepth.infer)(p,{
  fixed:[...Object.keys(j.parameters||{}),...(j.lock||[])],
  corner:guided||!j.lipCorner&&(posed||!input.mouth)
 })
 if(depth)p=depth.p
 // Additional polar depth controls opt in by presence. Preserve legacy fits.
 const polar={}
 for(const k of ['foreSweep','foreBulge','chinTipZ'])if(Object.hasOwn(j.parameters||{},k))polar[k]=k==='foreSweep'?.54:.085
 if(!guided)p=refine(p,{...polar,nose:.056,lipSet:.074,chinSet:.097,midSet:.062,bridgeBend:.017,browSet:.043,foreSet:.06},profileDiff,j.lock)
 const eyeSeed=p.orbitZ
 if(!j.lock?.includes('orbitZ'))p=(guided?priorDepth.guideEye(side,p,target.distance,j.estimated):side.solve(p,target.distance)).p
 const guide=guided?featureLines(j,p,target):null,observed=guide?.job||j
 const coarse=lab.build(p,palette),local=observed.profileArcs?traceProfile(observed,coarse,target,palette):null
 const fitted=local?.mesh||coarse
 const {mesh,masked,info}=guided?{mesh:fitted,masked:guide.masked,info:{
  mode:depth?'preset':'base',datum:skinEdges(fitted,[{y:0}])[0].z,estimatedY:null,
  excluded:ys.filter(([,y])=>guide.masked(y)).length
 }}:fillUpper(j,fitted,ys,palette)
 if(local&&info.estimatedY){
  for(const [k,path] of Object.entries(j.profileArcs)){
   const rows=path.map(([x,y])=>({y:(y0-y)/target.scale,x}))
   for(const [name,m] of [['before',coarse],['after',mesh]]){
    const edges=skinEdges(m,rows)
    const ref=name==='after'?info.datum:skinEdges(m,[{y:0}])[0].z
    const dxPx=rows.map(({x,y},i)=>masked(y)?null:x0-x+(edges[i].z-ref)*target.direction*target.scale)
    const valid=dxPx.filter(Number.isFinite)
    local.report[name][k]={dxPx,rmsPx:rms(valid),maxPx:valid.length?Math.max(...valid.map(Math.abs)):null}
   }
  }
 }
 // Audit the actual projected mesh using cross-sections independent of the optimization.
 function assess(m){
  const f=fit.evaluate(j.points,m.p),e=side.measure(m)
  const cut=y=>{
   const segments=side.segments(m.objs[0],y)
   requireThat(segments.length>0,'No skin at profile sample')
   return Math.max(...segments.map(s=>s[1][0]))
  }
  const ref=m===mesh?info.datum:cut(0),dx=ys.map(([x,y])=>masked(y)?null:(cut(y)-ref-x)*target.direction*target.scale)
  const jawDx=jawDiff(m.p).map(v=>v*frame.W)
  return {frontRmsPx:f.rms,frontErrorPx:Object.fromEntries(fit.keys.map((k,i)=>[k,f.errors[i]])),jawRmsPx:rms(jawDx),jawDxPx:jawDx,profileRmsPx:rms(dx.filter(Number.isFinite)),profileDxPx:dx,irisGapErrorPx:e?(ref-e.center-target.distance)*target.scale:null}
 }
 const before=assess(start),after=assess(mesh)
 const warnings=[]
 if(posed)guess.limited=guess.limited.filter(k=>!['smile','mouthAt','mouth'].includes(k))
 if(guess.limited.length)warnings.push('front_clamped')
 if(after.irisGapErrorPx===null||Math.abs(after.irisGapErrorPx)>.018*target.scale)warnings.push('check_profile_iris')
 if(after.profileRmsPx>.024*target.scale)warnings.push('check_profile_contour')
 if(after.frontRmsPx>.025*frame.W)warnings.push('check_front_points')
 if(after.jawRmsPx>.024*frame.W)warnings.push('check_jaw')
 for(const k of ['frontRmsPx','jawRmsPx','profileRmsPx'])if(after[k]>before[k]+.25)warnings.push('worse_'+k)
 const report={format:'face-check/v1',units:'input pixels, fitted samples only',estimated:j.estimated||[],frontHalfWidth:frame.W,profileScale:target.scale,before,after,clamped:guess.limited,warnings,mesh:save.counts(mesh)}
 report.depthPrior=depth?{mode:'auto',...depth.report}:{mode:'off'}
 report.profileMode=guided?'features':'exact'
 if(guided)report.sideGuidance={eyeSeed,eyeFinal:mesh.p.orbitZ,arcs:Object.fromEntries(Object.entries(observed.profileArcs||{}).map(([k,v])=>[k,v.length])),chin:'scale only',excluded:['forehead','chinReturn','lipCorner'],residuals:'raw observations, not optimization targets'}
 // Residuals to a stylized side drawing are diagnostic, not a
 // demand to override the preset seed or switch to the exact solver.
 if(guided)report.sideGuidance.differences=[]
 report.upperProfile=info
 if(!guided&&after.profileRmsPx===null)warnings.push('no_measured_profile')
 const cheek=report.cheekCheck=cheekCheck(mesh)
 if(cheek.maxSag>.009)warnings.push('check_cheek_sag')
 if(cheek.limited)warnings.push('corner_depth_limited')
 if(local){
  report.profileArcs={...local.report,coarseFrontRmsPx:assess(coarse).frontRmsPx}
  for(const [k,v] of Object.entries(local.report.after))if(v.rmsPx>local.report.before[k].rmsPx+.05||v.maxPx>.008*target.scale)warnings.push('check_arc_'+k)
  const s=local.report.seamPx
  if(s&&Math.abs(s.after-s.requested)>.01*target.scale)warnings.push('check_lip_corner')
  if(local.report.atLimit.length)warnings.push('arc_limit')
  if(local.report.lipRegistration?.some(v=>v.outsideW*frame.W>.25))warnings.push('check_lip_registration')
 }
 if(guided){
  const cues=report.sideGuidance.differences
  for(const w of warnings){
   if(w==='check_profile_iris'||w==='check_profile_contour'||w.startsWith('check_arc_'))cues.push(w)
  }
  report.warnings=warnings.filter(w=>!cues.includes(w))
  if(after.irisGapErrorPx===null)report.warnings.push('no_visible_iris')
  if(local)for(const [k,v] of Object.entries(local.report.after)){
   if(v.rmsPx>local.report.before[k].rmsPx+.05)report.warnings.push('worse_arc_'+k)
  }
 }
 const final=input.mouth&&!posed?lab.build(lines.fitMouth(mesh.p,input.mouth),palette):mesh
 if(Object.keys(input).length){
  report.lines=lineReport(input,final,frame,report.warnings)
  if(input.mouth){
   report.profilePose=posed?'expression':'base before front expression'
   report.expressionFrontRmsPx=fit.evaluate(j.points,final.p).rms

   report.mesh=save.counts(final)
  }

 }
 return {mesh:final,report,coarse,rest:mesh,input,observed}
}
// Draw the actual skin envelope in the same image coordinate frame.
// No paths or source image data are embedded in this diagnostic.
function comparison(j,m0,m1,scale,info){
 const [[x,y],[u]]=j.profile,dir=Math.sign(x-u)
 const paths=arcNames.filter(k=>j.profileArcs[k]).map(k=>j.profileArcs[k])
 const pts=paths.flat(),lo=pts[0][1],hi=pts.at(-1)[1]
 const yy=Array.from({length:361},(_,i)=>lo+(hi-lo)*i/360)
 const trace=m=>{
  const [ref,...samples]=skinEdges(m,[{y:0},...yy.map(v=>({y:(y-v)/scale}))])
  return samples.map((s,i)=>[x+(s.z-(m===m1?info.datum:ref.z))*dir*scale,yy[i]])
 }
 const old=trace(m0),now=trace(m1)
 const xs=[...pts,...old,...now].map(a=>a[0]),l=Math.min(...xs),r=Math.max(...xs)
 const k=900/(hi-lo),w=Math.max(340,Math.ceil((r-l)*k)+80)
 const A=['<svg xmlns="http://www.w3.org/2000/svg" width="'+(w*2)+'" height="1010" viewBox="0 0 '+(w*2)+' 1010"><rect width="100%" height="100%" fill="#f6f7fa"/>']
 for(const [i,line] of [old,now].entries()){
  const map=([a,b])=>[i*w+40+(a-l)*k,76+(b-lo)*k].map(q=>q.toFixed(2)).join(',')
  const path=(arr,c,t)=>A.push('<polyline points="'+arr.map(map).join(' ')+'" fill="none" stroke="'+c+'" stroke-linejoin="round" stroke-width="'+t+'"/>')
  A.push('<text x="'+(i*w+w/2)+'" y="42" text-anchor="middle" font-family="sans-serif" font-size="20">'+(i?'Refined':'Initial')+' / mesh in black</text>')
  paths.forEach((p,n)=>{
   const range=info.estimatedY
   const visible=p.filter(([,v])=>!range||(y-v)/scale<=range[0]||(y-v)/scale>=range[1])
   if(visible.length>1)path(visible,n%2?'#5494fc':'#f27159',7)
  })
  path(line,'#192332',2)
 }
 return A.join('')+'</svg>'
}
function editJob(job,report){
 const edit={...resolveEdits(job)},generated={}
 const offer=(key,value)=>{
  if(edit[key]!==undefined)return
  edit[key]=value
  generated[key]=structuredClone(value)
 }
 for(const [k,v] of Object.entries(report.lines||{}))offer(k+'Controls',v.controls)
 if(report.lashes?.stations)offer('lashGuide',{upper:report.lashes.stations.map(v=>v.upper),tip:report.lashes.tip})
 if(report.ear)offer('earControls',report.ear.controls)
 if(Object.keys(generated).length)edit.editDefaults=generated
 return edit
}
function run(j,dir){
 const {mesh,report,coarse,rest,input,observed}=solve(j)
 if(dir){
  const variants=save.variants(mesh,lab)
  if(mesh.p.lipTrace)for(const v of variants)lines.auditLip(v.model)
  report.morphs=variants.map(k=>k.name)
  const files={'Fit.json':save.preset(mesh),'Fit.glb':save.glb(mesh,variants),'Fit.obj':save.obj(mesh),'Report.json':JSON.stringify(report,null,2),'Preview.png':require('./preview.cjs')(mesh)}
  const hasLines=Object.keys(report.lines||{}).length>0
  if(hasLines)files['Lines.svg']=lines.svg(input,report.lines)
  if(report.ear)files['Ear.svg']=ear.plot(report.ear,j.earPaths)
  if(hasLines||report.ear||report.lashes?.stations)files['Edit.json']=JSON.stringify(editJob(j,report),null,2)
  if(observed?.profileArcs&&new Set(Object.values(observed.profileArcs).flat().map(q=>q[1])).size>1)files['Profile.svg']=comparison(observed,coarse,rest,report.profileScale,report.upperProfile)
  fs.mkdirSync(dir,{recursive:false})
  for(const [name,data] of Object.entries(files))fs.writeFileSync(path.join(dir,name),data,{flag:'wx'})
 }
 return report
}
if(require.main===module){
 try{
  const [src,dir]=process.argv.slice(2)
  if(!src)throw Error('Usage: node agent.cjs --schema | JOB.json [NEW_DIRECTORY] | - [NEW_DIRECTORY]')
  const result=src==='--schema'?contract:run(JSON.parse(fs.readFileSync(src==='-'?0:src,'utf8').replace(/^\uFEFF/,'')),dir)
  console.log(JSON.stringify({ok:true,result}))
 }catch(e){console.error(JSON.stringify({ok:false,error:e.publicReason||(e instanceof SyntaxError?'Invalid job JSON':e.code?'Cannot read input or write new output directory':'Check job format, landmarks and fitting curves')}));process.exitCode=1}
}
module.exports={contract,validate,solve,run,cheekCheck}

