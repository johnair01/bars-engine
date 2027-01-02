'use strict'
const {lab,fit,side}=require('./face.cjs')
const point=q=>Array.isArray(q)&&q.length===2&&q.every(v=>Number.isFinite(v)&&Math.abs(v)<1e7)
const spec={earPlacement:'preset (default). Use side only if the user explicitly requests ear placement from a calibrated side image.',earSide:'Calibrated profile pixel points {root, rim?, lobe?, jaw?}. Use the anterior ear attachment at mid height, rearmost helix, bottom of lobe, and under-jaw/neck junction. Supply alongside front earPaths, or use side earPaths alone. Omit occluded landmarks.',earPaths:'Six clockwise pixel paths on screen right from mid root, upper helix, tip, outer lower rim, lobe, inner lobe. 3..512 points per arc or null for occluded arcs. On new images omit paths and controls or use six nulls for hidden ears. The closest round ear preset is used unless earPoint is specified.',earControls:'Six pixel knots in the same order followed by six quadratic handles. Replaces paths as input.',earView:'front (default) or side (requires profile, posterior is local right)'}
function validate(j){
 if(!['preset','side'].includes(j.earPlacement??'preset'))throw Error('Invalid earPlacement')
 if(j.earPlacement==='side'&&!(j.format==='face-pair/v1'&&j.profile&&(j.earSide||(j.earView==='side'&&(j.earControls||j.earPaths?.some?.(Boolean))))))throw Error('Side ear placement requires a calibrated side image and ear marks')
 if(j.earSide!==undefined){
  const q=j.earSide
  if(!j.profile||j.format!=='face-pair/v1'||j.earView==='side'||!point(q?.root)||Object.entries(q).some(([k,v])=>!['root','rim','lobe','jaw'].includes(k)||!point(v)))throw Error('Expected earSide.root with profile and front ear view')
 }
 if(j.earView!==undefined&&!(j.earView==='front'||(j.earView==='side'&&j.profile)))throw Error('Invalid earView or missing side calibration')
 if(j.earPaths!==undefined){
  if(!Array.isArray(j.earPaths)||j.earPaths.length!==6)throw Error('Expected six ear arcs')
  j.earPaths.forEach((v,i)=>{
   if(v===null)return
   if(!(Array.isArray(v)&&v.length>=3&&v.length<=512&&v.every(point)))throw Error('Invalid ear arc '+i)
   const a=j.earPaths[(i+1)%6]?.[0]
   if(a&&(a[0]!==v.at(-1)[0]||a[1]!==v.at(-1)[1]))throw Error('Share ear knots at '+i)
  })
 }
 if(j.earControls!==undefined&&!(Array.isArray(j.earControls)&&j.earControls.length===12&&j.earControls.every(point)))throw Error('Expected six ear knots and six handles')
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function nearest(pt,line){
 let best=Infinity,delta
 for(let k=1;k<line.length;k++){
  const [x,y]=line[k-1],u=line[k][0]-x,v=line[k][1]-y
  const t=Math.max(0,Math.min(1,((pt[0]-x)*u+(pt[1]-y)*v)/(u*u+v*v||1)))
  const q=[pt[0]-x-u*t,pt[1]-y-v*t],d=Math.hypot(...q)
  if(d<best){delta=q;best=d}
 }
 return delta
}
function adjust(j,result){
 if(!j.earPaths&&!j.earControls)return result
 const m=result.mesh,p=lab.limit({...m.p,ears:1}),a=m.a,F=fit.transform(j.frame||j.points)
 const lateral=j.earView==='side',S=lateral?side.target(p,...j.profile):null
 const zero=a.xyz(0,0)[2]
 const forward=([x,y,z])=>lateral?[j.profile[0][0]+(z-zero)*S.scale*S.direction,j.profile[0][1]-y*S.scale]:F.map([x,y])
 // Seed span and depth independently. Only the image plane is observed.
 const raw=j.earControls?Array.from({length:6},(_,i)=>Array.from({length:13},(_,k)=>lab.earSample(j.earControls,i,k/12))):j.earPaths
 const data=raw.filter(Boolean).flat().map(pt=>{
  const [x,y]=lateral?[(j.profile[0][0]-pt[0])/S.scale*S.direction-zero,(j.profile[0][1]-pt[1])/S.scale]:F.unmap(pt)
  let lo=-.76,hi=.82
  for(let k=0;k<30;k++){const h=.5*(lo+hi);if(lab.ordinate(h,p)<y)lo=h;else hi=h}
  const t=(lo+hi)*.5,edge=a.xyz(1,t)
  return [lateral?x:x-edge[0]-.032,t]
 })
 // Recover the attachment separately from the width of the helix.
 const posterior=data.map(q=>q[0])
 const fixed=k=>j.parameters?.[k]!==undefined||j.lock?.includes(k)
 if(lateral&&!fixed('earBase')&&(raw[0]||raw[5])){
  const root=raw[0]?.[0]||raw[5].at(-1)
  p.earBase=lab.limit({earBase:(j.profile[0][0]-root[0])/S.scale*S.direction-zero}).earBase
 }
 const span=Math.max(...posterior)-(lateral?p.earBase:0),upper=Math.max(...data.map(q=>q[1])),lower=Math.min(...data.map(q=>q[1]))
 const point=Math.max(0,Math.min(1,(span-(lateral?.49:.29))/(lateral?.16:.31)))
 const seed={earPoint:point,earHeight:(upper-lower)/(1-.14*point),earY:(upper+lower)/2+.034*point,
  earLength:lateral?.214+.53*point:span,earReach:lateral?span/(.55+.32*point):.475+.175*point}
 for(const k of Object.keys(seed)){
  if(j.parameters?.[k]!==undefined||j.lock?.includes(k)||!raw.every(Boolean))delete seed[k]
 }
 Object.assign(p,lab.limit({...p,...seed}))
 const frame=lab.earFrame(p,a)
 const inverse=pt=>{
  const [x,y]=lateral?[(j.profile[0][0]-pt[0])/S.scale*S.direction-zero,(j.profile[0][1]-pt[1])/S.scale]:F.unmap(pt)
  let lo=-.76,hi=.82
  for(let k=0;k<30;k++){const h=.5*(lo+hi);if(lab.ordinate(h,p)<y)lo=h;else hi=h}
  const t=(hi+lo)*.5,v=(t-p.earY)/p.earHeight
  const e=frame.project(0,v),tip=frame.project(1,v)
  return [lateral?(x+e[2])/(e[2]-tip[2]):(x-e[0])/(tip[0]-e[0]),v]
 }
 const ctrl=frame.ctrl.map(q=>q.slice()),observations=j.earPaths||Array.from({length:6},(_,i)=>Array.from({length:19},(_,k)=>lab.earSample(j.earControls,i,k/18)))
 if(j.earControls)j.earControls.forEach((pt,i)=>ctrl[i]=inverse(pt))
 else for(const [i,path] of observations.entries()){
  if(!path)continue
  const v=path.map(inverse),start=v[0],end=v.at(-1)
  ctrl[i]=start;ctrl[(i+1)%6]=end
  const s=[0]
  for(let n=1;n<path.length;n++)s.push(s.at(-1)+distance(path[n],path[n-1]))
  if(s.at(-1)<1e-4)throw Error('Degenerate ear arc')
  let T=s.map(x=>x/s.at(-1))
  // Alternate least-squares handles with closest-parameter updates.
  for(let l=0;l<7;l++){
   let d=0,h=[0,0]
   v.forEach(([u,w],k)=>{
    const t=T[k],b=2*(1-t)*t
    d+=b*b
    for(let c=0;c<2;c++)h[c]+=b*(v[k][c]-(1-t)**2*start[c]-t*t*end[c])
   })
   if(d<1e-9)throw Error('Need interior samples on ear arc '+i)
   ctrl[i+6]=h.map(x=>x/d)
   T=T.map((t,k)=>{
    if(!k||k===T.length-1)return t
    const f=u=>distance(forward(frame.project(...lab.earSample(ctrl,i,u))),path[k])
    let x=t
    for(let step=.06;step>.0003;step*=.5){
     for(const q of [Math.max(0,x-step),Math.min(1,x+step)])if(f(q)<f(x))x=q
    }
    return x
   })
  }
 }
 // Reject folded fans and preserve correspondence with an occluded root.
 const cx=.39-.125*p.earPoint,cy=-.035
 let weight=1,q
 for(;weight>=.02;weight*=.84){
  const blend=ctrl.map(([u,v],i)=>{
   const x=frame.ctrl[i][0]+weight*(u-frame.ctrl[i][0])
   const y=frame.ctrl[i][1]+weight*(v-frame.ctrl[i][1])
   let r=y-p.earTilt*x
   for(let k=0;k<10;k++){const t=Math.max(0,Math.min(1,-r/.48));r=y-p.earTilt*x+p.earLobe*t*t*t*(10-15*t+6*t*t)}
   return [x,r]
  })
  q=lab.limit({...p,earTrace:1,...Object.fromEntries(lab.earKeys.map((k,i)=>[k,blend.flat()[i]]))})
  const pts=lab.earFrame(q,a).outer
  if(pts.every(([x,y],k)=>{
   const [u,v]=pts[(k+1)%pts.length]
   return x>=-.008&&x<1.42&&Math.abs(y)<.84&&(x-cx)*(v-cy)-(y-cy)*(u-cx)<-.00055
  }))break
 }
 if(weight<.02)throw Error('Invalid ear fan. Check direction, origin, length and height.')
 const mesh=lab.build(q,m.palette),skin=mesh.objs[0],rim=skin.ears[1].edge.map(k=>forward(skin.v[k]))
 const segments=observations.map((path,i)=>{
  if(!path)return null
  const poly=Array.from({length:7},(_,j)=>rim[(6*i+j)%36])
  const corrections=path.map(pt=>nearest(pt,poly)),err=corrections.map(q=>Math.hypot(...q))
  return {rmsPx:Math.sqrt(err.reduce((s,v)=>s+v*v,0)/err.length),maxPx:Math.max(...err),corrections}
 })
 const controls=j.earControls||ctrl.map(([x,y])=>forward(frame.project(x,y)))
 result.report.ear={view:j.earView||'front',weight,segments,controls,rim}
 if(weight<1)result.report.warnings.push('ear_limited')
 if(segments.some(x=>x&&x.maxPx>.028*(S?.scale||F.W)))result.report.warnings.push('check_ear_lines')
 result.mesh=mesh
 return result
}
// Side coordinates speak only for the posterior dimension when the front
// arcs are visible. The frontal knots and their individual handles stay put.
function place(j,result){
 const q=j.earSide
 if(!q||j.earPlacement!=='side')return
 const {mesh:m,report}=result,p={...m.p},frame=lab.earFrame(p,m.a)
 const S=side.target(p,...j.profile),zero=m.a.xyz(0,0)[2]
 const depth=pt=>(j.profile[0][0]-pt[0])/S.scale*S.direction-zero
 const pixel=([x,y,z])=>[j.profile[0][0]+(z-zero)*S.scale*S.direction,j.profile[0][1]-y*S.scale]
 const fixed=k=>j.parameters?.[k]!==undefined||j.lock?.includes(k)
 const lobe=frame.outer.reduce((a,b)=>a[1]<b[1]?a:b)
 const distance=([u,v],s)=>u*(1+s*Math.tanh(v*2.4))
 // The farthest rim sample is generally not the widest front sample.
 // Find the smallest sweep giving the measured rear silhouette height.
 if(q.rim&&!fixed('earSweep')){
  let best=Infinity
  for(let k=-38;k<=38;k++){
   const sweep=k/100
   const peak=frame.outer.reduce((a,b)=>distance(a,sweep)>distance(b,sweep)?a:b)
   const err=Math.abs(pixel(frame.project(...peak))[1]-q.rim[1])+6*Math.abs(sweep)
   if(err<best){best=err;p.earSweep=sweep}
  }
 }
 const last=Math.max(...frame.outer.map(pt=>distance(pt,p.earSweep))),first=distance(frame.outer[0],p.earSweep)
 const ratio=.55+.32*p.earPoint
 if(q.rim&&depth(q.rim)<=depth(q.root))throw Error('Expected ear rim behind its root')
 if(q.rim&&!fixed('earReach'))p.earReach=(depth(q.rim)-(fixed('earBase')?p.earBase:depth(q.root)))/Math.max(.1,last-(fixed('earBase')?0:first))/ratio
 const run=ratio*lab.limit(p).earReach
 if(!fixed('earBase')){
  const root=depth(q.root)-first*run
  const end=q.lobe?depth(q.lobe)-distance(lobe,p.earSweep)*run:root
  p.earBase=root+.32*Math.max(-.14,Math.min(.14,end-root))
 }
 if(q.jaw){
  if(!fixed('neckCut'))p.neckCut=depth(q.jaw)
  if(!fixed('jawRise'))p.jawRise=1-(q.jaw[1]-j.profile[0][1])/S.scale/p.height
 }
 const target=lab.limit(p)
 const limits=['neckCut','jawRise','earBase','earReach'].filter(k=>target[k]!==p[k])
 if(limits.length)report.warnings.push('ear_side_limited')
 const mesh=result.mesh=lab.build(target,m.palette),g=mesh.objs[0]
 const vertices=g.ears[1].edge.map(i=>g.v[i])
 const pins={root:vertices[0],rim:vertices.reduce((a,b)=>a[2]<b[2]?a:b),lobe:vertices.reduce((a,b)=>a[1]<b[1]?a:b),jaw:g.outline[0]}
 const points={}
 for(const k in q){
  const fit=pixel(pins[k])
  points[k]={target:q[k],fit,dx:fit[0]-q[k][0],dy:fit[1]-q[k][1]}
 }
 report.earSide={points,limits}
}
module.exports={spec,validate,adjust,place}
module.exports.plot=(record,paths)=>{
 const pts=record.rim.concat((paths||[]).filter(Boolean).flat())
 const x=Math.min(...pts.map(p=>p[0])),y=Math.min(...pts.map(p=>p[1]))
 const w=Math.max(1,...pts.map(p=>p[0]-x)),h=Math.max(1,...pts.map(p=>p[1]-y))
 const k=Math.min(760/w,560/h),colors=['#ed9e30','#416adc','#14966c','#8b58d7','#d54891','#e46d4b']
 const map=([u,v])=>[(u-x)*k+40,(v-y)*k+40]
 const rows=['<svg xmlns="http://www.w3.org/2000/svg" width="'+(80+w*k)+'" height="'+(80+h*k)+'"><rect width="100%" height="100%" fill="#f5f7fa"/>']
 const draw=(p,c,t)=>rows.push('<polyline points="'+p.map(q=>map(q).join(',')).join(' ')+'" fill="none" stroke="'+c+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+t+'"/>')
 for(let i=0;i<6;i++){
  const shape=Array.from({length:7},(_,j)=>record.rim[(i*6+j)%36])
  if(paths?.[i])draw(paths[i],'#1f2839',11)
  draw(shape,colors[i],6)
  const [u,v]=map(shape[0])
  rows.push('<circle cx="'+u+'" cy="'+v+'" r="6" fill="white" stroke="'+colors[i]+'" stroke-width="3"/>')
 }
 return rows.join('')+'</svg>'
}
