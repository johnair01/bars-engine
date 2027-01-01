import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commitLanding } from '../../src/lib/homestead/landing.ts'

const key = { instance:'home-A', bed:'orchard-east', seed:'original', milestone:'sow', revision:'r2' }
function fixture() {
  const scene = { owner:'A', instance:key.instance, scene:'owned-test-scene-v2', revision:key.revision,
    bed:{ id:key.bed, owner:'A', instance:key.instance, state:'tilled', stand:[1,0,1], landing:[2,0,1], tolerance:.15 },
    source:{ id:key.seed, owner:'A', revision:'s1', milestone:key.milestone, available:true } }
  const event = { ...key, actor:'A', scene:scene.scene, event:'seed-landed', sourceRevision:'s1', stand:[1,0,1],
    contact:[2,0,1], approachTick:2, landingTick:5, validThrough:7, consumed:false }
  const store = {scene,event,history:['born'],fail:false}
  let attempts = 0
  const authority = { canonicalScene:scene.scene, async serializable(run) {
    const staged=structuredClone(store)
    const result=await run({ current:async()=>staged.scene, witnessed:async()=>staged.event, tick:()=>6,
      commit:async(s,w)=>{
        attempts++
        s.source.available=false
        if(staged.fail) return false
        s.bed.state='occupied'
        s.bed.seed=s.source.id
        w.consumed=true
        staged.history.push(w.milestone)
        return true
      } })
    Object.assign(store,staged)
    return result
  }}
  return {store,authority,attempts:()=>attempts}
}

test('no adapter, including client-provided animation proof', async()=>{
  assert.equal(await commitLanding('A',{...key,witness:fixture().store.event}),false)
})
for(const [name,mutate] of Object.entries({
  'missing authoritative event':s=>s.event=null,
  'legacy alias':s=>s.scene.scene=s.event.scene='between',
  'other owner':s=>s.scene.owner='B',
  'other character':s=>s.event.actor='B',
  'other seed owner':s=>s.scene.source.owner='B',
  'other bed owner':s=>s.scene.bed.owner='B',
  'foreign instance':s=>s.scene.bed.instance='home-B',
  'different seed':s=>s.event.seed='copy',
  'missing milestone':s=>s.scene.source.milestone=null,
  'wrong milestone':s=>s.event.milestone='water',
  'remote stance':s=>s.event.stand=[4,0,4],
  'remote landing':s=>s.event.contact=[12,0,1],
  'malformed vector':s=>s.event.contact=[NaN,0,1],
  'out of order':s=>s.event.approachTick=5,
  'animation started only':s=>s.event.event='seed-released',
  'expired':s=>s.event.validThrough=5,
  'spent':s=>s.event.consumed=true,
  'stale soil revision':s=>s.scene.revision='r3',
  'stale seed revision':s=>s.scene.source.revision='s2',
  'wrong bed':s=>s.event.bed='adjacent',
  'occupied':s=>s.scene.bed.state='occupied',
  'untilled':s=>s.scene.bed.state='bare'
})) test(name,async()=>{
  const f=fixture()
  mutate(f.store)
  const before=structuredClone(f.store)
  assert.equal(await commitLanding('A',key,f.authority),false)
  assert.equal(f.attempts(),0)
  assert.deepEqual(f.store,before)
})
test('failed CAS aborts after staging custody',async()=>{
  const f=fixture()
  f.store.fail=true
  const before=structuredClone(f.store)
  await assert.rejects(commitLanding('A',key,f.authority),/changed during commit/)
  assert.deepEqual(f.store,before)
})
test('one witnessed placement retains original seed and history on replay',async()=>{
  const f=fixture()
  assert.equal(await commitLanding('A',key,f.authority),true)
  assert.equal(await commitLanding('A',key,f.authority),false)
  assert.equal(f.attempts(),1)
  assert.equal(f.store.scene.bed.seed,'original')
  assert.deepEqual(f.store.history,['born','sow'])
})
