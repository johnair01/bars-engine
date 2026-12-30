'use strict'
const assert=require('node:assert/strict')
const {lab}=require('./face.cjs')
const profiles=require('./library.json').faces.map(r=>r.p)
const fs=require('node:fs'),path=require('node:path')
const example=path.join(__dirname,'../Portrait/Portrait.json')
if(fs.existsSync(example))profiles.push(JSON.parse(fs.readFileSync(example,'utf8')).parameters)
let worst=0
for(const p of profiles){
 const a=lab.surface(lab.limit(p))
 function normal(x,y){
  const h=.0001
  const v=[a.rawZ(x-h,y)-a.rawZ(x+h,y),a.rawZ(x,y-h)-a.rawZ(x,y+h),2*h]
  return v.map(q=>q/Math.hypot(...v))
 }
 for(const sign of [-1,1])for(let i=0;i<=40;i++){
  const x=sign*(.75+.005*i),n=normal(x,0)
  for(const h of [-.002,.002]){
   const v=normal(x,h)
   const turn=2*Math.asin(Math.min(1,Math.hypot(...n.map((q,j)=>q-v[j]))*.5))*180/Math.PI
   worst=Math.max(worst,turn)
   assert(turn<.5,'Temple normal jump '+turn+' at '+x)
  }
 }
}
console.log({profiles:profiles.length,maxTurnDeg:worst})
