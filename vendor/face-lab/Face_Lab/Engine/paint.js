/* Deterministic orthographic mesh renderer shared between the viewer and proof renders. */
function FacePainter(makeCanvas){
 const {sin,cos,abs,sqrt,min,max,pow,ceil,floor,hypot}=Math
 const rad=Math.PI/180, sat=x=>max(0,min(1,x))
 const parts=['skin','white','iris','pupil','glint','ink','lip']
 const id={skin:1,white:2,iris:3,pupil:4,glint:5,ink:6,lip:7}
 // The upper facet has its own corner normals. Positions in the editable
 // mesh stay welded. Only the render buffer needs a second normal per edge.
 function shadingMesh(m){
  if(!m?.lashUpper)return m
  if(m.facets)return m.facets
  const v=m.v.slice(),c=m.c.slice(),indices=new Map()
  const f=m.f.map((face,i)=>!m.lashUpper.has(i)?face:face.map(k=>{
   if(!indices.has(k)){
    indices.set(k,v.length)
    v.push(m.v[k])
    c.push(m.c[k].map((x,d)=>min(1,x+[.072,.079,.108][d])))
   }
   return indices.get(k)
  }))
  m.facets={v,c,f,name:m.name,side:m.side,group:m.group}
  Object.defineProperty(m.facets,'shared',{value:m})
  return m.facets
 }

 function prepare(m){
  if(m.gl)return m.gl
  const norm=new Float32Array(3*m.v.length),tri=[],edges=new Set(),v=m.v
  for(let f of m.f){
   for(let i=0;i<f.length;i++){
    let j=f[i],k=f[(i+1)%f.length]
    edges.add(min(j,k)*65536+max(j,k))
   }
   for(let j=2;j<f.length;j++){
    let a=f[0],b=f[j-1],c=f[j]
    tri.push(a,b,c)
    let p=v[a],q=v[b],r=v[c],x=q[0]-p[0],y=q[1]-p[1],z=q[2]-p[2],u=r[0]-p[0],w=r[1]-p[1],t=r[2]-p[2]
    let X=y*t-z*w,Y=z*u-x*t,Z=x*w-y*u
    let size=1/Math.sqrt(Math.max(1e-22,hypot(X,Y,Z)))
    for(let h of [a,b,c]){
     norm[h*3]+=X*size;norm[h*3+1]+=Y*size;norm[h*3+2]+=Z*size
    }
   }
  }
  for(let j=0;j<norm.length;j+=3){
   const n=hypot(norm[j],norm[j+1],norm[j+2])||1
   norm[j]/=n;norm[j+1]/=n;norm[j+2]/=n
  }
  if(m.tangents)m.tangents(norm)
  m.gl={norm,tri:new Uint16Array(tri),edges:new Uint32Array(edges),proj:new Float32Array(6*v.length)}
  return m.gl
 }
 function view(yaw,pitch){
  const s=sin(yaw*rad),c=cos(yaw*rad),u=cos(pitch*rad),v=sin(pitch*rad)
  return {s,c,u,v,map:(x,y,z)=>[x*c+z*s,(z*c-x*s)*v-y*u,(z*c-x*s)*u+y*v]}
 }
 // Intersection curves from the actual posed triangles. Their sampling is independent
 // of the underlying quad edges. Preserve ordered plane groups for the line OBJ.
 function sections(m,model){
  if(m.sectionCache)return m.sectionCache
  const {p,a}=model,lines=[],v=m.v,s=m.side,geo=prepare(m)
  const key=(a,b)=>min(a,b)*65536+max(a,b)
  const boundary=new Set()
  for(let f of m.f)for(let i=0;i<f.length;i++){
   const k=key(f[i],f[(i+1)%f.length])
   if(!boundary.delete(k))boundary.add(k)
  }
  if(m.group!=='white'){
   const segs=Array.from(boundary,k=>[v[k>>>16],v[k&65535]])
   lines.push({axis:2,name:'Edge',segs,heavy:true})
  }
  const xs=m.group==='skin'?[-.96,-.825,-.684,-.5,-.336,-.192,-.083,0,.083,.192,.336,.5,.684,.825,.96]:
    ['iris','white'].includes(m.group)?[-.65,0,.65].map(u=>(a.ix+u*a.rx)*s):[]
  const ys=m.group==='skin'?[...[-.94,-.835,-.72,-.635,-.525,-.40,-.28,-.195,-.10].map(t=>t*p.height),0,.10,.20,.30,.43,.60,.8,1,1.2,1.4,1.6]:
    ['iris','white'].includes(m.group)?[-.73,-.39,0,.39,.73].map(t=>a.iy+t*a.ry):[]
  for(let ax=0;ax<2;ax++){
   const tri=geo.tri,values=ax?ys:xs,targets=values.map(()=>[])
   if(!values.length)continue
   for(let i=0;i<tri.length;i+=3){
    const b=v[tri[i]],c=v[tri[i+1]],d=v[tri[i+2]],l=min(b[ax],c[ax],d[ax]),r=max(b[ax],c[ax],d[ax])
    for(let j=0;j<values.length;j++){
     const h=values[j];if(h<l||h>=r)continue
     const seg=[]
     function cut(u,t){
      if((u[ax]>h)===(t[ax]>h))return
      const z=(h-u[ax])/(t[ax]-u[ax])
      seg.push([lerp(u[0],t[0],z),lerp(u[1],t[1],z),lerp(u[2],t[2],z)])
     }
     cut(b,c);cut(c,d);cut(d,b)
     if(seg.length===2&&abs(seg[0][0]-seg[1][0])+abs(seg[0][1]-seg[1][1])+abs(seg[0][2]-seg[1][2])>1e-8)targets[j].push(seg)
    }
   }
   targets.forEach((segs,j)=>{if(segs.length)lines.push({segs,axis:ax,name:(ax?'Y':'X')+String(j).padStart(2,'0'),heavy:abs(values[j])<1e-8||(ax===0?abs(abs(values[j])-.5)<1e-6:abs(values[j]+.4*p.height)<1e-6)})})
  }
  m.sectionCache=lines
  return lines
 }

 let saved={}
 function render(ctx,model,o={}){
  const {x=0,y=0,width:W,height:H,yaw=0,pitch=0,zoom=1,mode='color',ss=1.5,panX=0,panY=0,
         eye=false,eyeSide=1,spread=0,alpha=1,clip='none',layers=null,marker=false,wire=false}=o
  const w=Math.round(W*ss),h=Math.round(H*ss),size=w*h
  if(size<1)return
  if(saved.w!==w||saved.h!==h){
   const can=makeCanvas(w,h),cx=can.getContext('2d')
   saved={w,h,can,cx,img:cx.createImageData(w,h),depth:new Float32Array(size),type:new Uint8Array(size)}
  }
  const {can,cx,img,depth,type}=saved,rgb=img.data
  depth.fill(-1e4);type.fill(0);rgb.fill(0)
  const sign=eyeSide<0?-1:1
  const cam=view(eye?-sign*(o.freeOrbit?yaw:Math.abs(yaw)):yaw,pitch),{s,c,u,v}=cam
  const ratio=o.scale||min(W/(eye?1.16:model.p.ears?max(2.71,2.38+2.15*model.p.earLength):2.71),H/(eye?1.025:2.99+(model.p.height-1.05)))*zoom
  const scl=ratio*ss
  const center=o.center||(eye?[sign*model.a.ix,model.a.iy,model.a.iz+spread*.10]:[0,((model.p.maskTop??1.76)-model.p.height)*.5,-.45])
  const off=cam.map(...center)
  // Keep the same point centered across zoom, viewport resize and PNG export.
  const tx=w*.5+panX*ss+((o.pan?.x??0)-off[0])*scl
  const ty=h*.5+panY*ss+((o.pan?.y??0)-off[1])*scl
  const contours=mode==='contours',clay=mode==='clay'||contours,wf=mode==='wire'||wire
  const seen=[]
  for(let m of model.objs){
   if(layers&&layers[m.group]===false)continue
   if(eye&&spread>0&&m.side===-sign)continue
   // The lab is an open facial shell. At rest the independent lip
   // edges already coincide. Omit the concealed oral cavity through
   // the open back, except in explicit isolation and section views.
   if(m.group==='lip'&&(eye||(model.p.mouthGap===0&&model.oralEdge&&clip==='none'&&layers?.skin!==false&&!o.showInterior)))continue
   m=shadingMesh(m)
   const {norm,tri,proj}=prepare(m),k=id[m.group]
   const delta=spread*({skin:-.55,ink:-.55,white:-.24,iris:.16,pupil:.37,glint:.59}[m.group]||0)
   const pts=m.v
   for(let j=0;j<pts.length;j++){
    const pt=pts[j],ix=6*j,nn=3*j,xx=pt[0],yy=pt[1],zz=pt[2]+delta,ax=zz*c-xx*s
    proj[ix]=tx+(xx*c+zz*s)*scl
    proj[ix+1]=ty+(ax*v-yy*u)*scl
    proj[ix+2]=ax*u+yy*v
    const nx=norm[nn],ny=norm[nn+1],nz=norm[nn+2],ux=nx*c+nz*s,uy=ny*u-(nz*c-nx*s)*v,uz=ny*v+(nz*c-nx*s)*u
    const np=-ux*.41+uy*.51+uz*.756,fr=sat(abs(uz)),d=sat(.21+.79*np)
    let [r,g,b]=m.c[j]
    if(clay||wf){
     let f=.66+.34*d-.084*(1-fr)
     let val=[1,.95,.83,.59,1,.35,.43][k-1]
     // Contact occlusion belongs to the two skin rims, never the cavity.
     if(clay&&k===1&&j>=m.lipStart&&j<m.lipEnd)val=.51
     if(clay&&k===1&&m.contact?.has(j))val=.63
     if(wf)f=.76+.24*d
     r=.96*val*f;g=.968*val*f;b=val*(.97*f+.03)
     if(contours){const c=k===1?.63:k===6?.21:.38;r+=c*(.982-r);g+=c*(.989-g);b+=c*(1-b)}
    } else if(k===1){
     const occ=(1/(1+Math.exp(6.4*(np-.04))))*.72+.28*(1-fr)**3
     const shade=max(.54,min(1.014,.935+.078*d-.154*occ))
     r*=shade+.02;g*=shade-.013*occ;b*=shade+.035*occ
    } else if(k===2) {
     const f=.94+.06*d
     r*=f;g*=f;b*=f
    }
    proj[ix+3]=r*255;proj[ix+4]=g*255;proj[ix+5]=b*255
   }
   for(let n=0;n<tri.length;n+=3){
    const ia=tri[n]*6,ib=tri[n+1]*6,ic=tri[n+2]*6
    const x0=proj[ia],y0=proj[ia+1],z0=proj[ia+2],x1=proj[ib],y1=proj[ib+1],x2=proj[ic],y2=proj[ic+1]
    const dx=x1-x0,dy=y1-y0,dx2=x2-x0,dy2=y2-y0,det=dx*dy2-dy*dx2
    if(abs(det)<1e-7)continue
    if(det>0&&k===1&&o.cull)continue
    if(clip!=='none'){
     const axis=clip==='horizontal'?1:0,target=o.slice??(axis===1?model.a.iy:model.a.ix)
     if((pts[tri[n]][axis]+pts[tri[n+1]][axis]+pts[tri[n+2]][axis])/3>target)continue
    }
    if(eye&&spread>0&&(k===1||k===6))continue
    const xmin=max(0,ceil(min(x0,x1,x2))),xmax=min(w-1,floor(max(x0,x1,x2)))
    const ymin=max(0,ceil(min(y0,y1,y2))),ymax=min(h-1,floor(max(y0,y1,y2)))
    if(xmax<xmin||ymax<ymin)continue
    const scale=1/det,di=dy2*scale,dj=-dy*scale
    for(let iy=ymin;iy<=ymax;iy++){
     let ii=((xmin-x0)*dy2-(iy-y0)*dx2)*scale,jj=(dx*(iy-y0)-dy*(xmin-x0))*scale,addr=iy*w+xmin
     for(let ix=xmin;ix<=xmax;ix++,addr++,ii+=di,jj+=dj){
      if(ii<-.000001||jj<-.000001||ii+jj>1.000001)continue
      const aa=1-ii-jj
      const z=aa*z0+ii*proj[ib+2]+jj*proj[ic+2]
      if(z<=depth[addr])continue
      depth[addr]=z;type[addr]=k
      let c=addr*4
      rgb[c]=aa*proj[ia+3]+ii*proj[ib+3]+jj*proj[ic+3]
      rgb[c+1]=aa*proj[ia+4]+ii*proj[ib+4]+jj*proj[ic+4]
      rgb[c+2]=aa*proj[ia+5]+ii*proj[ib+5]+jj*proj[ic+5]
      rgb[c+3]=255
     }
    }
   }
   seen.push(m)
  }
  if(contours){
   const n=max(1,Math.round(ss*1.12)),l=n*w
   for(let j=l+n;j<size-l-n;j++){
    if(type[j]!==1||depth[j]-min(depth[j+n],depth[j-n],depth[j+l],depth[j-l])<.155)continue
    const q=j*4
    rgb[q]=65;rgb[q+1]=83;rgb[q+2]=99
   }
  }
  if(o.outlines!==false&&!wf&&!clay){
   let n=max(1,Math.round(ss*.87)),l=n*w
   // A recessed eye is not an ink stroke. Ignore only the neighbours
   // across the aperture, keeping silhouettes and the iris contour.
   const sample=(k,i)=>{
    const a=type[i]
    if((k===1&&a>=2&&a<=5)||(k>=2&&k<=3&&a===1)||(k===2&&a===2))return Infinity
    return depth[i]
   }
   for(let j=l+n;j<size-l-n;j++){
    if(j%w<n||j%w>=w-n)continue
    let k=type[j]
    if(k!==1&&k!==2&&k!==3)continue
    let diff=depth[j]-min(sample(k,j+n),sample(k,j-n),sample(k,j+l),sample(k,j-l))
    if(diff<(k===1?(o.skinDepth??.079):.10))continue
    let q=j*4,b=(k===1?.76:k===2?.27:.36)
    rgb[q]=rgb[q]*(1-b)+97*b;rgb[q+1]=rgb[q+1]*(1-b)+47*b;rgb[q+2]=rgb[q+2]*(1-b)+75*b
   }
  }
  cx.putImageData(img,0,0)
  if(wf){
   cx.strokeStyle='#1f364acc';cx.lineCap='round';cx.lineWidth=max(1,ss*.71)
   for(let m of seen){
    let {proj,edges}=m.gl
    cx.beginPath()
    for(let li of edges){
     const j=(li>>>16)*6,k=(li&65535)*6,l=proj[j],n=proj[j+1],dx=proj[k]-l,dy=proj[k+1]-n
     const count=max(1,ceil(max(abs(dx),abs(dy))/4))
     let draw=false
     for(let u=0;u<count;u++){
      const t=(u+.5)/count,px=Math.round(l+t*dx),py=Math.round(n+t*dy)
      if(px<0||px>=w||py<0||py>=h||lerp(proj[j+2],proj[k+2],t)+.005<depth[py*w+px]){draw=false;continue}
      if(!draw)cx.moveTo(l+dx*u/count,n+dy*u/count)
      cx.lineTo(l+(u+1)*dx/count,n+(u+1)*dy/count);draw=true
     }
    }
    cx.stroke()
   }
  }
  if(contours){
   cx.lineJoin='round';cx.lineCap='round'
   for(let m of seen){
    const delta=spread*({skin:-.55,ink:-.55,white:-.24,iris:.16,pupil:.37,glint:.59}[m.group]||0)
    const xyz=pt=>{
     const q=cam.map(pt[0],pt[1],pt[2]+delta)
     return [tx+q[0]*scl,ty+q[1]*scl,q[2]]
    }
    for(const {axis,segs,heavy} of sections(m.shared||m,model)){
     let tone=axis===2?'#293849':m.group==='white'?'#217b81':m.group==='iris'?'#6847a0':axis?'#1c7774':'#79628e'
     cx.strokeStyle=tone;cx.lineWidth=max(1,ss*(heavy?(axis===2?1.28:1.22):.79))
     cx.globalAlpha=heavy?.97:.65;cx.beginPath()
     for(const [b,d] of segs){
      const A=xyz(b),B=xyz(d),dx=B[0]-A[0],dy=B[1]-A[1]
      const n=max(1,ceil(max(abs(dx),abs(dy))/2))
      let drawing=false
      for(let j=0;j<n;j++){
       const t=(j+.5)/n,l=Math.round(A[0]+dx*t),h0=Math.round(A[1]+dy*t)
       if(l<0||l>=w||h0<0||h0>=h||lerp(A[2],B[2],t)+max(axis===2&&m.group==='skin'?.036:.005,2.25/scl)<depth[h0*w+l]){drawing=false;continue}
       if(!drawing)cx.moveTo(A[0]+dx*j/n,A[1]+dy*j/n)
       cx.lineTo(A[0]+dx*(j+1)/n,A[1]+dy*(j+1)/n);drawing=true
      }
     }
     cx.stroke()
    }
   }
   cx.globalAlpha=1
  }

  ctx.save();ctx.globalAlpha=alpha;ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
  ctx.drawImage(can,x,y,W,H);ctx.restore()
  return {map:(pt)=>{let q=cam.map(...pt);return [x+(tx+scl*q[0])/ss,y+(ty+scl*q[1])/ss]},ratio,depth,type,w,h}
 }
 const lerp=(a,b,t)=>a+(b-a)*t
 return {render,view,prepare,parts,sections,shadingMesh}
}
if(typeof module!=='undefined')module.exports=FacePainter
