// Body proportions in the base cage's metre space. Attach before subdivision.
function BodyFit(solver,base,T){
 const groups=[
  ['Proportions',['heightCm','Height',50,320,0],['frame','Body to head ratio',0.55,1.65],['neck','Neck length',0.4,2.2],['neckWidth','Neck thickness',0.52,1.85],['torso','Torso length',0.6,1.65]],
  ['Torso',['shoulder','Shoulder width',0.63,1.65],['rib','Rib cage',0.55,1.65],['breast','Breast volume',0,3.5],['waist','Waist',0.5,1.85],['pelvis','Pelvis width',0.6,1.65],['glutes','Glute size',0,2.5]],
  ['Arms & hands',['arm','Arm length',0.4,2.2],['armWidth','Arm thickness',0.5,1.9],
   ['upperArmWidth','Upper arm',0.45,2.2],['forearmWidth','Forearm',0.45,2.2],
   ['wristWidth','Wrist thickness',0.5,1.9],['hand','Hand size',0.45,2]],
  ['Legs & feet',['leg','Leg length',0.4,2.2],['legWidth','Leg thickness',0.5,1.9],
   ['thighWidth','Thigh thickness',0.5,2],['kneeWidth','Knee thickness',0.55,1.85],
   ['shinWidth','Lower leg',0.45,2.2],['ankleWidth','Ankle thickness',0.5,1.9],['foot','Foot size',0.45,2]]
 ]
 const fields=groups.flatMap(g=>g.slice(1)),defaults=Object.fromEntries(fields.map(([k,,,,d=1])=>[k,d]))
 // Relative estimates from the four turnarounds, excluding shoes and accessories.
 const examples=[
  {frame:.80,neck:.85,torso:1.04,shoulder:.95,rib:1.01,breast:.18,waist:1.14,pelvis:.88,arm:1.10,armWidth:1.04,leg:1.07,legWidth:1.01,hand:.84,foot:.93},
  {frame:.93,neck:1.12,torso:1.04,shoulder:1.02,rib:1.04,breast:2.28,waist:1.18,pelvis:.91,arm:1.12,armWidth:.98,leg:1.02,legWidth:.97,hand:.81,foot:.93},
  {frame:.84,neck:.83,torso:1.03,shoulder:.99,rib:1.01,breast:1.67,waist:1.19,pelvis:.90,arm:1.12,armWidth:1.02,leg:1.10,legWidth:.98,hand:.90,foot:.97},
  {frame:.96,neck:1.07,torso:1.04,shoulder:1.01,rib:1.02,breast:1.89,waist:1.15,pelvis:1.03,arm:1.07,armWidth:.98,leg:1.03,legWidth:1.06,hand:.85,foot:.96}
 ]
 const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(v,h))
 const smooth=(a,b,x)=>{let t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
 // Integral of a smooth step, used for axial stretch with soft endpoints.
 function ramp(x,r){
  if(x<=-r)return 0
  if(x>=r)return x
  const u=.5+.5*x/r
  return r*u*u*u*(2-u)
 }
 const span=(x,a,b,r)=>ramp(x-a,r)-ramp(x-b,r)
 function normalize(input={}){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid body settings')
  for(const k in input)if(!Object.hasOwn(defaults,k)||!Number.isFinite(input[k]))throw Error('Invalid body parameter')
  const p={...defaults}
  // Slider endpoints are suggestions. Keep valid typed and imported values.
  for(const [k,,min] of fields){
   const v=input[k]
   if(v==null)continue
   if(v<0 || (v===0 && min>0 && k!=='heightCm') || !Number.isFinite(Math.fround(v)) || (v>0 && Math.fround(v*.00001)===0))
    throw Error('Invalid body dimension: '+k)
   p[k]=v
  }
  return p
 }
 const N=base.bodyIndex[12],F=base.faces.slice(0,-T.faces.length),V=base.vertices.slice(0,N)
 const adj=V.map(()=>new Set()),key=(a,b)=>Math.min(a,b)*N+Math.max(a,b)
 const pair=new Map()
 F.forEach((f,i)=>f.forEach((a,j)=>{
  const b=f[(j+1)%4],id=key(a,b)
  adj[a].add(b);adj[b].add(a)
  if(!pair.has(id))pair.set(id,[])
  pair.get(id).push([i,j])
 }))
 // Only split entire closed strips running around one limb.
 const strips=[],seen=new Set()
 for(const id of pair.keys()){
  if(seen.has(id))continue
  let k=id,i=-1;const strip=[]
  while(!seen.has(k)){
   seen.add(k)
   const next=pair.get(k).find(([q])=>q!==i)
   if(!next)break
   const j=next[1];i=next[0]
   const f=F[i],a=f[j],b=f[(j+1)%4],c=f[(j+2)%4],d=f[(j+3)%4]
   strip.push([i,a,b,c,d]);k=key(c,d)
  }
  if(k!==id||strip.length<8||strip.length>12)continue
  const mean=fn=>strip.reduce((s,[,a,b])=>s+fn(V[a],V[b]),0)/strip.length
  const x=Math.abs(mean((a,b)=>(a[0]+b[0])/2)),y=mean((a,b)=>(a[1]+b[1])/2)
  const limb=x>.21&&x<.46&&y>1.1?'arm':x>.075&&x<.13&&y>.17&&y<.83?'leg':null
  if(!limb||mean((a,b)=>Math.abs(a[1]-b[1]))<(limb==='arm'?.019:.04))continue
  strips.push({limb,strip})
 }
 // Build three targets on the rest cage. Preset sections put the apex
 // around 70% of the hip-to-neck span, with a longer upper transition.
 // The full one-ring is needed for both vertex and edge stencils of
 // Catmull-Clark. Keep its depth on the ribs but let the inner rails slide sideways.
 const ribStrip=.018
 const sternum=V.map(([x,y,z])=>Math.abs(x)<=ribStrip&&y>1.21&&y<1.477&&z>.019)
 function chestKeys(){
  const mask=V.map(([x,y,z])=>Math.abs(x)<.129&&y>1.248&&y<1.424&&z>.03)
  const relax=(row,orig,hold)=>row.map((p,i)=>{
   if(!mask[i])return p
   const ids=[...adj[i]]
   return p.map((q,k)=>.3*q+.7*(hold*orig[i][k]+(1-hold)*ids.reduce((s,j)=>s+row[j][k],0)/ids.length))
  })
  // Relax crowded fold loops before projecting the shallow key onto the rib arc.
  let flat=V.slice()
  for(let step=0;step<26;step++)flat=relax(flat,V,.007)
  flat=flat.map(([x,y,z],i)=>{
   if(!mask[i])return V[i]
   const t=y-1.31
   const arc=.101-.285*t-1.42*t*t-3.65*x*x
   const w=smooth(.129,.085,Math.abs(x))*smooth(1.43,1.385,y)*smooth(1.245,1.285,y)
   const blend=smooth(.03,.077,V[i][2])
   return [x,y,z+w*(arc-z)].map((q,k)=>V[i][k]+blend*(q-V[i][k]))
  })
  const targets=[flat]
  for(const large of [false,true]){
   const initial=V.map(([x,y,z],i)=>{
    if(!mask[i])return V[i]
    const u=Math.abs(x),side=Math.sign(x)
    const band=smooth(1.245,1.304,y)*smooth(1.436,1.35,y)
    const front=smooth(.038,.123,z),center=smooth(.087,.012,u)
    const pole=band*front
    // Keep the sternum shallow, bring the two inner slopes closer and
    // carry the lower pole down instead of stretching the upper slope.
    const X=x-side*.006*smooth(0,.047,u)*pole
    const Y=y-.007*pole
    const Z=z+band*(.013*center+.002*front)
    if(!large)return [X,Y,Z]
    // Preset side sections rise gradually from the upper chest, peak near
    // 70% of torso height and turn back to the ribs under the lower pole.
    const growth=smooth(.013,.048,u)*smooth(.038,.124,z)*smooth(1.248,1.302,y)*smooth(1.435,1.351,y)
    const under=smooth(1.333,1.271,y)
    return [X,
     Y+growth*((y-1.327)*.58-.002),
     Z+(.077-.025*under)*growth+.022*center*band*smooth(.013,.034,u)]
   })
   let row=initial
   for(let j=0;j<5;j++)row=relax(row,initial,large?.68:.86)
   targets.push(row)
  }
  return V.map((p,i)=>{
   // Use the same depth on all three keys, then blend into each inner slope.
   const w=smooth(ribStrip,.040,Math.abs(p[0]))
   const rest=targets[1][i]
   const anchor=rest.map((q,k)=>k===2?q+.62*(flat[i][k]-q):q)
   const delta=targets.map(row=>row[i].map((q,k)=>anchor[k]-p[k]+w*(q-anchor[k])))
   if(mask[i]){
    // Expand each side about its own pole. Compress only part of the
    // distance to the midline so the two inner walls cannot cross.
    const [x,y,z]=p,u=Math.abs(x)
    const band=smooth(1.246,1.306,y)*smooth(1.428,1.355,y)
    const inside=.72*Math.abs(rest[0])*(1-smooth(.028,.063,u))*smooth(.054,.091,z)
    const outside=.079*smooth(.054,.117,u)*smooth(.033,.096,z)
    // Round the lower contour from the front. The lowest point stays
    // under each pole while the outer arc turns up towards the underarm.
    const lower=smooth(1.337,1.289,y)*smooth(1.246,1.278,y)*smooth(.054,.106,z)
    const turn=smooth(.076,.119,u)
    const bottom=smooth(.026,.059,u)*(1-smooth(.079,.106,u))
    const tuck=turn*lower
    delta[1][0]-=Math.sign(x)*.004*tuck
    delta[1][1]+=lower*(.003*turn-.002*bottom)
    delta[2][0]=delta[1][0]+Math.sign(x)*(band*(outside-inside)-.018*tuck)
    delta[2][1]+=lower*(.009*turn-.013*bottom)
   }
   return delta
  })
 }
 const keys=chestKeys()
 // A posterior pad, anchored at the sacrum, side of the pelvis and thigh.
 // The inner edge recedes less than the two lobes. Do not translate the hips.
 const seat=V.map(([x,y,z])=>{
  const u=Math.abs(x),t=y-.943
  const w=smooth(.766,.932,y)*smooth(1.132,.958,y)*smooth(-.019,-.104,z)
   *smooth(.184,.115,u)*(.38+.62*smooth(0,.052,u))
  return [.007*smooth(.047,.126,u)*w,(.18*t-.002)*w,-.041*w]
 })
 function deform(p){
  const {torso,frame,neck,arm,leg,hand,foot,shoulder,pelvis,rib,waist}=p
  const drop=(neck-1)*.064
  const vertex=([sx,y,z],i)=>{
   if(y>=1.525)return V[i]
   const sign=Math.sign(sx),x=Math.abs(sx)
   let X=x,Y=y,Z=z
   const distal=smooth(.193,.23,x)
   const armBlend=smooth(.91,.945,y)*distal+smooth(.133,.207,x)*smooth(1.16,1.32,y)*(1-distal)
   const neckBlend=smooth(1.525,1.454,y)
   const mid=smooth(1.31,1.46,y),lower=smooth(1.16,.949,y)
   const chest=smooth(1.153,1.304,y)
   const waistDelta=(waist-1)*(1-lower)*(1-chest)
   const width=1+(waistDelta+(rib-1)*chest*(1-mid)+(shoulder-1)*mid+(pelvis-1)*lower)*neckBlend
   const [small,normal,large]=keys[i],full=p.breast>1
   const mix=full?(p.breast-1)/2.5:1-p.breast
   const end=full?large:small
   // Continue past the final key without reversing the widening curve.
   const lateral=mix>1?1+.44*(mix-1)/(1+1.6*(mix-1)):full?mix*(1+.56*(1-mix)):mix
   const dx=normal[0]+lateral*(end[0]-normal[0])
   const dy=normal[1]+lateral*(end[1]-normal[1])
   const dz=normal[2]+mix*(end[2]-normal[2])
   // Size the underlying rib arc first. The tissue is a displacement from
   // that surface in cage space. Its added span and depth are independent
   // of rib width, so the outer wall can extend beyond the rib silhouette.
   const outward=sign*(dx-small[0])
   // At a narrow sternum, limit only the inward travel to available room.
   X=(x+sign*small[0])*width+outward*(outward<0?Math.min(1,width):1)
   Z+=(z+small[2]-.007)*(width-1-.58*waistDelta)*(1-.7*mid)+dz
   Y+=dy
   // Translate each leg from the hip, then resize around its own axis.
   const separate=smooth(.87,.69,y)
   const axis=.106+.007*smooth(.58,.34,y)
   const ankle=smooth(.182,.077,y)
   // Sample the unscaled limb so the knee stays on the joint after length edits.
   const thigh=smooth(.515,.69,y),shin=smooth(.49,.335,y)
   const localLeg=thigh*(p.thighWidth-1)+(1-thigh-shin)*(p.kneeWidth-1)+shin*(p.shinWidth-1)
   // Follow the inclined ankle rings and fade out before the instep.
   const ankleY=y-.21*(z+.004)
   const cuff=smooth(.275,.139,ankleY)*smooth(.047,.108,ankleY)
   const radius=(1-ankle)*(p.legWidth-1)+ankle*(foot-1)
    +p.legWidth*(1-ankle)*(1-cuff)*localLeg
    +(p.legWidth*(1-ankle)+ankle*foot)*cuff*(p.ankleWidth-1)
   const shift=(pelvis-1)*axis*(1-.39*smooth(.78,.45,y))
   const z0=.013-.032*smooth(.52,.37,y)+.015*smooth(.32,.12,y)
   // Compress the medial displacement when the available space between
   // the legs is narrow. Keep the inner silhouette away from the centre.
   const neutral=x*(1+shift/axis),delta=(x-axis)*(radius-shift/axis)
   const inner=delta<0&&x<axis?neutral/(1-delta/Math.max(.0001,neutral)):neutral+delta
   X+=(inner-X)*separate
   Z+=(z+(z-z0)*radius-Z)*separate
   const pad=(p.glutes-1)*Math.sqrt(pelvis)
   X+=seat[i][0]*pad
   Y+=seat[i][1]*pad
   Z+=seat[i][2]*pad
   Y-=(torso-1)*span(1.46-y,.055,.593,.054)+(leg-1)*span(.91-y,.036,.811,.068)
   Y+=(foot-1)*(y-.082)*ankle
   if(armBlend){
    // Stretch along the arm rather than widening it about the torso.
    const u=(x-.147)*.748+(1.421-y)*.664
    const stretch=(arm-1)*span(u,.044,.454,.044)
    const end=smooth(.406,.478,u)
    const normal=(x-.147)*.664-(1.421-y)*.748
    const elbow=smooth(.157,.292,u)
    const localArm=(1-elbow)*(p.upperArmWidth-1)+elbow*(p.forearmWidth-1)
    const wrist=smooth(.32,.434,u)*smooth(.505,.449,u)
    const thick=(p.armWidth-1)*(1-end)
    const local=p.armWidth*(1-end)*(1-wrist)*localArm*smooth(.004,.09,u)
     +(p.armWidth*(1-end)+hand*end)*wrist*(p.wristWidth-1)
    const radial=normal*thick+(normal+.004*smooth(.23,.42,u))*local
    const ax=x+.147*(shoulder-1)+.748*stretch+.664*radial+(x-.489)*(hand-1)*end
    const ay=y-.664*stretch+.748*radial+(y-1.116)*(hand-1)*end
    const az=z+(z+.017-.026*smooth(.2,.46,u))*(thick+local)+(z-.009)*(hand-1)*end
    X+=(ax-X)*armBlend;Y+=(ay-Y)*armBlend;Z+=(az-Z)*armBlend
   }
   const g=1+(frame-1)*neckBlend
   return [sign*X*g,1.525+(Y-1.525-drop*neckBlend)*g,-.024+(Z+.024)*g]
  }
  // Fair displacements, keeping the original surface detail and joint loops.
  let out=V.map(vertex)
  const weights=V.map(([x,y])=>smooth(1.52,1.466,y)*smooth(.11,.23,y)*
   (1-smooth(.4,.479,Math.abs(x)))*(.22+.23*smooth(.95,1.11,y)))
  for(let pass=0;pass<3;pass++)out=out.map((q,i)=>{
   const w=weights[i]
   if(!w||sternum[i])return q // No diffusion from the moving slopes into the rib strip.
   const ids=[...adj[i]]
   return q.map((v,k)=>{
    const gain=k===0?w*smooth(0,.046,Math.abs(V[i][0])):w
    const g=1+(frame-1)*smooth(1.525,1.454,V[i][1])
    return v+gain*(g*V[i][k]-v+ids.reduce((a,j)=>a+out[j][k]-g*V[j][k],0)/ids.length)
   })
  })
  return out
 }

 // A few base quads have a nearly straight or reflex corner. Restore
 // a small positive turn locally, without shrinking the surrounding loop.
 function fairCorners(v,faces){
  const sub=(a,b)=>a.map((x,k)=>x-b[k])
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  for(const face of faces){
   const q=face.map(i=>v[i])
   const n=cross(sub(q[2],q[0]),sub(q[3],q[1]))
   const margin=.016*dot(n,n)
   for(let j=0;j<4;j++){
    const a=q[(j+3)%4],b=q[(j+1)%4],dir=cross(sub(b,a),n)
    const turn=dot(sub(q[j],a),dir)
    if(turn<margin){
     const step=(margin-turn)/Math.max(1e-18,dot(dir,dir))
     v[face[j]]=q[j].map((x,k)=>x+dir[k]*step)
    }
   }
  }
 }
 function adapt(p){
  const vertices=deform(p),faces=F.slice(),loops={arm:0,leg:0}
  const length=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]))
  for(const {limb,strip} of strips){
   const scale=p[limb],arm=limb==='arm'
   const spacing=strip.reduce((s,[,a,b])=>s+length(vertices[a],vertices[b]),0)/strip.length/p.frame
   const dense=scale>1.07&&spacing>(arm?.048:.1)
   const short=scale<.79&&spacing>(arm?.029:.056)
   if(!dense&&!short)continue
   const splits=new Map()
   const half=(a,b)=>{
    const id=key(a,b)
    if(!splits.has(id)){
     // Continue each rail through the split with a bounded cubic midpoint.
     function tangent(i,j){
      const q=vertices[i],r=vertices[j],step=length(q,r)
      const delta=r.map((x,k)=>x-q[k])
      if(adj[i].size!==4)return delta
      const prev=[...adj[i]].find(l=>l!==j&&![...adj[l]].some(m=>m!==i&&adj[j].has(m)))
      if(prev==null)return delta
      const u=vertices[prev],gain=step/Math.max(length(q,u),1e-8)
      return delta.map((x,k)=>(x+(q[k]-u[k])*gain)*.5)
     }
     const u=tangent(a,b),v=tangent(b,a)
     const point=vertices[a].map((x,k)=>(x+vertices[b][k])*.5+(u[k]+v[k])*.125)
     splits.set(id,vertices.push(point)-1)
    }
    return splits.get(id)
   }
   for(const [i,a,b,c,d] of strip){
    const u=half(a,b),v=half(c,d)
    faces[i]=[a,u,v,d];faces.push([u,b,c,v])
   }
   loops[limb]++
  }
  const extra=vertices.length-N,index=i=>i<N?i:i+extra
  fairCorners(vertices,faces)
  return {vertices:vertices.concat(base.vertices.slice(N)),faces:faces.concat(base.faces.slice(F.length).map(f=>f.map(index))),
   bodyIndex:base.bodyIndex.map(index),loops}
 }
 // Apply a common radial displacement to the welded collar. Follow
 // mesh edges so a nearby chin or an ear never gets pulled into the neck.
 function collar(head,mesh,width){
  const {v,f,positions,headIndex,neck}=mesh
  const scale=head.level?2:1,limit=6*scale
  const links=Array.from({length:v.length},()=>[])
  for(const face of f)face.forEach((i,j)=>links[i].push(face[(j+1)%4]))
  const stop=new Set(mesh.paths.filter(([k])=>k==='jaw').flatMap(([,ids])=>ids))
  const dist=new Map(neck.map(i=>[i,0]))
  for(const [i,d] of dist)if(d<limit)for(const j of links[i]){
   if(!dist.has(j)&&!stop.has(j))dist.set(j,d+1)
  }
  const pivot=neck.reduce((s,i)=>s+positions[i][2],0)/neck.length
  const q=v.slice()
  let weight=new Map()
  for(const [i,d] of dist){
   const [x,,z]=positions[i],r=Math.hypot(x,z-pivot)
   weight.set(i,smooth(limit/scale,.75,d/scale)*smooth(.082,.036,r))
  }
  for(let pass=0;pass<3*scale;pass++){
   const next=new Map()
   for(const [i,w] of weight){
    const mean=links[i].reduce((s,j)=>s+(weight.get(j)||0),0)/links[i].length
    next.set(i,dist.get(i)===0?1:.52*w+.48*mean)
   }
   weight=next
  }
  for(const [i,w] of weight){
   const [x,,z]=positions[i],s=(width-1)*w/head.scale
   q[i]=[v[i][0]+s*x,v[i][1],v[i][2]+s*(z-pivot)*(width>1?.45:.78)]
  }
  if(!head.level)fairCorners(q,mesh.f.filter((_,i)=>['neck','under','nape'].includes(mesh.regions[i])))
  const hv=headIndex.map(i=>q[i])
  return [{...head,v:hv,positions:hv.map(head.world),neckNormals:null,skin:null},
   {...mesh,v:q,positions:q.map(head.world),neckNormals:null,skin:null}]
 }
 // Detect reflex corners and crossings on the cheap control cage. A
 // sweep over X narrows the candidate pairs before segment/triangle tests.
 function unsafe(cage){
  const v=cage.positions
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  function hit(a,b,c,d,e){
   const ray=sub(b,a),u=sub(d,c),w=sub(e,c),h=cross(ray,w),det=dot(u,h)
   if(Math.abs(det)<1e-15)return false
   const t=sub(a,c),x=dot(t,h)/det
   if(x<0||x>1)return false
   const q=cross(t,u),y=dot(ray,q)/det
   if(y<0||x+y>1)return false
   const z=dot(w,q)/det
   return z>0&&z<1
  }
  function pierce(a,b){
   for(let j=0;j<6;j++){
    const p=a[j%4],q=a[j<4?(j+1)%4:j-2]
    if(hit(p,q,b[0],b[1],b[2])||hit(p,q,b[0],b[2],b[3])||hit(p,q,b[1],b[2],b[3])||hit(p,q,b[1],b[3],b[0]))return true
   }
   return false
  }
  const boxes=[],normals=new Map()
  for(let i=0;i<cage.f.length;i++){
   const tag=cage.regions[i]
   if(tag!=='body'&&tag!=='neck'&&tag!=='under'&&tag!=='nape')continue
   const ids=cage.f[i],q=ids.map(j=>v[j])
   const n=cross(sub(q[2],q[0]),sub(q[3],q[1]))
   for(let j=0;j<4;j++){
    if(dot(n,cross(sub(q[(j+1)%4],q[j]),sub(q[(j+3)%4],q[j])))<=0)return true
    // Opposite-facing neighbours can fold during subdivision even if
    // the coarse polygons do not yet intersect.
    const a=ids[j],b=ids[(j+1)%4],key=Math.min(a,b)*v.length+Math.max(a,b)
    const prev=normals.get(key)
    if(prev&&dot(prev,n)<-.7*Math.sqrt(dot(prev,prev)*dot(n,n)))return true
    normals.set(key,n)
   }
   const lo=[...q[0]],hi=[...q[0]]
   for(let j=1;j<4;j++)for(let k=0;k<3;k++){
    lo[k]=Math.min(lo[k],q[j][k]);hi[k]=Math.max(hi[k],q[j][k])
   }
   boxes.push({ids,q,lo,hi})
  }
  boxes.sort((a,b)=>a.lo[0]-b.lo[0])
  for(let i=0;i<boxes.length;i++){
   const a=boxes[i]
   for(let j=i+1;j<boxes.length&&boxes[j].lo[0]<=a.hi[0];j++){
    const b=boxes[j]
    if(b.lo[1]>a.hi[1]||a.lo[1]>b.hi[1]||b.lo[2]>a.hi[2]||a.lo[2]>b.hi[2])continue
    if(a.ids.some(id=>b.ids.includes(id)))continue
    if(pierce(a.q,b.q)||pierce(b.q,a.q))return true
   }
  }
  return false
 }
 const neutral=adapt(defaults)
 function prepare(low,p){
  if(!fields.some(([k])=>k!=='heightCm'&&p[k]!==defaults[k]))return neutral
  const requested={...p}
  // First try the exact request. For extreme combinations, back off
  // to a valid cage without discarding the requested proportions or height.
  const span=Math.max(...fields.filter(([k])=>k!=='heightCm').map(([k])=>Math.abs(requested[k]-1)))
  for(let step=0;step<=20;step++){
   const binding=adapt(p)
   const full=solver.connect(low,binding)
   const cage=p.neckWidth===1?full:collar(low,full,p.neckWidth)[1]
   if(cage.positions.every(q=>q.every(Number.isFinite))&&!unsafe(cage))return binding
   // Reduce the deviation only on actual contact. Keep requested height.
   const t=step<10?.88**(step+1):Math.min(.88**10,8/span)*.5**(step-9)
   for(const k of Object.keys(p))if(k!=='heightCm')p[k]=1+t*(requested[k]-1)
  }
  for(const k in defaults)if(k!=='heightCm')p[k]=defaults[k]
  return neutral
 }
 function fit(low,params,stage='final'){
  // Trial bindings and subdivision must not replace the cached body of a previous fit.
  low={...low}
  const p=normalize(params)
  const active=fields.some(([k])=>p[k]!==defaults[k])
  const requested={...p},binding=prepare(low,p)
  let head=stage==='low'?low:solver.refit(solver.subdivide(low,binding))
  let mesh=solver.connect(head,binding)
  if(!active){solver.bindBody(head,mesh);return head}
  if(p.neckWidth!==1)[head,mesh]=collar(head,mesh,p.neckWidth)
  const top=Math.max(...mesh.positions.map(q=>q[1])),bottom=Math.min(...mesh.positions.map(q=>q[1]))
  const ratio=p.heightCm?p.heightCm*.01/(top-bottom):1
  const place=([x,y,z])=>[x*ratio,(y-bottom)*ratio,z*ratio]
  const transform={world:q=>place(head.world(q)),offset:place(head.offset),scale:head.scale*ratio}
  const out={...head,...transform,positions:head.positions.map(place),bodyParams:p,adjusted:fields.some(([k])=>p[k]!==requested[k]),loops:binding.loops}
  const full={...mesh,...transform,positions:mesh.positions.map(place),head:out,loops:binding.loops}
  solver.bindBody(out,full)
  return out
 }
 return {fit,normalize,fields,defaults,groups,examples}
}
if(typeof module!=='undefined')module.exports=BodyFit
