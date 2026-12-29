import { describe, it, expect } from 'vitest'
import { newFarm, till, plant, water, settle, harvestWeed, reclear, depositCompost, collectCompost, fertilize, materialSatchelOf, compostHeapOf, compostMaturity, ripenByMark, setSatchel, satchelOf, ripen, pick, type Farm, type Result } from '../farm'
const BAR = 'fixture-original-bar'
const day = (n:number) => new Date(Date.UTC(2026,11,25+n)).toISOString().slice(0,10)
const now = Date.UTC(2026,11,29,12,0)
const pl = (id=BAR, slot=5) => plant(till(newFarm(),slot,day(0)).farm,slot,id,'fixture', day(0)+'T00:00:00Z',day(0)).farm
const weed = (id=BAR,slot=5) => settle(water(pl(id,slot),slot,'mana',day(0)).farm, day(4))
const ok = (r:Result) => { expect(r.ok,r.why).toBe(true); return r }
describe('same-owner material reducer custody',()=>{
  it('plays harvest, satchel, deposit, mature collect, feed, reload, fruit; preserves exact original source',()=>{
    const initial=weed()
    const h=ok(harvestWeed(initial,5,BAR,'fixture tending',day(4)))
    const raw=materialSatchelOf(h.farm)[0]
    expect(raw).toMatchObject({kind:'biomass',quantity:1,source:{barId:BAR,slot:5,untendedSince:day(0)}})
    expect(initial.slots['5'].state).toBe('weeded')
    expect(h.farm.mana).toBe(initial.mana-1); expect(h.mint).toBe(1)
    expect(h.farm.slots['5'].plant!.barId).toBe(BAR)
    expect(harvestWeed(h.farm,5,BAR,'again',day(4)).farm).toBe(h.farm)
    const kit=ok(setSatchel(h.farm,['tool:sickle']))
    expect(satchelOf(kit.farm)).toEqual(['tool:sickle']); expect(materialSatchelOf(kit.farm)).toEqual([raw])
    const d=ok(depositCompost(kit.farm,raw.id,now)), b=compostHeapOf(d.farm)[0]
    expect(materialSatchelOf(d.farm)).toEqual([]); expect(b.biomass).toBe(1)
    expect(depositCompost(d.farm,raw.id,now).farm).toBe(d.farm)
    expect(collectCompost(d.farm,b.id,now+9999).farm).toBe(d.farm)
    expect(collectCompost(d.farm,b.id,now-1).farm).toBe(d.farm)
    expect(compostMaturity(b,now+40000)).toBe('fertile')
    const c=ok(collectCompost(d.farm,b.id,now+40000)), units=materialSatchelOf(c.farm)
    expect(units).toHaveLength(3); expect(new Set(units.map(x=>x.id)).size).toBe(3)
    expect(compostHeapOf(c.farm)).toEqual([]); expect(collectCompost(c.farm,b.id,now+41000).farm).toBe(c.farm)
    const wrong=fertilize(c.farm,5,'not-original',units[0].id,now+40000); expect(wrong.farm).toBe(c.farm)
    const fed=ok(fertilize(c.farm,5,BAR,units[0].id,now+40001))
    expect(materialSatchelOf(fed.farm)).toHaveLength(2)
    expect(fed.farm.slots['5'].plant!.tendedDays).toBe(initial.slots['5'].plant!.tendedDays+1)
    expect(fed.farm.slots['5'].plant!.fertilizer?.[0]).toMatchObject({material:{source:{barId:BAR},id:units[0].id},target:{barId:BAR,slot:5}})
    expect(fertilize(fed.farm,5,BAR,units[0].id,now+40002).farm).toBe(fed.farm)
    const reload=JSON.parse(JSON.stringify(fed.farm)) as Farm
    expect(reload).toEqual(fed.farm)
    const fruit=ok(pick(ok(ripen(reload,5,'actual fixture progress',day(5))).farm,5,day(5))).harvest!
    expect(fruit.fromBarId).toBe(BAR); expect(fruit.fertilizer).toEqual(reload.slots['5'].plant?.fertilizer)
  })
  it('foreign farm/other BAR and GM mark cannot materialize raw or fertilizer',()=>{
    const initial=weed(), h=ok(harvestWeed(initial,5,BAR,'fixture tending',day(4))), raw=materialSatchelOf(h.farm)[0]
    const foreign=weed('foreign-bar')
    expect(harvestWeed(initial,5,'foreign-bar','x',day(4)).farm).toBe(initial)
    expect(depositCompost(foreign,raw.id,now).farm).toBe(foreign)
    const mark=ok(ripenByMark(initial,{barId:BAR,ref:'gm',today:day(4)}))
    expect(materialSatchelOf(mark.farm)).toEqual([])
    expect(harvestWeed(mark.farm,5,BAR,'x',day(4)).farm).toBe(mark.farm)
    expect(setSatchel(newFarm(),[raw.id]).ok).toBe(false)
    const d=ok(depositCompost(h.farm,raw.id,now)), batch=compostHeapOf(d.farm)[0]
    expect(collectCompost(foreign,batch.id,now+40000).farm).toBe(foreign)
    const c=ok(collectCompost(d.farm,batch.id,now+40000)), unit=materialSatchelOf(c.farm)[0]
    expect(fertilize(foreign,5,'foreign-bar',unit.id,now+40000).farm).toBe(foreign)
  })
  it('new weed recurrence on same existing BAR is materializable, old recurrence is not duplicated',()=>{
    const h=ok(reclear(weed(),5,'first',day(4))), next=settle(h.farm,day(8))
    const second=ok(harvestWeed(next,5,BAR,'second',day(8)))
    const ids=materialSatchelOf(second.farm).map(x=>x.id)
    expect(ids).toHaveLength(2); expect(ids[0]).not.toBe(ids[1])
    expect(materialSatchelOf(second.farm).map(x=>x.source.barId)).toEqual([BAR,BAR])
  })
  it('ages batches independently, preserves humus and the donor part conservation',()=>{
    const h=ok(reclear(weed(),5,'first',day(4)))
    const second=ok(harvestWeed(settle(h.farm,day(8)),5,BAR,'second',day(8)))
    const lots=materialSatchelOf(second.farm)
    const d1=ok(depositCompost(second.farm,lots[0].id,now))
    const d2=ok(depositCompost(d1.farm,lots[1].id,now+30000))
    const [b1,b2]=compostHeapOf(d2.farm)
    expect(compostMaturity(b1,now+40000)).toBe('fertile')
    expect(compostMaturity(b2,now+40000)).toBe('early')
    const c1=ok(collectCompost(d2.farm,b1.id,now+40000))
    expect(compostHeapOf(c1.farm)).toEqual([b2])
    const c2=ok(collectCompost(c1.farm,b2.id,now+40000))
    expect(materialSatchelOf(c2.farm)).toHaveLength(4)
    expect(c2.farm.compostHumus).toBe(2)
    expect(materialSatchelOf(c2.farm).length+c2.farm.compostHumus!).toBe(2*3)
  })
})
