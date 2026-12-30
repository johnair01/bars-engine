'use strict'
const {lab,compile,save}=require('./face.cjs')
const assert=require('node:assert/strict')
const {inspect}=require('./check_nose.cjs')
const {faces}=require('./library.json')
const fs=require('node:fs'),path=require('node:path')
let tested=0,blends=0
for(const [i,{label,p}]of faces.entries()){
 const name=path.join(__dirname,'..','Styles','Ratio_'+label)
 // The archived face-only examples predate the extended ear and jaw mask.
 const archive=compile(JSON.parse(fs.readFileSync(name+'.json','utf8'))).mesh
 const faceOnly=Object.fromEntries(Object.entries(p).filter(([k])=>!(k in lab.earRanges)))
 assert.deepEqual(archive.p,lab.limit(faceOnly))
 assert.deepEqual(Buffer.from(save.glb(archive)),fs.readFileSync(name+'.glb'))
 const m=compile(JSON.parse(save.preset(lab.build(p)))).mesh
 assert.deepEqual(m.p,lab.limit(p))
 assert.deepEqual(Buffer.from(save.glb(m)),Buffer.from(save.glb(lab.build(p))))
 for(const nose of [.115,.13,.145,.15,.155,.16,.17,p.nose]){
  for(const noseSharp of [0,1]){
   const t=lab.build({...p,nose,noseSharp})
   const a=inspect(t)
   assert(a.reversal_W<1e-5 && a.side_excess_W<1e-4,label+' nose '+nose)
   assert(t.objs.every(o=>o.v.every(pt=>pt.every(Number.isFinite))))
   tested++
  }
 }
 for(const q of faces.slice(0,i)){
  const v=lab.blendForm(p,q.p,.5)
  assert(lab.validPreset(v))
  // Each preset has independent eyelash topology. Between distinct
  // presets the procedural lashes interpolate the section controls.
  const core=t=>save.counts({objs:t.objs.filter(o=>!o.name.startsWith('Lashes'))})
  const blend=lab.build(v)
  assert.deepEqual(core(blend),core(m))
  assert.equal(blend.objs.filter(o=>o.lashRows).length,2)
  blends++
 }
}
console.log({presets:faces.length,tested,blends})
