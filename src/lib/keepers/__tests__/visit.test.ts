import { describe, expect, it } from 'vitest'
import { rng } from '../run'
import { faults } from '../village'
import { carries, choose, CROPS, day, ledger, newVisit, next, over, pack, PEOPLE, plotAct, rest, start, talk, VOICES, work, type Visit } from '../visit'

type Bot = 'guided' | 'random' | 'absent' | 'refuses'
/** Plays one stay the way a person could: only through what the page offers. */
function play(seed: number, bot: Bot) {
  const r = rng(seed * 97), heard = new Set<string>(), did = new Set<string>(); let s = newVisit(seed), longest = 0, g = 0
  const meet = (id: string) => {
    for (let n = 0; n < 4; n++) {
      const t = talk(s, id); heard.add(t.line); expect(t.line, `${id} day ${day(s)}`).toBeTruthy(); expect(t.picks.length).toBeGreaterThan(0)
      const order = bot === 'refuses' ? ['no', 'more', 'bye'] : ['give', 'tell', 'more', 'carry', 'grow', 'take', 'bye'], p = bot === 'random' ? t.picks[Math.floor(r() * t.picks.length)].id : order.find(o => t.picks.some(x => x.id === o))!
      const c = choose(s, id, p); did.add(p); s = c.visit; if (c.line) heard.add(c.line)
      if (p !== 'more') return
    }
  }
  while (!over(s) && day(s) < 60 && g++ < 2000) {
    if (bot !== 'absent') {
      if (bot === 'random') for (const id of PEOPLE) if (r() < 0.4) meet(id)
      for (let n = 0; n < 20 && bot !== 'random'; n++) { const t = next(s); if (t.to === 'farm') break; const was = pack(s); meet(t.to); if (pack(s) === was) break }
      for (let k = 0; k < 4; k++) { const a = plotAct(s, k); if (a) s = work(s, k, CROPS[(k + (bot === 'guided' ? 2 : seed)) % 6].id).visit }
    }
    longest = Math.max(longest, pack(s).length); s = rest(s).visit
    expect(faults(s.village)).toEqual([]); expect(s.village.broke).toEqual([])
  }
  return { s, heard, did, longest }
}
const runs = (b: Bot) => Array.from({ length: 25 }, (_, i) => play(i + 1, b))

describe('a stay in the village', () => {
  const guided = runs('guided'), random = runs('random'), absent = runs('absent'), refuses = runs('refuses')
  it('always ends, whatever the player does', () => { for (const x of [...guided, ...random, ...absent, ...refuses]) expect(over(x.s), `day ${day(x.s)}`).toBe(true) })
  it('lets a player who follows the cue help, carry a word and be given something', () => {
    const did = new Set(guided.flatMap(x => [...x.did])); for (const p of ['give', 'carry', 'grow', 'tell', 'take']) expect(did).toContain(p)
    expect(guided.filter(x => ledger(x.s).some(l => /from you/.test(l.text))).length).toBeGreaterThan(20)
  })
  it('gives a player who offers to grow it the time to', () => { expect(guided.filter(x => x.s.village.bids.some(b => b.until && b.by === 'player')).length).toBeGreaterThan(5) })
  it('leaves a trace when nobody comes', () => { expect(absent.some(x => x.s.village.people.some(p => p.alone))).toBe(true) })
  it('treats a player who says no like a player who was never there', () => {
    // They still give what they were going to give and finish when they were going to finish.
    refuses.forEach((x, i) => expect(x.s.village.people.map(p => p.finished)).toEqual(absent[i].s.village.people.map(p => p.finished)))
  })
  it('never offers a crop the player does not hold', () => { const s = newVisit(3); expect(carries(s)).toEqual({}); for (const id of PEOPLE) expect(talk(s, id).picks.map(p => p.id)).not.toContain('give'); expect(choose(s, 'tea', 'give').visit).toBe(s) })
  it('fits a save in a link and opens it again', () => { for (const x of [...guided, ...random]) expect(x.longest).toBeLessThan(32000); const s: Visit = guided[0].s; expect(start(pack(s))).toEqual(s); expect(start('nonsense', 4).village.day).toBe(1) })
  it('introduces everybody', () => {
    const heard = new Set([...guided, ...random, ...refuses].flatMap(x => [...x.heard]))
    for (const v of Object.values(VOICES)) for (const l of [v.life.farm.tells]) expect(heard, `${v.id}: ${l}`).toContain(l)
  })
})
