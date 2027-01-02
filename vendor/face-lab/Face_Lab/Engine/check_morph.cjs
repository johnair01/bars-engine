'use strict'
// The cross product of two linearly moving screen-space edges is
// quadratic. Check both ends and any minimum strictly inside (0,1).
const {lab}=require('./face.cjs')
const {ink,faces}=require('./library.json')
const assert=require('node:assert/strict')
const area=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const cases=[{},...faces.map(x=>x.p),...ink.map(x=>x.p)]
let minimum=Infinity,checked=0
for(const [i,p] of cases.entries()){
 const base=lab.build(p)
 const other=lab.build({...base.p,mouthGap:.16},base.palette,base)
 const s=base.objs[0],v=s.v,w=other.objs[0].v
 assert.equal(v.length,w.length)
 const half=v.map((a,j)=>[(a[0]+w[j][0])/2,(a[1]+w[j][1])/2])
 for(const f of s.f.slice(0,s.foreFaces??s.f.length)){
  for(let k=0;k<f.length;k++){
   const a=f[k],b=f[(k+1)%f.length],c=f[(k+2)%f.length]
   const det=t=>area(t[a],t[b],t[c])
   const A=det(v),B=det(w),q=2*(A+B-2*det(half)),r=B-A-q
   const low=q>0&&r<0&&-r<2*q?A-r*r/(4*q):Math.min(A,B)
   assert(low>0,'Face '+i+' folds during mouth opening')
   minimum=Math.min(minimum,low)
   checked++
  }
 }
}
console.log({cases:cases.length,checked,minimum})
