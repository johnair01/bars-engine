'use strict'
const assert=require('node:assert/strict')
const {lab,save}=require('./face.cjs')
const {faces}=require('./library.json')
// Read positions and normals back from the GLB, independently of the viewport.
function bufferView(bytes){
 const length=bytes.readUInt32LE(12)
 const doc=JSON.parse(bytes.subarray(20,20+length).toString())
 const attrs=doc.meshes[0].primitives[0].attributes
 return (k,id)=>{
  const a=doc.accessors[attrs[k]],b=doc.bufferViews[a.bufferView]
  const off=28+length+(b.byteOffset||0)+(a.byteOffset||0)+id*(b.byteStride||12)
  return [0,4,8].map(t=>bytes.readFloatLE(off+t))
 }
}
let count=0,contacts=0
for(const {p,label} of faces){
 const base=lab.build(p)
 const get=bufferView(Buffer.from(save.glb(base)))
 for(const gap of [0,.001,.009,.062,.15,.285]){
  const m=lab.build({...p,mouthGap:gap})
  const [skin,wall,upper,lower,tongue]=m.objs
  const seam=m.oralEdge
  assert.deepEqual(seam,wall.v.slice(0,seam.length))
  const axis=seam.filter(pt=>Math.abs(pt[0])<1e-7)
  assert.equal(axis.length,2)
  assert(Math.abs(Math.abs(axis[0][1]-axis[1][1])-m.p.mouthGap)<1e-6)
  assert.equal(base.p.mouthGap,0)
  assert.equal(m.p.mouthGap===0,gap===0)
  const start=seam.findIndex(v=>v[0]===Math.max(...seam.map(q=>q[0])))
  for(let j=1;j<seam.length/2;j++){
   const a=seam[(start+j)%seam.length],b=seam[(start+seam.length-j)%seam.length]
   assert.notEqual(a,b)
   assert(Math.abs(a[0]-b[0])<1e-12)
   if(!gap){
    const i=skin.v.indexOf(a),k=skin.v.indexOf(b)
    assert(i>=0&&k>=0&&i!==k)
    assert.deepEqual(a,b)
    assert.deepEqual(get('POSITION',i),get('POSITION',k))
    if(j===seam.length/4)assert.notDeepEqual(get('NORMAL',i),get('NORMAL',k))
    contacts++
   }
   else assert(a[1]>b[1])
  }
  assert.equal(skin.f.length,base.objs[0].f.length)
  for(const [i,g] of [wall,upper,lower,tongue].entries()){
   assert.deepEqual(g.f,base.objs[i+1].f)
   assert(g.v.every(q=>q.every(Number.isFinite)))
  }
  for(const row of [upper,lower]){
   const front=row.v[20]
   assert(row.v[0][0]<0&&row.v[40][0]>0)
   assert(row.v[0][2]<front[2]&&row.v[40][2]<front[2],label)
  }
  assert(upper.v[3*41+20][1]>lower.v[3*41+20][1])
  count++
 }
}
console.log({presets:faces.length,states:count,contacts})
