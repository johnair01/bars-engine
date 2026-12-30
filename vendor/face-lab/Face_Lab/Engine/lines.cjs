'use strict'
// Screen-space observations and editable quadratic controls. Endpoints are
// shared by index, never welded in the skin mesh across a closed lip.
const {lab,reader}=require('./face.cjs')
const links=lab.lipLinks, clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const mix=(a,b,t)=>a.map((v,i)=>v*(1-t)+b[i]*t)
const quad=(a,b,c,t)=>mix(mix(a,b,t),mix(b,c,t),t)
const sample=(n,f)=>Array.from({length:n+1},(_,i)=>f(i/n))
const asPaths=q=>links.map(([i,j],k)=>sample(32,t=>quad(q[i],q[k+6],q[j],t)))
const check=(c,msg)=>{if(!c)throw Error(msg)}
function controls(paths){
 const q=Array.from({length:6},()=>[])
 links.forEach(([a,b],i)=>{q[a].push(paths[i][0]);q[b].push(paths[i].at(-1))})
 const knots=q.map(([a,b])=>mix(a,b,.5))
 return knots.concat(links.map(([i,j],k)=>{
  const a=knots[i],b=knots[j],p=paths[k],tab=[0]
  for(let i=1;i<p.length;i++)tab.push(tab.at(-1)+dist(p[i-1],p[i]))
  check(tab.at(-1)>1e-6,'Empty segment '+k)
  const T=tab.map(v=>v/tab.at(-1))
  let h=mix(a,b,.5)
  for(let r=0;r<16;r++){
   let d=0,v=[0,0]
   for(let n=1;n<p.length-1;n++){
    const t=T[n],s=1-t,w=2*t*s
    d+=w*w
    for(let l=0;l<2;l++)v[l]+=w*(p[n][l]-s*s*a[l]-t*t*b[l])
   }
   check(d>1e-10,'Missing interior sample '+k)
   h=v.map(x=>x/d)
   for(let n=1;n<p.length-1;n++){
    const t=T[n],z=quad(a,h,b,t),g=a.map((x,l)=>2*((1-t)*(h[l]-x)+t*(b[l]-h[l])))
    T[n]=clamp(t-((z[0]-p[n][0])*g[0]+(z[1]-p[n][1])*g[1])/(1e-10+g[0]**2+g[1]**2),.001,.999)
   }
  }
  return h
 }))
}
function prepare(j,frame){
 const result={}
 for(const [name,paths,ctrl] of [['eye',j.eyelids,j.eyeControls],['mouth',j.mouthPaths,j.mouthControls]]){
  if(!paths&&!ctrl)continue
  const q=ctrl||controls(paths),a=q.map(frame.unmap)
  check(a[3][0]-a[0][0]>.02,'Check left and right corners of '+name)
  result[name]={q,paths:paths||asPaths(q),a}
 }
 return result
}
function fitMouth(p,m){
 const a=m.a,w=a[3][0]-a[0][0],x=(a[0][0]+a[3][0])*.5
 const paths=asPaths(a),top=paths[1][16][1]
 const gap=Math.max(...sample(108,t=>{
  const j=Math.min(2,Math.floor(3*t)),u=3*t-j
  const at=k=>quad(a[links[k][0]],a[6+k],a[links[k][1]],u)[1]
  return at(j)-at(j+3)
 }))
 const closed=[1,2,6,7,8].every((k,i)=>dist(a[k],a[[4,5,9,10,11][i]])<1e-6)
 check(closed||gap>.0001,'For contact use identical upper and lower paths')
 const span=closed?0:gap, q={...p,lipTrace:1,lipShift:x,mouth:w,mouthAt:-top/p.height,lipSpan:span,mouthGap:span}
 for(let i=0;i<12;i++){q['lipPt'+i+'X']=(a[i][0]-x)/w;q['lipPt'+i+'Y']=a[i][1]-top}
 const next=lab.limit(q),rows=lab.lipLine(next).rows
 const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x)
 const poly=closed?rows[0]:rows[0].concat(rows[1].slice(1,-1).reverse())
 for(let i=0;i<poly.length-(closed?1:0);i++){
  const a=poly[i],b=poly[(i+1)%poly.length]
  check(dist(a,b)>1e-6&&(!closed||b[0]>a[0]),'Degenerate mouth segment')
  if(!closed)for(let j=i+2;j<poly.length;j++){
   if(!i&&j===poly.length-1)continue
   const c=poly[j],d=poly[(j+1)%poly.length]
   check(cross(a,b,c)*cross(a,b,d)>0||cross(c,d,a)*cross(c,d,b)>0||
    Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.min(a[0],b[0])>Math.max(c[0],d[0])||
    Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.min(a[1],b[1])>Math.max(c[1],d[1]),'Crossing mouth paths')
  }
 }
 m.limits=['lipShift','mouth','mouthAt','mouthGap'].filter(k=>Math.abs(next[k]-q[k])>1e-6)
 return next
}
function nearest([x,y],line){
 let best=Infinity,hit
 for(let i=1;i<line.length;i++){
  const [a,b]=line[i-1],u=line[i][0]-a,v=line[i][1]-b
  const t=clamp(((x-a)*u+(y-b)*v)/(u*u+v*v||1),0,1)
  const dx=a+u*t-x,dy=b+v*t-y,d=dx*dx+dy*dy
  if(d<best){best=d;hit=[dx,dy]}
 }
 return hit
}
function eyeFit(p,eye,lock=[]){
 const trace=asPaths(eye.a)
 let best=reader.paths(trace,p)
 const q=eye.a,w=q[3][0]-q[0][0],x=.5*(q[0][0]+q[3][0])
 best=lab.limit({...best,eyeW:w,eyeX:x,slant:q[3][1]-q[0][1],corner:(q[0][1]+q[3][1])*.5})
 const loss=b=>{
  const shape=lab.lids(b)
  return [1,-1].reduce((sum,sign,i)=>{
   const chain=sample(42,t=>shape.rim(-Math.cos(Math.PI*t),sign))
   for(const pt of trace.slice(3*i,3*i+3).flat()){
    const [x,y]=nearest(pt,chain);sum+=x*x+y*y
   }
   return sum
  },0)
 }
 let cost=loss(best)
 for(const step of [.03,.015,.007,.003,.001])for(const k of ['eyeH','corner','slant','arch','sharpen','arcSoft',...lab.arcKeys]){
  if(lock.includes(k))continue
  const base=best[k]
  for(const d of [-1,1]){
   const v=base+d*step*(['eyeH','corner','slant'].includes(k)?.2:1)
   const cand={...best,[k]:clamp(v,...lab.bounds[k])},c=loss(cand)
   if(c<cost){best=cand;cost=c}
  }
 }
 return lab.limit(best)
}
function auditLip(mesh){
 const g=mesh.objs[0],start=g.lipStart,end=start+17*mesh.oralEdge.length
 let minArea=Infinity
 for(const poly of g.f){
  if(!poly.some(i=>i>=start&&i<end))continue
  const [x,y]=g.v[poly[0]]
  for(let i=1;i+1<poly.length;i++){
   const [a,b]=g.v[poly[i]],[c,d]=g.v[poly[i+1]]
   minArea=Math.min(minArea,(a-x)*(d-y)-(b-y)*(c-x))
  }
 }
 check(minArea>0,'Folded mouth cells. Reduce extreme turns or move the aperture away from the nose and chin.')
 return minArea
}
function measure(lines,mesh,frame){
 const diagnostics={}
 for(const [key,obj] of Object.entries(lines)){
  const eye=key==='eye',v=eye?mesh.rims[1]:mesh.oralEdge
  const chains=eye?[v.slice(0,43).reverse(),v.slice(42).concat([v[0]])]:
   [v.slice(11,66).reverse(),v.slice(65).concat(v.slice(0,12))]
  const actual=chains.map(a=>a.map(frame.map))
  const target=obj.paths
  const stats=target.map((path,i)=>{
   const row=actual[i<3?0:1],part=eye?row:row.slice(18*(i%3),18*(i%3)+19)
   const corrections=path.map(pt=>nearest(pt,part))
   const d=corrections.map(([x,y])=>Math.hypot(x,y))
   return {rmsPx:Math.sqrt(d.reduce((s,x)=>s+x*x,0)/d.length),maxPx:Math.max(...d),corrections}
  })
  const reverse=actual.flatMap((row,i)=>row.map(pt=>Math.hypot(...nearest(pt,target.slice(i*3,i*3+3).flat()))))
  diagnostics[key]={...(!eye?{minDoubleArea:auditLip(mesh)}:{}),controls:obj.q,limits:obj.limits||[],segments:stats,actual,reverseMaxPx:Math.max(...reverse)}
 }
 return diagnostics
}
function svg(lines,diag){
 const colors=['#d7ad00','#2055ff','#08b86e','#9134d9','#ed38ab','#ef7114']
 let s=''
 for(const [i,key] of Object.keys(lines).entries()){
  const {paths}=lines[key],{actual}=diag[key]
  const pts=paths.flat().concat(actual.flat()),x=pts.map(p=>p[0]),y=pts.map(p=>p[1]),cx=(Math.min(...x)+Math.max(...x))/2,cy=(Math.min(...y)+Math.max(...y))/2
  const scale=Math.min(605/(Math.max(...x)-Math.min(...x)),470/(Math.max(...y)-Math.min(...y)))
  const point=([u,v])=>[345+690*i+(u-cx)*scale,295+(v-cy)*scale].join(',')
  const draw=(p,c,w)=>'<polyline points="'+p.map(point).join(' ')+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>'
  s+='<text x="'+(345+i*690)+'" y="32" text-anchor="middle" font-size="20" fill="#16273e">'+key+' / mesh in black</text>'
  paths.forEach((p,j)=>s+=draw(p,colors[j],8))
  actual.forEach(p=>s+=draw(p,'#151628',2))
 }
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+690*Object.keys(lines).length+'" height="565"><rect width="100%" height="100%" fill="white"/>'+s+'</svg>'
}
module.exports={auditLip,prepare,fitMouth,eyeFit,measure,svg,asPaths}
