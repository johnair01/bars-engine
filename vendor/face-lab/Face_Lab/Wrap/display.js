function PaintWrap(ctx,paint,T,result,o){
 const {width:w,height:h,yaw=0,pitch=0,zoom=1,ss=1.6,style='flow'}=o
 const {v,f,model,paths,map}=result
 const skin=result.skin??={v,f,c:v.map(()=>[1,1,1]),group:'skin'}
 // A shared rim touches the interior wall. Use the exterior skin tangent
 // for lighting, without carrying the wall normal out across the lip.
 if(!skin.tangents&&model.a.rawZ){
  const [rim,...rows]=paths.filter(([tag])=>tag==='mouth').map(([,ids])=>ids)
  const sample=new Set(rim)
  if(result.regions){
   f.forEach((face,k)=>{if(result.regions[k]==='mouth')for(const i of face)sample.add(i)})
  }else{
   const support=new Set(rows.flat())
   for(const face of f)if(face.some(i=>support.has(i)))for(const i of face)sample.add(i)
  }
  skin.contact=new Set(rim)
  skin.tangents=norm=>{
   result.neckNormals?.(norm)
   const z=model.a.rawZ,e=.0001
   for(const i of sample){
    const [x,y]=v[i],u=z(x-e,y)-z(x+e,y),w=z(x,y-e)-z(x,y+e)
    const l=Math.hypot(u,w,2*e)
    norm.set([u/l,w/l,2*e/l],3*i)
   }
  }
 }

 let center=[0,(1.66-model.p.height)*.5,-.91]
 let scale=zoom*Math.min(w/Math.max(2.91,2.05+.04+2*model.p.earLength,2.14*Math.max(...v.map(q=>q[0]))),h/(2.08+model.p.height))
 if(result.head&&style!=='target'){
  const top=Math.max(...v.map(q=>q[1]))
  const span=o.frame==='bust'?.53/result.scale:top-Math.min(...v.map(q=>q[1]))
  center=[0,top-span/2,-result.offset[2]/result.scale]
  scale=zoom*.925*Math.min(w/(o.frame==='bust'?.55/result.scale:2*Math.max(...v.map(q=>Math.abs(q[0])))),h/span)
 }
 if(o.center)center=o.center
 if(o.scale)scale=o.scale
 const opts={width:w,height:h,yaw,pitch,ss,center,scale,pan:o.pan,mode:'clay',wire:['flow','wire'].includes(style)}
 // At full-body scale a single pixel covers more surface depth.
 if(result.head)opts.skinDepth=Math.max(.079,10/scale)
 if(style==='color'){
  const look=o.appearance
  return paint.render(ctx,o.skinOnly?{...look,objs:[look.objs[0]]}:look,{...opts,mode:'color'})
 }
 if(style==='target')return paint.render(ctx,{...model,objs:[model.objs[0]]},opts)
 const r=paint.render(ctx,{p:model.p,a:model.a,objs:[skin]},opts)
 if(style!=='flow')return r
 const P=skin.gl.proj,normal=skin.gl.norm,cam=paint.view(yaw,pitch)
 const facing=i=>{const j=i*3;return cam.map(normal[j],normal[j+1],normal[j+2])[2]}
 ctx.save();ctx.lineCap='round';ctx.lineJoin='round'
 const colors={eye:'#036bbe',mouth:'#c8305c',jaw:'#0a897f',ear:'#ce681c',root:'#75278d',neck:'#7533b9'}
 const boundary=paths.filter(x=>x[0]==='jaw').at(-1)
 function path(indices,color,weight,closed=true){
  ctx.strokeStyle=color;ctx.lineWidth=weight;ctx.beginPath()
  indices.slice(closed?0:1).forEach((_,j)=>{
   const a=indices[j]*6,b=indices[(j+1)%indices.length]*6
   if(weight<2.7&&Math.max(facing(a/6),facing(b/6))<-.12)return
   const x=P[a],y=P[a+1],z=P[a+2],dx=P[b]-x,dy=P[b+1]-y,dz=P[b+2]-z
   let prev=false,n=Math.ceil(Math.hypot(dx,dy)/1.6)
   for(let i=0;i<n;i++){
    const t=(i+.5)/n,u=Math.floor(x+t*dx),l=Math.floor(y+t*dy)
    if(u<0||u>=r.w||l<0||l>=r.h||r.depth[l*r.w+u]>z+t*dz+.005){prev=false;continue}
    if(!prev)ctx.moveTo((x+dx*i/n)/ss,(y+dy*i/n)/ss)
    ctx.lineTo((x+dx*(i+1)/n)/ss,(y+dy*(i+1)/n)/ss);prev=true
   }
  });ctx.stroke()
 }
 for(let item of paths){
  const [key,indices]=item
  path(indices,item===boundary?'#005f59':colors[key],item===boundary?2.65:key==='neck'?2.8:key==='jaw'?1.15:1.55)
 }
 path(result.nosePath||[2,3,4,5,6,7,8,9].map(i=>map[T.keys[i+',0']]),'#d29211',1.85,false)
 ctx.restore()
 return r
}
if(typeof module!=='undefined')module.exports=PaintWrap



