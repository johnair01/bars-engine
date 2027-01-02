/* Six-segment aperture estimator for local color annotations. Image coordinates
 * are in pixels. Returned parameters describe the dimensionless arc and its slope. */
function EyeTrace(lab){
 'use strict'
 const {max,min,hypot,sqrt,cos,sin,abs,atan2,floor,ceil}=Math
 const clip=(v,lo,hi)=>min(hi,max(lo,v))
 const mean=(a,b)=>[(a[0]+b[0])*.5,(a[1]+b[1])*.5]
 const mix=(a,b,t)=>a+(b-a)*t
 const dist=(a,b)=>hypot(a[0]-b[0],a[1]-b[1])
 const links=[[0,1],[1,2],[2,3],[0,4],[4,5],[5,3]]
 // Hue classes: inner, body, outer for the top, then the bottom.
 function classify(r,g,b){
  if(max(r,g,b)<172||min(r,g,b)>93||max(r,g,b)-min(r,g,b)<132)return 0
  if(g>1.46*r&&g>1.55*b)return 1
  if(r>=190&&g<58&&b<76)return 2
  if(b>r*1.68&&g>=52&&g<b*.828)return 3
  if(g>174&&b>184&&r<93&&g>=.835*b)return 4
  if(r>187&&g>=58&&g<r*.767&&b<86)return 5
  if(r>166&&b>157&&g<96)return 6
  return 0
 }
 function midline(buffer,n,width,id){
  let x=0,y=0,X=0,Y=0,U=0
  for(let k=0;k<n;k++){
   const j=buffer[k],a=j%width,b=floor(j/width)
   x+=a;y+=b;X+=a*a;Y+=b*b;U+=a*b
  }
  X-=x*x/n;Y-=y*y/n;U-=x*y/n
  const angle=.5*atan2(2*U,X-Y),c=cos(angle),s=sin(angle)
  const major=(X+Y+hypot(X-Y,2*U))*.5
  if(major<1.39*(X+Y-major))return null
  let lo=Infinity,hi=-Infinity
  for(let k=0;k<n;k++){
   const j=buffer[k],u=c*(j%width)+s*floor(j/width)
   lo=min(lo,u);hi=max(hi,u)
  }
  const span=hi-lo
  if(span<6||n/(span*span)>.60)return null
  const m=clip(ceil(span*.65),7,135)
  const bins=Array.from({length:m},()=>[0,0,0])
  for(let k=0;k<n;k++){
   const j=buffer[k],a=j%width,b=floor(j/width),v=(a*c+b*s-lo)*(m-1)/span
   const row=bins[Math.round(v)]
   row[0]+=a;row[1]+=b;row[2]++
  }
  let cum=0;const line=[]
  for(let k=0;k<m;k++){
   const row=bins[k],m0=(cum+.5*row[2])/n;cum+=row[2]
   if(!row[2]||m0<.013||m0>.987)continue
   let a=0,b=0,N=0
   for(let j=max(0,k-1);j<=min(k+1,m-1);j++){
    a+=bins[j][0];b+=bins[j][1];N+=bins[j][2]
   }
   line.push([a/N,b/N])
  }
  if(line.length<4)return null
  return {id,n,span,line,mid:[x/n,y/n],a:line[0],b:line[line.length-1]}
 }
 function extract({data,width:w,height:h}){
  const size=w*h
  if(!(w>=24&&h>=20&&size<=7200000&&data?.length===4*size))return []
  const mask=new Uint8Array(size),q=new Int32Array(size),parts=Array.from({length:6},()=>[])
  for(let j=0;j<size;j++){
   const k=j*4
   if(data[k+3]>139)mask[j]=classify(data[k],data[k+1],data[k+2])
  }
  for(let j=0;j<size;j++){
   const col=mask[j];if(!col)continue
   let n=1;q[0]=j;mask[j]=0
   for(let k=0;k<n;k++){
    const v=q[k],x=v%w
    for(let t=v-w;t<=v+w;t+=w){
     for(let a=t-(x>0?1:0);a<=t+(x<w-1?1:0);a++){
      if(mask[a]===col){mask[a]=0;q[n++]=a}
     }
    }
   }
   if(n<12||n>size*.28)continue
   const one=midline(q,n,w,col-1)
   if(one)parts[col-1].push(one)
  }
  if(parts.some(b=>!b.length))return []
  for(let j=0;j<6;j++)parts[j]=parts[j].sort((a,b)=>b.n-a.n).slice(0,65)
  // Each corner is shared by consecutive segments. Try both horizontal
  // directions. A malformed, unclosed group must never be passed to the fit.
  const groups=[]
  for(const mid of parts[1])for(const d of [1,-1]){
   const order=[1,2,5,4,3,0]
   const A=b=>d*(b.id<3?1:-1)>0?b.a:b.b
   const B=b=>A(b)===b.a?b.b:b.a
   let beams=[{seq:[mid],score:0}]
   for(let j=1;j<6;j++){
    const next=[]
    for(const {seq,score} of beams){
     const p=seq[j-1]
     for(const b of parts[order[j]]){
      const cost=dist(B(p),A(b))/(.5*(p.span+b.span)+4)
      if(cost>.52||b.span<mid.span*.055||b.span>mid.span*2.65)continue
      if(j===5&&dist(B(b),A(mid))/(.5*(mid.span+b.span)+4)>.5)continue
      next.push({seq:[...seq,b],score:score+cost+(j===5?dist(B(b),A(mid))/(.5*(mid.span+b.span)+4):0)})
     }
    }
    beams=next.sort((a,b)=>a.score-b.score).slice(0,12)
   }
   if(!beams.length)continue
   const {seq,score}=beams[0]
   if(score>1.53)continue
   const paths=Array(6)
   for(const part of seq)paths[part.id]=(d>0?part.line:part.line.slice().reverse()).map(([x,y])=>[d*x,-y])
   const first=mean(paths[0][0],paths[3][0]),last=mean(paths[2].at(-1),paths[5].at(-1))
   const width=last[0]-first[0],ratio=(paths[1][floor(paths[1].length*.5)][1]-paths[4][floor(paths[4].length*.5)][1])/width
   if(width<29||ratio<.04||ratio>1.4||abs(last[1]-first[1])>width*.85)continue
   groups.push({d,seq,score,paths,width,center:[(first[0]+last[0])*.5*d,(mid.mid[1]+seq[3].mid[1])*.5]})
  }
  const chosen=[],seen=new Set()
  for(const group of groups.sort((a,b)=>a.score-b.score)){
   if(group.seq.some(b=>seen.has(b)))continue
   const track=fitPaths(group.paths,group.d)
   if(!track)continue
   for(const b of group.seq)seen.add(b)
   chosen.push(track)
   if(chosen.length>=24)break
  }
  return chosen.sort((a,b)=>abs(a.y-b.y)<.49*min(a.w,b.w)?a.x-b.x:a.y-b.y)
 }
 function fitPaths(paths,d=1){
  if(!Array.isArray(paths)||paths.length!==6||paths.some(a=>!Array.isArray(a)||a.length<3||a.length>2500||a.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||abs(v)>1.e7))))return null
  const marks=links.map(()=>[])
  const P=paths.map(p=>{
   if(p.length<135)return p
   return Array.from({length:128},(_,i)=>p[Math.round(i*(p.length-1)/127)])
  })
  const T=[]
  links.forEach(([i,j],k)=>{
   const s=P[k];marks[i].push(s[0]);marks[j].push(s.at(-1))
   const tab=[0]
   for(let u=1;u<s.length;u++)tab.push(tab[u-1]+dist(s[u-1],s[u]))
   T.push(tab.map(v=>v/max(.00001,tab.at(-1))))
  })
  const J=marks.map(pair=>mean(...pair)),W=J[3][0]-J[0][0]
  if(W<1.e-6)return null
  let Q=J.concat(links.map(([a,b],k)=>P[k][floor(P[k].length/2)].map((y,i)=>2*y-.5*(J[a][i]+J[b][i]))))
  const Q0=Q.map(q=>q.slice())
  for(let iter=0;iter<38;iter++){
   const M=Array.from({length:12},()=>new Float64Array(14))
   for(let k=0;k<12;k++){
    const w=k<6?.62:.024
    M[k][k]=w;M[k][12]=Q0[k][0]*w;M[k][13]=Q0[k][1]*w
   }
   let err=0
   for(let k=0;k<6;k++){
    const [i,j]=links[k],a=Q[i],b=Q[j],m=Q[k+6],ids=[i,k+6,j]
    for(let z=0;z<P[k].length;z++){
     const [x,y]=P[k][z]
     let t=T[k][z]
     for(let r=0;r<3;r++){
      const u=1-t,dx=2*(u*(m[0]-a[0])+t*(b[0]-m[0])),dy=2*(u*(m[1]-a[1])+t*(b[1]-m[1]))
      const X=u*u*a[0]+2*u*t*m[0]+t*t*b[0]-x,Y=u*u*a[1]+2*u*t*m[1]+t*t*b[1]-y
      t=clip(t-(X*dx+Y*dy)/max(1.e-12,dx*dx+dy*dy),0,1)
      if(r===2)err+=hypot(X,Y)
     }
     T[k][z]=t
     const v=[(1-t)**2,2*t*(1-t),t*t]
     for(let n=0;n<3;n++){
      const row=M[ids[n]],w=v[n]
      for(let u=0;u<3;u++)row[ids[u]]+=w*v[u]
      row[12]+=x*w;row[13]+=y*w
     }
    }
   }
   for(let i=0;i<12;i++){
    const c=M[i][i]
    if(abs(c)<1.e-10)return null
    for(let j=i;j<14;j++)M[i][j]/=c
    for(let j=0;j<12;j++)if(j!==i){
     const k=M[j][i]
     for(let r=i;r<14;r++)M[j][r]-=k*M[i][r]
    }
   }
   Q=M.map((r,j)=>[12,13].map((i,l)=>j<6?clip(r[i],J[j][l]-.029*W,J[j][l]+.029*W):r[i]))
   for(let k=0;k<6;k++){
    const [a,b]=links[k]
    Q[k+6][0]=clip(Q[k+6][0],Q[a][0]+.002*W,Q[b][0]-.002*W)
   }
  }
  const w=Q[3][0]-Q[0][0],x=(Q[0][0]+Q[3][0])*.5,dy=Q[3][1]-Q[0][1]
  if(!(w>0)||links.some(([i,j])=>Q[j][0]-Q[i][0]<w*.014))return null
  const yAt=i=>lab.lidY(links.slice(i,i+3).map(([u,v],j)=>[Q[u],Q[6+i+j],Q[v]]),x)
  const upper=yAt(0),lower=yAt(3),y=.5*(upper+lower),h=upper-lower
  if(!Number.isFinite(y)||!(h>.042*w&&h<1.35*w))return null
  const q={arcMix:1,arcSoft:.36,arch:0,sharpen:0}
  const x0=Q[0][0],y0=Q[0][1]
  const frac=a=>(a[0]-x0)/w,rel=a=>(a[1]-y0-dy*frac(a))/h
  for(let k=0;k<6;k++){
   const [i,j]=links[k],side=k<3?'up':'lo',sg=k<3?1:-1,n=1+k%3
   if(n<3){
    q[side+'X'+n]=frac(Q[j]);q[side+'H'+n]=sg*rel(Q[j])
   }
   q[side+'T'+n]=(Q[6+k][0]-Q[i][0])/(Q[j][0]-Q[i][0])
   q[side+'B'+n]=sg*rel(Q[k+6])
  }
  for(const k of lab.arcKeys)q[k]=clip(q[k],...lab.bounds[k])
  return {q,w,x:x*d,y:-y,d,height:h/w,slant:dy/w,corner:(y0+.5*dy-y)/w}
 }
 function apply(p,r,hold=false){
  const w=p.eyeW,h=hold?p.eyeH:w*r.height,k=h/r.height
  return lab.limit({...p,...r.q,eyeH:h,slant:k*r.slant,corner:k*r.corner,blink:0})
 }
 function paths(six,p,hold=false){
  const result=fitPaths(six)
  if(!result)throw new Error('Invalid inner-to-outer sections')
  return apply(p,result,hold)
 }
 return {extract,paths,apply}
}
if(typeof module!=='undefined')module.exports=EyeTrace
