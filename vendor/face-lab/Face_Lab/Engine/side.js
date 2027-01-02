/* Optional upright profile. At the same height, compare the skin envelope to the
 * midpoint of the near iris VISIBLE through the aperture, including scleral occlusion.
 * It is a projected one-dimensional measurement, not the actual centre of the iris. */
function ProfileFit(lab){
 const {abs,min,max}=Math
 function segments(obj,y=0){
  const parts=[],v=obj.v
  for(const f of obj.f){
   for(let k=2;k<f.length;k++){
    const t=[v[f[0]],v[f[k-1]],v[f[k]]],a=[]
    for(let j=0;j<3;j++){
     const p=t[j],q=t[(j+1)%3]
     if((p[1]>y)===(q[1]>y))continue
     const w=(y-p[1])/(q[1]-p[1])
     a.push([p[2]+w*(q[2]-p[2]),p[0]+w*(q[0]-p[0])])
    }
    if(a.length<2||abs(a[0][0]-a[1][0])<1e-10)continue
    if(a[1][0]<a[0][0])a.reverse()
    parts.push(a)
   }
  }
  return parts
 }
 // Depth along the line of sight is +X, image abscissa is Z.
 function fromSegments(skin,white,iris){
  const lo=min(...iris.map(a=>a[0][0])),hi=max(...iris.map(a=>a[1][0]))
  if(!(hi-lo>.0001)||!skin.length)return null
  const n=1152,step=(hi-lo)/n
  function fill(parts){
   const z=new Float64Array(n).fill(-Infinity)
   for(const [[p,x],[q,r]] of parts){
    let i=max(0,Math.ceil((p-lo)/step-.5)),end=min(n,Math.ceil((q-lo)/step-.5))
    for(;i<end;i++)z[i]=max(z[i],x+(r-x)*(lo+step*(i+.5)-p)/(q-p))
   }
   return z
  }
  const s=fill(skin.concat(white)),t=fill(iris)
  let a=n,b=-1
  for(let i=0;i<n;i++)if(t[i]>s[i]){a=min(a,i);b=i}
  if(b-a<3)return null
  const bridge=max(...skin.map(c=>c[1][0])),center=lo+step*(a+b+1)*.5
  return {bridge,center,gap:bridge-center,width:step*(b-a+1)}
 }
 function measure(m){
  const at=group=>segments(m.objs.find(o=>o.side>=0&&o.group===group))
  return fromSegments(at('skin'),at('white'),at('iris'))
 }
 function solve(raw,distance,model){
  if(!Number.isFinite(distance)||distance<=.02||distance>.65)throw new RangeError('Check the side bridge, iris and chin positions.')
  const input=lab.limit(raw)
  if(input.blink>.20)throw new RangeError('Open the eyes before aligning the side view.')
  const m=model||lab.build(input),start=measure(m)
  if(!start)throw new RangeError('Adjust the eye shape to reveal the iris at eye level.')
  const norm=(p,r)=>({p,r,loss:abs(r.gap-distance)})
  let best=norm(input,start),curr=best
  for(let j=0;j<3&&best.loss>.00045;j++){
   const p=lab.limit({...input,orbitZ:curr.p.orbitZ+curr.r.gap-distance})
   if(abs(p.orbitZ-curr.p.orbitZ)<.00002)break
   const r=measure(lab.build(p));if(!r)break
   curr=norm(p,r)
   if(curr.loss<best.loss)best=curr
  }
  return {p:best.p,before:start,after:best.r,distance,limited:best.loss>.003,error:best.loss}
 }
 function target(raw,bridge,iris,chin){
  const dy=chin[1]-bridge[1],dx=iris[0]-bridge[0]
  if(!(dy>=12&&abs(dx)>=3))throw new RangeError('Mark the bridge, iris and chin in sequence on one side view.')
  return {distance:lab.limit(raw).height*abs(dx)/dy,scale:dy/lab.limit(raw).height,direction:dx>0?-1:1}
 }
 return {target,solve,measure,segments,fromSegments}
}
if(typeof module!=='undefined')module.exports=ProfileFit
