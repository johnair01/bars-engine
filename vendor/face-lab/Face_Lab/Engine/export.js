/* Static snapshot export, neutral Y-up space. No imported image or file metadata. */
function FaceExport(painter) {
 const scale=.075
 const lin=c=>c<=.04045?c/12.92:Math.pow((Math.min(c,1)+.055)/1.055,2.4)
 const encode=s=>new TextEncoder().encode(s)
 const round4=n=>4*Math.ceil(n/4)
 const fmt=v=>v.toFixed(8)
 function obj(model) {
  const lines=['# Face Lab | Y up, +Z forward, meters, RGB appended to each vertex','# Front surface with separate eye parts. No skin weights.','s 1']
  let offset=1,tex=1,normalOffset=1
  for(const m of model.objs) {
   lines.push('o '+m.name)
   m.v.forEach((r,i)=>lines.push('v '+r.map(x=>fmt(x*scale)).join(' ')+' '+m.c[i].map(x=>x.toFixed(5)).join(' ')))
   const shaded=painter.shadingMesh(m),n=painter.prepare(shaded).norm
   for(let i=0;i<n.length;i+=3)lines.push('vn '+fmt(n[i])+' '+fmt(n[i+1])+' '+fmt(n[i+2]))
   if(m.uv)m.uv.forEach(r=>lines.push('vt '+r.map(fmt).join(' ')))
   m.f.forEach((f,k)=>lines.push('f '+f.map((i,j)=>(offset+i)+'/'+(m.uv?tex+i:'')+'/'+(normalOffset+shaded.f[k][j])).join(' ')))
   if(m.uv)tex+=m.uv.length
   normalOffset+=shaded.v.length
   offset+=m.v.length
  }
  return lines.join('\n')+'\n'
 }
 function contours(model) {
  const lines=['# Face Lab | sections of actual posed triangles | meters, Y up, +Z forward',
   '# X and Y give the cutting axis. Edge = open rim or visible feature edge.']
  let idx=1
  for(const m of model.objs)for(const plane of painter.sections(m,model)){
   lines.push('o '+m.name+'_'+plane.name)
   const ids=new Map(),adj=new Map()
   function add(v){
    const xyz=v.map(x=>fmt(x*scale)).join(' '),key=xyz.replace(/-0\.00000000/g,'0.00000000')
    if(ids.has(key))return ids.get(key)
    lines.push('v '+key);adj.set(idx,new Set());ids.set(key,idx)
    return idx++
   }
   for(let [p,q] of plane.segs){
    let i=add(p),j=add(q)
    if(i!==j){adj.get(i).add(j);adj.get(j).add(i)}
   }
   const walk=(i)=>{
    while(adj.get(i).size){
     const row=[i];let k=i
     do{
      let j=adj.get(k).values().next().value
      adj.get(k).delete(j);adj.get(j).delete(k);row.push(j);k=j
     }while(k!==i&&adj.get(k).size===1)
     lines.push('l '+row.join(' '))
    }
   }
   for(const [i,links] of adj)if(links.size===1)walk(i)
   for(const i of adj.keys())walk(i)
  }
  return lines.join('\n')+'\n'
 }

 function preset(model) {
  return JSON.stringify({format:'face-lab/v1',parameters:model.p,palette:model.palette},null,2)
 }
 function glb(model,targets=[]) {
  const scene={asset:{version:'2.0',generator:'Face Lab | analytic prototype'},scene:0,scenes:[{name:'Face',nodes:[]}],
    nodes:[],meshes:[],materials:[{name:'Vertex pigments',doubleSided:true,pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:1}}],
    buffers:[{}],bufferViews:[],accessors:[]}
  let length=0
  const mats={skin:'Skin',white:'Sclera',iris:'Iris UV',pupil:'Pupil',glint:'Reflection',ink:'Liner',lip:'Lip'}
  const parts=Object.keys(mats)
  const morphs=targets.length>0
  scene.materials=parts.map(g=>({...scene.materials[0],name:mats[g]}))
  if(morphs){
   scene.scenes[0].nodes.push(0)
   scene.nodes.push({name:'Parametric face',mesh:0})
   scene.meshes.push({name:'Portrait',primitives:[],weights:targets.map(()=>0),extras:{targetNames:targets.map(t=>t.name)}})
  }
  const arrays=[]
  function data(a,dims,bounds=false){
   const ind=a instanceof Uint16Array
   const v={buffer:0,byteOffset:length,byteLength:a.byteLength,target:ind?34963:34962}
   const acc={bufferView:scene.bufferViews.length,componentType:ind?5123:5126,type:dims===1?'SCALAR':'VEC'+dims,count:a.length/dims}
   if(bounds){
    acc.min=Array(dims).fill(Infinity);acc.max=Array(dims).fill(-Infinity)
    a.forEach((x,i)=>{const k=i%dims;acc.min[k]=Math.min(acc.min[k],x);acc.max[k]=Math.max(acc.max[k],x)})
   }
   arrays.push(new Uint8Array(a.buffer,a.byteOffset,a.byteLength))
   length+=round4(a.byteLength)
   scene.bufferViews.push(v);scene.accessors.push(acc)
   return scene.accessors.length-1
  }
  for(const source of model.objs){
   const m=painter.shadingMesh(source)
   const {norm,tri}=painter.prepare(m)
   const xyz=model.world?m.v.map(model.world):m.v
   const pos=data(Float32Array.from(xyz.flat(),x=>model.world?x:x*scale),3,true)
   const normal=data(norm,3)
   const col=m.png?null:data(Float32Array.from(m.c.flat(),lin),3)
   const indices=data(tri,1)
   const attributes={POSITION:pos,NORMAL:normal}
   if(col!==null)attributes.COLOR_0=col
   if(m.uv)attributes.TEXCOORD_0=data(Float32Array.from(m.uv.flat(),(c,i)=>i%2?1-c:c),2)
   const primitive={attributes,indices,material:parts.indexOf(m.group),mode:4}
   if(m.png){
    scene.images??=[]
    scene.textures??=[]
    const index=scene.images.length
    scene.images.push({bufferView:scene.bufferViews.length,mimeType:'image/png',name:m.name})
    scene.bufferViews.push({buffer:0,byteOffset:length,byteLength:m.png.byteLength})
    arrays.push(m.png)
    length+=round4(m.png.byteLength)
    scene.textures.push({source:index})
    primitive.material=scene.materials.length
    scene.materials.push({name:m.name,doubleSided:true,pbrMetallicRoughness:{baseColorTexture:{index},roughnessFactor:1,metallicFactor:0}})
   }
   if(morphs){
    primitive.targets=targets.map(t=>{
     const other=painter.shadingMesh(t.model.objs.find(q=>q.name===m.name))
     if(!other||m.v.length!==other.v.length)throw Error('Mismatched topology')
     const delta=new Float32Array(norm.length)
     const n2=painter.prepare(other).norm
     const nd=new Float32Array(norm.length)
     for(let i=0;i<m.v.length;i++)for(let j=0;j<3;j++){
      delta[i*3+j]=scale*(other.v[i][j]-m.v[i][j])
      nd[i*3+j]=n2[i*3+j]-norm[i*3+j]
     }
     return {POSITION:data(delta,3,true),NORMAL:data(nd,3)}
    })
    scene.meshes[0].primitives.push(primitive)
   }else{
    scene.scenes[0].nodes.push(scene.nodes.length)
    scene.nodes.push({name:m.name,mesh:scene.meshes.length})
    scene.meshes.push({name:m.name,primitives:[primitive]})
   }
  }
  scene.buffers[0].byteLength=length
  const txt=encode(JSON.stringify(scene)),n=round4(txt.length),size=28+n+length
  const buf=new Uint8Array(size),v=new DataView(buf.buffer)
  const put=(off,value)=>v.setUint32(off,value,true)
  put(0,0x46546c67);put(4,2);put(8,size);put(12,n);put(16,0x4e4f534a)
  buf.fill(32,20,20+n);buf.set(txt,20);put(20+n,length);put(24+n,0x004e4942)
  let cursor=28+n
  for(let q of arrays){buf.set(q,cursor);cursor+=round4(q.length)}
  return buf
 }
 function counts(model) {
  const r={vertices:0,quads:0,triangles:0,parts:model.objs.length}
  for(let m of model.objs){
   r.vertices+=m.v.length
   for(let f of m.f)r[f.length===4?'quads':'triangles']++
  }
  return r
 }
 // Correct the additive blink target in depth. A cheek or orbit target samples
 // the open eye. At closure the same vertex shares a different surface point.
 // Work on overlapping triangles, so a whole strand can move as a unit.
 function seatInk(model,targets){
  const shut=targets.find(t=>t.name==='Blink')
  if(!shut||model.p.blink>.5||!model.p.lashWrap)return
  const other=targets.filter(t=>t!==shut&&t.name!=='Open')
  if(!other.length)return
  const {min,max,abs,floor}=Math,groups=[[]],bins=new Map(),triangles=[],bands=[]
  function index(a){
   const id=triangles.length
   triangles.push(a)
   if(a.layer)bands.push(id)
   for(let i=floor(a.x0*22);i<=floor(a.x1*22);i++)for(let j=floor(a.y0*22);j<=floor(a.y1*22);j++){
    const k=i*256+j
    let v=bins.get(k);if(!v){v=[];bins.set(k,v)}
    v.push(id)
   }
  }
  // Find independent pieces without assuming a vertex order or strand count.
  for(const [id,obj] of shut.model.objs.entries()){
   const ink=obj.group==='ink'
   if(!ink&&obj.group!=='white'&&obj.group!=='skin')continue
   const parent=obj.v.map((_,i)=>i)
   const find=i=>parent[i]===i?i:parent[i]=find(parent[i])
   if(ink)for(const f of obj.f)for(const i of f)parent[find(i)]=find(f[0])
   const layers=new Map()
   const v=obj.v.map((p,i)=>{
    const base=model.objs[id].v[i]
    let k=0
    if(ink){
     const root=find(i)
     if(!layers.has(root)){layers.set(root,groups.length);groups.push([])}
     k=layers.get(root);groups[k].push(p)
    }
    if(p[1]<-.60||p[1]>1.28)return null
    const z=[p[2]]
    for(const t of other){
     const a=t.model.objs[id].v[i]
     if(abs(a[0]-base[0])+abs(a[1]-base[1])>1e-8)return null
     z.push(a[2]-base[2])
    }
    return {x:p[0],y:p[1],z,k}
   })
   for(const f of obj.f)for(let j=2;j<f.length;j++){
    const a=v[f[0]],b=v[f[j-1]],c=v[f[j]]
    if(!a||!b||!c)continue
    const X=b.x-a.x,Y=b.y-a.y,U=c.x-a.x,V=c.y-a.y,A=X*V-U*Y
    if(abs(A)<1e-12)continue
    index({a,b,c,X,Y,U,V,A,x0:min(a.x,b.x,c.x),x1:max(a.x,b.x,c.x),y0:min(a.y,b.y,c.y),y1:max(a.y,b.y,c.y),layer:a.k})
   }
  }
  const n=groups.length,need=new Float64Array(n*n).fill(-Infinity),gap=new Float64Array(n)
  // In projection the signed depth difference is affine over the
  // overlap. Check every corner of that polygon and sum the adverse
  // contributions of the independent depth keys.
  function test(A,B){
   if(A.x0>B.x1||A.x1<B.x0||A.y0>B.y1||A.y1<B.y0)return
   let poly=[A.a,A.b,A.c]
   const clip=B.A>0?[B.a,B.b,B.c]:[B.c,B.b,B.a]
   for(let s=0;s<3&&poly.length;s++){
    const p=clip[s],q=clip[(s+1)%3],dx=q.x-p.x,dy=q.y-p.y,cut=[]
    let prev=poly[poly.length-1],v=dx*(prev.y-p.y)-dy*(prev.x-p.x)
    for(const r of poly){
     const w=dx*(r.y-p.y)-dy*(r.x-p.x)
     if((v>=0)!==(w>=0)){
      const t=v/(v-w)
      cut.push({x:prev.x+t*(r.x-prev.x),y:prev.y+t*(r.y-prev.y)})
     }
     if(w>=0)cut.push(r)
     v=w;prev=r
    }
    poly=cut
   }
   for(const p of poly){
    const x=p.x-A.a.x,y=p.y-A.a.y,X=p.x-B.a.x,Y=p.y-B.a.y
    const a=(x*A.V-y*A.U)/A.A,b=(A.X*y-A.Y*x)/A.A
    const c=(X*B.V-Y*B.U)/B.A,d=(B.X*Y-B.Y*X)/B.A
    const depth=i=>(1-a-b)*A.a.z[i]+a*A.b.z[i]+b*A.c.z[i]-(1-c-d)*B.a.z[i]-c*B.b.z[i]-d*B.c.z[i]
    const base=depth(0),sgn=base<0?-1:1
    const front=sgn>0?A.layer:B.layer,back=sgn>0?B.layer:A.layer
    if(!front)continue
    let required=min(.0013,abs(base)*.45)-abs(base)
    for(let k=1;k<=other.length;k++)required-=min(0,sgn*depth(k))
    const pair=front*n+back
    need[pair]=max(need[pair],required)
   }
  }
  const seen=new Int32Array(triangles.length).fill(-1)
  for(const id of bands){
   const a=triangles[id]
   for(let i=floor(a.x0*22);i<=floor(a.x1*22);i++)for(let j=floor(a.y0*22);j<=floor(a.y1*22);j++){
    for(const k of bins.get(i*256+j)){
     const b=triangles[k]
     if(seen[k]===id||a.layer===b.layer||(b.layer&&id<k))continue
     seen[k]=id
     test(a,b)
    }
   }
  }
  // Propagate clearance through stacked layers. Leave other styles
  // untouched if a valid depth ordering would require an excessive lift.
  for(let t=0;t<n;t++){
   let changes=0
   for(let i=1;i<n;i++)for(let j=0;j<n;j++){
    const up=need[i*n+j]+gap[j]
    if(up>gap[i]+1e-12){gap[i]=up;changes++}
   }
   if(!changes)break
   if(t===n-1)return
  }
  if(Math.max(...gap)>.032)return
  for(let i=1;i<n;i++)if(gap[i]>0)for(const v of groups[i])v[2]+=gap[i]
 }
 function variants(model,engine){
   const p=model.p
   const values=[
    ['Blink','blink',.98],['Open','blink',0],
    ['Orbit_Front','orbitZ',p.orbitZ+.032],['Orbit_Back','orbitZ',p.orbitZ-.032],
    ['Socket_Deep','socket',p.socket+.024],['Cheek_Full','cheek',p.cheek+.026],
    ['Cheek_Flat','cheek',p.cheek-.022],['Iris_Flat','bowl',0],
    ['Nose_Low','nose',p.nose-.046]]
   if(p.noseSharp!=null)values.push(['Ridge_Soft','noseSharp',0],['Ridge_Sharp','noseSharp',1])
   values.push(p.mouthGap<=.03?['Mouth_Open','mouthGap',.16]:['Mouth_Close','mouthGap',0])
   if(p.mouthGap>.03){
    values.push(['Smile_Soft','mouthGap',p.mouthGap*.54],['Smile_Wide','mouth',p.mouth*1.085])
   }
   const result=values.filter(([n,k,v])=>Math.abs(engine.limit({...p,[k]:v})[k]-p[k])>1e-5)
    .map(([name,k,v])=>({name,model:engine.build({...p,[k]:v},model.palette,k==='mouthGap'||k==='mouth'?model:null)}))
    .filter(t=>t.model.objs.some((o,i)=>o.v.some((v,j)=>v.some((x,k)=>Math.abs(x-model.objs[i].v[j][k])>1e-7))))
   seatInk(model,result)
   return result
  }
 return {glb,obj,preset,counts,variants,contours}
}
if(typeof module!=='undefined')module.exports=FaceExport;
