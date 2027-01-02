/* Frontal landmark fitting. Anchor coordinates are pixels in the original image.
 * The estimator analyzes only the user-selected rectangle and returns a starting guess.
 * No files are read here, no names or pixel data are serialized. */
function FaceFit(lab){
 const {hypot,min,max,round,floor,abs,pow,exp,sqrt,log,cos,sin,PI}=Math
 const clamp=(x,a,b)=>min(b,max(a,x))
 const lerp=(a,b,t)=>a+(b-a)*t
 const keys=['left','right','chin','jaw','inner','outer','upper','lower','iris','limbus','brow','nose','lip','mouth']
 const labels=['Left outline','Right outline','Chin tip','Jaw side','Inner corner','Outer corner','Upper lid','Lower lid','Iris center','Iris edge','Brow','Nose tip','Mouth center','Mouth corner']
 const hints=['Left skin outline at eye level. Estimate where the skin continues behind hair.','Right skin outline at the same height.','Lowest point on the centerline.','Right jaw edge 72% of the way from eye level to the chin.','Corner nearest the nose on the eye at screen right.','Use the corner where the lids meet the white of the eye. Ignore lash extensions.','Inner edge of the upper lid at the midpoint of the eye.','Lower lid at the same horizontal position.','Estimate the hidden top and bottom to find the true iris center.','Horizontal distance from the center to the right iris edge.','Lower brow edge above the midpoint of the eye.','Nose tip on the centerline. Look for a dot or change in shading.','Midpoint of the closed mouth. For an open smile, use the upper lip center.','Mouth corner on the right of the image.']
 function transform(anchors){
  const [x,y]=anchors.left,[r,s]=anchors.right,u=(r-x)/2,v=(s-y)/2,W=hypot(u,v)
  if(!isFinite(W)||W<4) throw new Error('Keep the cheek landmarks at least 8 px apart.')
  const ox=(x+r)*.5,oy=(y+s)*.5,d=W*W
  return {W,ox,oy,u,v,unmap:([x,y])=>[((x-ox)*u+(y-oy)*v)/d,((x-ox)*v-(y-oy)*u)/d],
   map:([a,b])=>[ox+u*a+v*b,oy+v*a-u*b]}
 }
 function convert(anchors,fn){return Object.fromEntries(keys.map(k=>[k,fn(anchors[k])]))}
 function reframe(anchors,left,right){
  const src=transform(anchors),dst=transform({left,right})
  return convert(anchors,a=>dst.map(src.unmap(a)))
 }
 function fit(pts,prev={}){
  const tx=transform(pts),q=convert(pts,tx.unmap),h=max(.65,-q.chin[1])
  const cx=(q.inner[0]+q.outer[0])*.5
  const taper=prev.taper??lab.base.taper,ease=prev.chinEase??lab.base.chinEase
  const v=(1-taper*.72-.046*.72*.72+ease*25.81175*pow(.72,9)*.28-q.jaw[0])/(.954-taper)
  const data={...prev,height:h,jaw:log(clamp(v,.01,.77))/log(.72),
   mouthAt:-q.lip[1]/h,noseAt:-q.nose[1]/h,mouth:2*q.mouth[0],smile:q.mouth[1]-q.lip[1],
   eyeX:cx,eyeW:q.outer[0]-q.inner[0],slant:q.outer[1]-q.inner[1],corner:(q.outer[1]+q.inner[1])*.5,
   eyeH:q.upper[1]-q.lower[1],blink:0,
   irisDX:q.iris[0]-cx,irisDY:q.iris[1],irisW:2*(q.limbus[0]-q.iris[0]),
   browY:q.brow[1]-lab.browBase({...lab.base,...prev})}
  if(prev.browBulk>0)data.browOffset=q.brow[0]-cx
  // Invert the actual jaw cross-section when cap or cheek edits are active.
  if(prev.chinRound||prev.jawArc||prev.faceArc){
   const shape={...lab.base,...data}
   let [lo,hi]=lab.bounds.jaw
   for(let i=0;i<28;i++){
    shape.jaw=(lo+hi)*.5
    if(lab.width(-.72,shape)<q.jaw[0])lo=shape.jaw
    else hi=shape.jaw
   }
   data.jaw=(lo+hi)*.5
  }
  const p=lab.limit(data)
  const limited=Object.keys(p).filter(k=>k in data&&abs(p[k]-data[k])>.0001)
  return {p,limited,...evaluate(pts,p)}
 }
 function evaluate(pts,p){
  const t=transform(pts),proj=convert(lab.surface(p).anchors,t.map)
  const errors=keys.map(k=>hypot(pts[k][0]-proj[k][0],pts[k][1]-proj[k][1]))
  const rms=sqrt(errors.reduce((a,b)=>a+b**2,0)/keys.length)
  return {proj,errors,rms,relative:rms/t.W,t}
 }
 function seed(x,y,W,p=lab.base){
  const t=transform({left:[x-W,y],right:[x+W,y]})
  return convert(lab.surface(lab.limit(p)).anchors,t.map)
 }
 // The ROI includes both eyes, a small margin over the upper lid, and the chin.
 // All sizes below are relative to the selected region; no model-specific locations.
 function estimate(img,rect){
  const {data,width:w,height:h}=img
  if(w<64||h<42)throw new Error('Select a larger region that includes both eyes and the chin.')
  const dark=new Float32Array(w*h),chrom=new Float32Array(w*h),warm=new Float32Array(w*h)
  const idx=(x,y)=>clamp(round(y),0,h-1)*w+clamp(round(x),0,w-1)
  const D=(x,y)=>dark[idx(x,y)]
  const C=(x,y)=>chrom[idx(x,y)]
  const lum=new Float32Array(w*h)
  for(let j=0;j<dark.length;j++){
   let r=data[j*4]/255,g=data[j*4+1]/255,b=data[j*4+2]/255,a=data[j*4+3]/255
   let l=1-a+a*(.28*r+.55*g+.17*b),sat=max(r,g,b)-min(r,g,b)
   lum[j]=l
   dark[j]=clamp((.79-l)*1.74,0,1)
   chrom[j]=a*clamp((sat-.108)*3.65,0,1)*clamp((.97-l)*3,0,1)
   warm[j]=clamp((r-g-.045)*4,0,1)*a
  }
  const kernel=(v,m,s)=>exp(-.5*((v-m)/s)**2)
  function best(a,b,fn,step=1){
   let pos=round(a),s=-Infinity
   for(let i=round(a);i<=round(b);i+=step){let q=fn(i);if(q>s){pos=i;s=q}}
   return [pos,s]
  }
  function sum(a,b,fn){let z=0;for(let i=round(a);i<=round(b);i++)z+=fn(i);return z}
  function centroid(a,b,fn,def){
   let s=0,z=0
   for(let i=round(a);i<=round(b);i++){let score=max(0,fn(i));z+=score*i;s+=score}
   return s>1e-8?z/s:def
  }
  const row=(x,y,d,fn=D)=>sum(x-d,x+d,i=>fn(i,y))
  const extent=.15*w
  function eyeRow(y,x){
   const strength=t=>row(x,t,extent)
   return (.5*strength(y)+.25*strength(y-.011*w)+.25*strength(y+.011*w))*kernel(y,.19*h,.195*h)
  }
  const [line,power]=best(.045*h,.49*h,y=>sqrt(eyeRow(y,w*.25)*eyeRow(y,w*.75)))
  const [axis]=best(.445*w,.555*w,x=>{
   let sum=0
   for(let y=line-.035*w;y<=line+.155*w;y+=2)for(let j=.105*w;j<.39*w;j+=2){
    sum+=D(x-j,y)*D(x+j,y)+C(x-j,y)*C(x+j,y)*.67
   }
   return sum*kernel(x,w*.5,w*.072)
  })
  const eye=[]
  for(const s of [-1,1]){
   const mid=axis+s*w*.24
   const [lash]=best(line-.043*w,line+.043*w,y=>eyeRow(y,mid))
   // The limbus is fitted to a pair of opposing edges. Use the white of the eye
   // just outside each edge to break ties against hair, liner and specular dots.
   const pixel=(x,y)=>lum[idx(x,y)]
   let bestScore=-Infinity,ix=mid,R=.078*w
   const pigment=x=>sum(lash+w*.017,lash+w*.087,y=>{
    const i=idx(x,y)
    return C(x,y)**2*clamp((.79-lum[i])*7,0,1)*clamp((lum[i]-.12)*8,0,1)
   })
   const focus=centroid(mid-.103*w,mid+.103*w,x=>pigment(x)*kernel(x,mid,.065*w),mid)
   for(let x=round(mid-.115*w);x<=mid+.115*w;x++){
    const location=kernel(x,focus,w*.036)*kernel(x,axis+s*w*.234,w*.091)
    for(let r=round(.038*w);r<.116*w;r++){
     const profile=[]
     for(let j=1;j<=7;j++){
      const y=lash+w*(.021+.015*j)
      let l=x-r,hx=x+r,lc=pixel(l,y),rc=pixel(hx,y)
      const n1=.5*(pixel(l-.010*w,y)+pixel(l-.018*w,y))
      const n2=.5*(pixel(hx+.010*w,y)+pixel(hx+.018*w,y))
      const u=(.46*lc+.29*pixel(l+.006*w,y)+.25*pixel(l+.014*w,y))
      const v=(.46*rc+.29*pixel(hx-.006*w,y)+.25*pixel(hx-.014*w,y))
      const inner=.24*(1-pixel(x,y))+.09*C(x,y)
      profile.push(.44*(n1-u+n2-v)+.48*min(n1-u,n2-v)+.23*(n1+n2-1.5)+inner)
     }
     profile.sort((l,r)=>r-l)
     const scoring=(.47*profile[0]+.31*profile[1]+.16*profile[2]+.06*profile[3])*
          (.27+.73*location)*(.42+.58*kernel(r,w*.073,w*.026))
     if(scoring>bestScore){bestScore=scoring;ix=x;R=r+w*.004}
    }
   }
   const feature=y=>row(ix,y,.61*R,(x,y)=>1-pixel(x,y)+.16*D(x,y))/(1.22*R)
   
   const [base]=best(lash+.57*R,lash+2.72*R,y=>{
    const after=(feature(y+.155*R)+feature(y+.235*R))*.5
    const before=(feature(y-.141*R)+feature(y-.264*R))*.5
    const crease=feature(y)-before
    return (feature(y)-1.26*after+.4*crease+.073)*kernel(y,lash+1.92*R,1.20*R)
   })
   let bottom=base+.032*R
   let top=lash+.103*R
   if(bottom<top+.027*w||bestScore<.10)bottom=top+1.95*R
   const k=centroid(top,bottom,y=>row(ix,y,.43*R)*.81+feature(y)*.37,(top+bottom)*.5)
   const middle=(top+bottom)*.5
   const irisY=clamp(lerp(middle,k,.48),middle-.168*R,middle+.056*R)
   eye.push({ix,irisY,lash,top,bottom,R})
  }
  const a=eye[0],b=eye[1],centerX=.5*(a.ix+b.ix)
  const W=clamp((b.ix-a.ix)/1.056,w*.385,w*.556)
  const ey=(a.top+b.top)*.5+.5*max(a.bottom-a.top,b.bottom-b.top)
  const yChin=clamp(ey+W*1.042,.68*h,.98*h)
  function arc(y,factor){
   let accum=0
   for(let j=-.205*W;j<.205*W;j+=1){
    const z=y-factor*abs(j)
    accum+=D(centerX+j,z)+.53*D(centerX+j,z-1)+.53*D(centerX+j,z+1)
   }
   return accum*kernel(y,yChin,.164*h)
  }
  const [yc,quality]=best(max(.69*h,ey+.61*W),min(h-1,ey+1.33*W),
    y=>max(arc(y,.35),arc(y,.465),arc(y,.55)))
  const H=clamp(quality>.07*W?yc-ey:yChin-ey,.71*W,1.4*W)
  const [mouthY,lipScore]=best(ey+.50*H,ey+.74*H,y=>{
   let t=0
   for(let i=-.115*W;i<.115*W;i+=1){
    const z=y-.023*W*(i/(.115*W))**2
    t+=D(centerX+i,z)+.48*D(centerX+i,z-1)+.48*D(centerX+i,z+1)
   }
   return t*kernel(y,ey+.633*H,.075*H)
  })
  let lip=lipScore>.021*W?mouthY:ey+.635*H
  if(lipScore>.075*W){for(let z=round(ey+.517*H);z<lip;z++)if(row(centerX,z,.172*W)>.084*W){lip=z;break}}
  const [mx]=best(.075*W,.27*W,z=>{
   return sum(lip-.045*H,lip+.012*H,y=>D(centerX+z,y)+D(centerX-z,y))*kernel(z,.155*W,.072*W)
  })
  const [noseY,nscore]=best(ey+.173*H,ey+.388*H,y=>row(centerX,y,W*.041,(x,y)=>warm[idx(x,y)]+D(x,y)*1.4)*kernel(y,ey+.276*H,.056*H))
  const [jx,jscore]=best(.50*W,.755*W,j=>{
   let total=0
   for(let t=-.055*W;t<.055*W;t++){
    for(let s of [-1,1])total+=D(centerX+s*(j+t),ey+.72*H-t*.82)
   }
   return total*kernel(j,.628*W,.082*W)
  })
  const eH=max(a.bottom-a.top,b.bottom-b.top)
  // Find the two sclera corridors and the upper-lid tilt on both sides.
  // Impute an obscured corner from the bilateral aperture prior, never from the lash tip.
  const radii=[],slopes=[],colors=[0,0,0]
  for(const [s,e] of [[-1,a],[1,b]]){
   const L=(q,y)=>lum[idx(e.ix+q*s,y)]
   const gaps=[]
   const lashLine=[]
   for(const sign of [-1,1]){
    const [span,st]=best(e.R*1.11,e.R*1.93,r=>{
     const x=sign*r
     const light=y=>L(x,y)-.55*L(x+.18*e.R*sign,y)-.45*L(x+.33*e.R*sign,y)
     return sum(ey-.20*eH,ey+.34*eH,y=>light(y)*clamp((L(x,y)-.68)/.16,0,1))*kernel(r,e.R*1.54,e.R*.32)
    })
    gaps.push(st>eH*.028?span:e.R*1.5)
    const anchor=e.ix+sign*s*1.08*e.R
    const ly=best(e.lash-e.R*.18,e.lash+eH*.62,y=>row(anchor,y,.14*e.R)*kernel(y,e.lash+.10*eH,.285*eH))[0]
    lashLine.push(ly)
   }
   slopes.push((lashLine[0]-lashLine[1])*1.18)
   radii.push(gaps[0]+gaps[1])
   for(let j=round(e.top);j<=e.bottom;j++)for(let l=round(e.ix-.75*e.R);l<=e.ix+.75*e.R;l++){
    let k=idx(l,j)*4
    if(lum[k/4]>.79)continue
    for(let ch=0;ch<3;ch++)colors[ch]+=data[k+ch]*C(l,j)
   }
  }
  const palette=colors[1]>colors[0]&&colors[1]>colors[2]*.92?1:colors[0]>colors[2]*1.09?2:0
  const eX=(b.ix-a.ix)*.5+W*.023
  const eW=clamp((radii[0]+radii[1])*.36+.28*W*.53,W*.23,W*.752)
  const tilt=clamp((slopes[0]+slopes[1])*.43+.012*W,-.275*W,.275*W)
  const canthus=ey-eH*.127
  const [brow,bs]=best(max(2,ey-W*.585),min(ey-W*.26,line-.057*w),y=>row(b.ix,y,.115*W)*kernel(y,ey-.441*W,W*.067))
  const raw=seed(centerX,ey,W)
  Object.assign(raw,{chin:[centerX,ey+H],nose:[centerX,nscore>.033*W?noseY:ey+.28*H],
   jaw:[centerX+(jscore>.025*W?jx:.626*W),ey+.72*H],lip:[centerX,lip],mouth:[centerX+(lipScore>.021*W?mx:.129*W),lip-.024*W],
   inner:[centerX+eX-eW*.5,canthus+tilt*.5],outer:[centerX+eX+eW*.5,canthus-tilt*.5],
   upper:[centerX+eX,ey-.5*eH],lower:[centerX+eX,ey+.5*eH],iris:[b.ix,b.irisY],
   limbus:[b.ix+.5*(a.R+b.R),b.irisY],brow:[centerX+eX,bs>W*.025&&brow>=2&&ey-brow>.324*W?brow:ey-.419*W]})
  const pts=convert(raw,([u,v])=>[rect.x+u*rect.w/w,rect.y+v*rect.h/h])
  return {pts,palette,weak:power<.048*w||quality<.07*W,scale:W}
 }
 return {fit,keys,labels,hints,seed,evaluate,transform,convert,reframe,estimate}
}
if(typeof module!=='undefined')module.exports=FaceFit
