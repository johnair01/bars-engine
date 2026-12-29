import { describe, expect, it } from 'vitest'
import { checkLife, type Life } from '../../story-quest/life'
import { VOICES } from '../../story-quest/voices'
import { faults, greets, leanOf, newVillage, runVillage, step, take, type Answers } from '../village'

const seeds = Array.from({ length: 40 }, (_, i) => i + 1), DAYS = 30
const always = (a: 'give' | 'carry' | 'no'): Answers => () => a
const runs = { silent: seeds.map(s => runVillage(s, DAYS)), no: seeds.map(s => runVillage(s, DAYS, always('no'))), give: seeds.map(s => runVillage(s, DAYS, always('give'))), carry: seeds.map(s => runVillage(s, DAYS, always('carry'))) }
const all = Object.values(runs).flat()

describe('how a villager asks, leans and works', () => {
  it('holds for all six', () => { for (const v of Object.values(VOICES)) expect(checkLife(v, VOICES)).toEqual([]) })
  it('refuses a villager who is missing a part of it', () => {
    const broken = (f: (l: Life) => void) => { const v = structuredClone(VOICES.tea); f(v.life); return checkLife(v, VOICES).join(' | ') }
    expect(checkLife({ ...VOICES.tea, life: undefined }, VOICES)[0]).toMatch(/no way of asking/)
    expect(broken(l => { l.asks.player = 'Darling, everybody could do with a hand.' })).toMatch(/never says what for/)
    expect(broken(l => { l.asks.refused = 'I thought you were different, darling.' })).toMatch(/pay for saying no/)
    expect(broken(l => { l.leans.whole.line = l.leans.over.line })).toMatch(/sounds the same on both sides/)
    expect(broken(l => { l.work.poor.does = l.work.good.does })).toMatch(/doing the same thing/)
    expect(broken(l => { l.farm.needs = 'gold' })).toMatch(/does not grow it/)
    expect(broken(l => { l.answers.no = 'Procedure says no.' })).toMatch(/never says "procedure"/)
  })
})

describe('six farms and what they ask of each other', () => {
  it('keeps every farm act legal and every crop accounted for', () => { for (const v of all) expect(v.broke, `seed ${v.seed}`).toEqual([]) })
  it('catches a crop from nowhere', () => { const v = structuredClone(runs.silent[0]); v.people[0].own++; expect(faults(v)[0]).toMatch(/accounts for/) })
  it('is the same village from the same seed', () => { expect(runVillage(7, DAYS)).toEqual(runVillage(7, DAYS)) })
  it('ends asks in every way: a neighbour, the player, and nobody', () => {
    const how = (k: keyof typeof runs) => new Set(runs[k].flatMap(v => v.bids).map(b => (b.by ? (b.by === 'player' ? 'player' : 'neighbour') : b.outcome)))
    expect(how('silent')).toContain('neighbour'); expect(how('silent')).toContain('alone'); expect(how('give')).toContain('player')
    expect(runs.silent.flatMap(v => v.bids).some(b => b.refusals.length)).toBe(true)
  })
  it('lets the word reach a neighbour somebody will not speak to, only when the player carries it', () => {
    const quiet = (k: keyof typeof runs) => runs[k].flatMap(v => v.bids).filter(b => VOICES[b.from].life.asks.silent && b.by === b.grower)
    expect(quiet('silent')).toHaveLength(0); expect(quiet('carry').length).toBeGreaterThan(0)
  })
  it('costs a player nothing to say no', () => {
    // The villagers do exactly what they would have done for a player who never answered.
    runs.no.forEach((v, i) => expect(v.people).toEqual(runs.silent[i].people))
  })
  it('asks a player no more after a no', () => {
    for (const b of runs.no.flatMap(v => v.bids)) { const no = b.refusals.find(r => r.by === 'player'); if (no) expect(b.asked.every(a => a.to !== 'player' || a.day <= no.day)).toBe(true) }
  })
  it('never has a villager ask for something they have finished', () => { for (const v of all) for (const p of v.people) if (p.finished) expect(v.bids.filter(b => b.from === p.id && b.opened > p.finished)).toHaveLength(0) })
  it('nobody says the same words twice in a week', () => {
    for (const v of all) { const last = new Map<string, number>(); for (const s of v.said) { if (!s.line) continue; const k = s.who + s.line, d = last.get(k); if (d) expect(s.day - d).toBeGreaterThanOrEqual(7); last.set(k, s.day) } }
  })
  it('changes what a villager says with who helped and how the work went', () => {
    const heard = new Set<string>()
    for (const seed of seeds) { const told: string[] = []; let v = newVillage(seed); for (let d = 0; d < DAYS; d++) { v = step(v, seed % 2 ? undefined : always('carry')); for (const p of v.people) { const g = greets(v, p.id, told); heard.add(p.id + g.line); told.push(g.key); if (g.gives && seed % 4 > 1) v = take(v, p.id) } } }
    for (const id of Object.keys(VOICES)) for (const l of [VOICES[id].life.leans.over.line, VOICES[id].life.leans.whole.line, VOICES[id].life.work.poor.line, VOICES[id].life.asks.player, VOICES[id].life.farm.tells, VOICES[id].life.leans.over.more, VOICES[id].life.leans.whole.more, VOICES[id].life.work.good.more, VOICES[id].life.work.poor.more, VOICES[id].life.asks.again].filter(Boolean)) expect(heard, `${id}: ${l}`).toContain(id + l)
    // Some villagers rarely finish alone, so both endings are set up here and not waited for.
    for (const id of Object.keys(VOICES)) for (const alone of [true, false]) { const v = newVillage(1); Object.assign(v.people.find(p => p.id === id)!, { alone, finished: 9 }); expect(greets(v, id).line).toBe(VOICES[id].life.ends[alone ? 'alone' : 'helped']); if (alone) { v.people.find(p => p.id === id)!.finished = 0; expect(greets(v, id).line).toBe(VOICES[id].life.asks.alone) } }
    expect(leanOf(newVillage(1).people[0], 1)).toBe('home')
  })
})
