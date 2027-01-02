'use strict'
const assert=require('node:assert/strict')
const {solver,binding}=require('./fit.cjs')
const {lab,priorDepth}=require('../Engine/face.cjs')
const {faces}=require('../Engine/library.json')
const template=require('./template.json')
const edge=(i,j)=>Math.min(i,j)+':'+Math.max(i,j)
const sub=(a,b)=>a.map((x,i)=>x-b[i])
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
function validate(r){
 const edges=new Map(),used=new Set()
 const folds={},ratios=[]
 for(let n=0;n<r.f.length;n++){
  const f=r.f[n],q=f.map(i=>r.v[i])
  assert.equal(new Set(f).size,4)
  const normal=cross(sub(q[2],q[0]),sub(q[3],q[1]))
  const lengths=[]
  let folded=false
  for(let k=0;k<4;k++){
   used.add(f[k])
   const j=(k+1)%4,id=edge(f[k],f[j])
   edges.set(id,(edges.get(id)||0)+1)
   const a=sub(q[j],q[k]),b=sub(q[(k+3)%4],q[k])
   lengths.push(Math.hypot(...a))
   if(!(dot(normal,cross(a,b))>0))folded=true
  }
  const tag=r.regions[n]
  if(folded)folds[tag]=(folds[tag]||0)+1
  if(tag==='eye')ratios.push(Math.max(...lengths)/Math.min(...lengths))
 }
 assert.equal(used.size,r.v.length)
 assert(Math.max(...edges.values())<=2)
 assert.equal(r.paths.at(-1)[1].length,r.level?72:36)
 r.neck.forEach((i,j)=>assert.equal(edges.get(edge(i,r.neck[(j+1)%r.neck.length])),1))
 for(const [,line] of r.paths)line.forEach((i,k)=>assert(edges.has(edge(i,line[(k+1)%line.length]))))
 assert.equal(r.neck.length,r.level?24:12)
 if(!r.level)for(const i of r.neck)assert.deepEqual(r.positions[i],binding.vertices[binding.bodyIndex[i]])
 return {quads:r.f.length,folds,maxEyeRatio:+Math.max(...ratios).toFixed(2)}
}
function checkAppearance(r){
 const {objs}=solver.appearance(r)
 assert.equal(objs[0].v,r.v)
 assert.equal(objs[0].f,r.f)
 const walls=r.paths.filter(([tag])=>tag==='eye').map(([,ids])=>ids)
 for(const m of objs){
  assert.equal(m.c.length,m.v.length)
  assert(m.v.every(q=>q.every(Number.isFinite))&&m.c.every(c=>c.every(Number.isFinite)))
  assert(m.f.every(f=>f.every(i=>Number.isInteger(i)&&i>=0&&i<m.v.length)))
 }
 for(const side of [-1,1]){
  const parts=objs.filter(m=>m.side===side)
  const cup=parts.find(m=>m.group==='white')
  const rim=walls[side>0?0:1]
  const seam=new Set(cup.v.slice(0,rim.length))
  assert(rim.every(i=>seam.has(r.v[i])),'fitted eye seam')
  const iris=parts.find(m=>m.group==='iris')
  assert.equal(iris.uv.length,iris.v.length)
  for(const group of ['pupil','glint'])assert(parts.some(m=>m.group===group))
  const lash=parts.find(m=>m.name.startsWith('Lashes'))
  const source=r.model.objs.find(m=>m.name===lash.name)
  assert.equal(lash.f,source.f)
  assert.equal(lash.v.length,source.v.length)
  assert(lash.lashUpper?.size||lash.tangents,'lash facet shading')
  assert(parts.some(m=>m.name.startsWith('Brows')))
 }
}
function checkBody(r){
 const b=solver.connect(r,binding),start=binding.bodyIndex[12]
 if(!r.level){
  assert.equal(b.v.length,start+r.v.length-12)
  assert.deepEqual(b.positions.slice(0,start),binding.vertices.slice(0,start))
  assert.deepEqual(b.f.slice(0,-r.f.length),binding.faces.slice(0,-template.faces.length))
 }else{
  assert.equal(b.f.length-r.f.length,4*(binding.faces.length-template.faces.length))
  assert(b.v.every(q=>q.every(Number.isFinite)))
  assert.equal(new Set(b.f.flat()).size,b.v.length)
 }
 for(const [i,j] of b.headIndex.entries())assert.deepEqual(b.positions[j],r.positions[i])
 const rim=new Set(b.neck)
 const uses=[]
 b.f.forEach((face,k)=>face.forEach((i,j)=>{
  const q=face[(j+1)%4]
  if(rim.has(i)&&rim.has(q))uses.push([i,q,b.regions[k]==='body',k])
 }))
 assert.equal(uses.length,2*b.neck.length)
 b.neck.forEach((i,k)=>{
  const j=b.neck[(k+1)%b.neck.length]
  const pair=uses.filter(([a,c])=>edge(a,c)===edge(i,j))
  assert.equal(pair.length,2)
  assert.notEqual(pair[0][0],pair[1][0])
  assert.notEqual(pair[0][2],pair[1][2])
  if(r.level){
   const [a,c]=pair.map(([, , ,index])=>{
    const [p,q,s,t]=b.f[index].map(id=>b.v[id])
    return cross(sub(s,p),sub(t,q))
   })
   assert(dot(a,c)>Math.cos(5*Math.PI/180)*Math.hypot(...a)*Math.hypot(...c),'collar seam crease')
  }
 })
 checkAppearance(b)
}
function check(p){
 const low=solver.fitLow(lab.build(p)),raw=solver.subdivide(low),r=solver.refit(raw)
 checkAppearance(low)
 checkAppearance(r)
 checkBody(low)
 checkBody(r)
 const initial=validate(low)
 assert.deepEqual(initial.folds,{})
 for(const j of [0,1]){
  const strip=['13,'+j,'g,1,'+j,'g,2,'+j,'g,3,'+j,'v,'+j]
  const depths=strip.map(k=>low.v[low.map[template.keys[k]]][2])
  assert(depths.slice(1).every((z,k)=>z<depths[k]),'chin-to-throat reversal')
 }
 assert.equal(r.f.length,4*low.f.length)
 assert.deepEqual(raw.f,r.f)
 for(let j=0;j<low.v.length;j++)assert.equal(low.v[j].length,3)
 for(const [tag,line] of r.paths)if(tag==='eye')assert.equal(line.length,36)
 // Measure the actual edges through the chin, including the midline vertex.
 const jaw=r.paths.filter(([tag])=>tag==='jaw').slice(-2)
 assert.equal(jaw.length,2)
 // Check both sides of the neck where it turns into the back of the head.
 const rear=new Map()
 let joins=0
 for(let n=0;n<r.f.length;n++){
  const tag=r.regions[n]
  if(tag!=='neck'&&tag!=='nape'&&tag!=='under')continue
  const face=r.f[n], [a,b,c,d]=face.map(i=>r.v[i])
  const normal=cross(sub(c,a),sub(d,b))
  face.forEach((i,j)=>{
   const k=edge(i,face[(j+1)%4]),prev=rear.get(k)
   if(prev&&prev.tag!==tag&&(prev.tag==='neck'||tag==='neck')){
    const nape=prev.tag==='nape'||tag==='nape'
    if(nape)joins++
    const limit=nape?16:21
    assert(dot(normal,prev.normal)>Math.cos(limit*Math.PI/180)*Math.hypot(...normal)*Math.hypot(...prev.normal),'neck junction')
   }
   rear.set(k,{tag,normal})
  })
 }
 assert(joins>0,'missing nape junction')
 // Follow the cross strips on both sides. Check the recess behind the
 // mandibular edge independently of vertex normals and camera lighting.
 const neighbors=r.v.map(()=>new Set())
 for(const face of r.f)face.forEach((i,j)=>neighbors[i].add(face[(j+1)%4]))
 // Each run up the neck must rise smoothly, without a fold or a ledge.
 for(let j=0;j<12;j++){
  const at=(name,k)=>r.map[k<=6?template.keys[name+','+k]:template.pair[template.keys[name+','+(12-k)]]]
  const mid=(a,b)=>[...neighbors[a]].find(i=>neighbors[b].has(i))
  const ring=['y','x','v'].map(tag=>at(tag,j))
  const half=['y','x','v'].map((tag,k)=>mid(ring[k],at(tag,(j+1)%12)))
  for(const [a,b,c] of [ring,half]){
   const p=[a,mid(a,b),b,mid(b,c),c].map(i=>r.v[i])
   const d=p.slice(1).map((q,i)=>sub(q,p[i]))
   assert(d.every(q=>q[1]>0),'neck row reversal')
   for(let i=1;i<d.length;i++)assert(dot(d[i-1],d[i])>Math.cos(22*Math.PI/180)*Math.hypot(...d[i-1])*Math.hypot(...d[i]),'neck crease')
  }
 }
 const outer=jaw[1][1]
 const crest=new Map()
 for(const sign of [-1,1])for(let k=4;k<=15;k++){
  const j=36+sign*k
  const tangent=sub(r.positions[outer[j+1]],r.positions[outer[j-1]])
  const normal=[-tangent[1],tangent[0],0]
  const strip=[jaw[0][1][j],outer[j]]
  let a=[...neighbors[strip[0]]].find(i=>neighbors[i].has(strip[1])),b=strip[1]
  const points=[]
  for(let m=0;m<6;m++){
   const c=[...neighbors[b]].find(i=>i!==a&&![...neighbors[i]].some(l=>l!==b&&neighbors[a].has(l)))
   assert(c!=null,'jaw strip continuity')
   points.push(r.positions[c])
   a=b
   b=c
  }
  crest.set(sign*k,points[1])
  if(k<9||k>14)continue
  const inset=dot(sub(points[1],points[3]),normal)/Math.hypot(...normal)
  assert(inset>.0025,'mandibular edge depth')
  assert(Math.abs(points[1][0])-Math.abs(points[5][0])>.002,'neck behind jaw')
 }
 for(const sign of [-1,1])for(let k=5;k<15;k++){
  const p=crest.get(sign*k)
  const a=sub(p,crest.get(sign*(k-1))),b=sub(crest.get(sign*(k+1)),p)
  assert(dot(a,b)>Math.cos(6*Math.PI/180)*Math.hypot(...a)*Math.hypot(...b),'jaw arc turn')
 }
 const [rim,support]=r.paths.filter(([tag])=>tag==='mouth').map(([,ids])=>ids)
 const edgeLoop=r.model.oralEdge
 if(edgeLoop[38][1]-edgeLoop[92][1]<.001){
  for(const j of [9,10,11,29,30,31]){
   const mid=[...neighbors[rim[j]]].find(i=>neighbors[i].has(support[j]))
   for(const i of [mid,support[j]]){
    const [x,y,z]=r.v[i]
    assert(Math.abs(z-r.model.a.rawZ(x,y))*r.scale*1000<.05,'lip corner depth')
   }
  }
  assert.notEqual(rim[0],rim[20])
  assert(Math.hypot(...sub(r.v[rim[0]],r.v[rim[20]]))*r.scale*1000<.002,'lip contact')
 }
 const pole=r.model.a.xyz(0,-1)
 assert(Math.hypot(...sub(r.v[jaw[0][1][36]],pole))<1e-8,'chin pole')
 for(const [,line] of jaw)for(const i of line.slice(22,51))assert(r.v[i][1]>=pole[1]-1e-6,'jaw below chin')
 // Test the turn across the fitted forehead, including both temple joins.
 const boundary=jaw[1][1],seams=new Map()
 for(let k=-13;k<13;k++)seams.set(edge(boundary[(72+k)%72],boundary[(73+k)%72]),[])
 for(const face of r.f){
  for(let j=0;j<4;j++){
   const pair=seams.get(edge(face[j],face[(j+1)%4]))
   if(!pair)continue
   const [a,b,c,d]=face.map(i=>r.v[i])
   const n=cross(sub(c,a),sub(d,b))
   pair.push(n.map(x=>x/Math.hypot(...n)))
  }
 }
 for(const pair of seams.values()){
  assert.equal(pair.length,2)
  assert(dot(...pair)>Math.cos(18*Math.PI/180),'forehead seam')
 }
 for(const [,line] of jaw){
  assert.equal(line.length,72)
  const p=line.slice(17,56).map(i=>r.v[i])
  const e=p.slice(1).map((q,i)=>sub(q,p[i]))
  const len=e.map(q=>Math.hypot(...q))
  for(let i=1;i<e.length;i++){
   assert(dot(e[i],e[i-1])>Math.cos(20*Math.PI/180)*len[i]*len[i-1],'jaw turn')
   assert(Math.max(len[i],len[i-1])<1.16*Math.min(len[i],len[i-1]),'jaw spacing')
  }
 }
 const displacement=r.v.some((q,i)=>i>=low.v.length&&Math.hypot(...sub(q,raw.v[i]))>1e-4)
 assert(displacement)
 return validate(r)
}
module.exports=check
if(require.main===module){
 const base=priorDepth.presetEar({}).p
 const cases=[...faces.map(f=>f.p),base,...[{blink:.95},{mouthGap:.11},{earPoint:1,earLength:.73},{mouthGap:.08,mouth:.42}].map(x=>({...base,...x}))]
 cases.forEach((p,i)=>{
  const stats=check(p)
  console.log(i+1,stats)
  assert.deepEqual(stats.folds,{})
  assert(stats.maxEyeRatio<8)
 })
}

