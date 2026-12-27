/**
 * Six villagers, six farms, and what they ask of each other. Wendell, 2026-12-27: "Everyone of the villagers has their own
 * farm too that they are progressing and they can make bids to other villagers and players for help with their goals".
 *
 * Each villager grows one crop and works toward one goal. The goal takes OWN of their own crop and one of a neighbour's, so
 * nobody can finish well alone. A bid is that ask: it goes to the neighbour, or to the player, and it can be given, refused,
 * or left with no answer. A villager nobody helps finishes alone, with ALONE_EXTRA more of their own crop.
 *
 * Every farm act goes through src/lib/between/farm.ts. Seeded and pure: no database, network, page or language model.
 * There is no debt, no friendship score and no vibeulon here. A no closes one bid and changes nothing else about the player.
 * The numbers below are placeholders so the shape can run. None is Wendell's.
 */
import * as F from '../between/farm'
import type { Life } from '../story-quest/life'
import { VOICES } from '../story-quest/voices'
import { rng } from './run'

export const PLOTS = 4, OWN = 3, ALONE_EXTRA = 2, ASK_GAP = 2, PATIENCE = 4, POOR_DAY = 0.2, MEMORY = 3, QUIET = 7, GROWING = 10
export type Outcome = 'open' | 'given' | 'alone'
/** `asked` is who has heard it and how often. `told` means the grower knows, whoever carried the word. */
export type Bid = { id: string; from: string; what: string; grower: string; opened: number; asked: { to: string; day: number }[]; refusals: { by: string; day: number }[]; told: boolean; /** The player said they would grow it, so the asker waits this long. */ until?: number; outcome: Outcome; by?: string; closed?: number }
export type Lean = 'home' | 'over' | 'whole'
export type Work = 'plain' | 'good' | 'poor'
export type Villager = { id: string; farm: F.Farm; own: number; gift: number; alone: boolean; /** The day the goal was reached. Each villager has one goal so far, so they ask for one thing. */ finished: number; planted: number; picked: number; used: number; gave: number; work: Work; lastGood: number; lastPoor: number; warm: number; cold: number }
export type Village = { /** Crops a villager handed the player for nothing. */ gifts: { from: string; day: number }[]; seed: number; day: number; people: Villager[]; bids: Bid[]; said: Said[]; broke: string[] }
export type Said = { day: number; who: string; to: string; line: string; why: string }
/** What a player may do about a bid: hand over a harvest, take the word to the neighbour who grows it, say they will grow it, or say no. No answer at all is allowed. */
export type Answer = 'give' | 'carry' | 'grow' | 'no'
export type Answers = (b: Bid, day: number) => Answer | undefined

const IDS = Object.keys(VOICES)
const life = (id: string): Life => VOICES[id].life
const dateOf = (day: number) => new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10)
const recent = (day: number, then: number) => then > 0 && day - then <= MEMORY

export const newVillage = (seed: number): Village => ({
  seed, day: 0, gifts: [], bids: [], said: [], broke: [],
  people: IDS.map(id => ({ id, farm: F.newFarm(), own: 0, gift: 0, alone: false, finished: 0, planted: 0, picked: 0, used: 0, gave: 0, work: 'plain', lastGood: 0, lastPoor: 0, warm: 0, cold: 0 })),
})

/** Which side of their polarity a person stands on, from what has just happened to them. The later thing wins. */
export function leanOf(p: Villager, day: number): Lean {
  const warm = recent(day, p.warm) ? p.warm : 0, cold = recent(day, p.cold) ? p.cold : 0
  return !warm && !cold ? 'home' : warm >= cold ? 'whole' : 'over'
}
/** What the last few days of work have this person doing. A poor day outweighs an older good one. */
export const effectOf = (p: Villager) => (p.work === 'plain' ? undefined : life(p.id).work[p.work].does)
export const bidOf = (v: Village, id: string) => v.bids.find(b => b.from === id && b.outcome === 'open')

/** The crop this person can part with today. After a good day they also give what they had put by for their own goal. */
const spare = (p: Villager) => (effectOf(p) === 'keeps-back' || effectOf(p) === 'works-alone' ? 0 : effectOf(p) === 'gives-more' || leanOf(p, p.lastGood) === 'whole' || p.finished ? p.own : Math.max(0, p.own - OWN))

/** What the villagers do to each other on this day. `step` uses it, and so does a player who walks up and acts. */
function hands(v: Village) {
  const day = v.day, of = (id: string) => v.people.find(p => p.id === id)!
  // Nobody says the same words twice in a week. They still do the thing, and `line` is empty.
  const say = (who: string, to: string, line: string, why: string) => v.said.push({ day, who, to, line: v.said.some(s => s.who === who && s.line === line && day - s.day < QUIET) ? '' : line, why })
  const give = (b: Bid, by: string) => { const p = of(b.from); b.outcome = 'given'; b.by = by; b.closed = day; p.gift++; p.warm = day; say(p.id, by, life(p.id).asks.helped, `${b.what} from ${by}`) }
  const hear = (b: Bid) => { // the grower answers a bid they know about
    const g = of(b.grower)
    b.told = true
    if (spare(g) > 0) { g.own--; g.gave++; g.warm = day; say(g.id, b.from, life(g.id).answers.yes, 'has some over'); give(b, g.id); return true }
    if (!b.refusals.some(r => r.by === g.id && r.day === day)) { b.refusals.push({ by: g.id, day }); say(g.id, b.from, life(g.id).answers.no, 'has none to spare')
      // A neighbour's last no is what pushes a person onto their own side. A player's no never does.
      const a = life(b.from).asks; if (a.neighbour && b.asked.filter(x => x.to === g.id).length >= a.times) of(b.from).cold = day }
    return false
  }
  const answer = (b: Bid, how: Answer | undefined) => {
    if (how === 'give') give(b, 'player')
    if (how === 'carry' && !b.told) hear(b)
    if (how === 'grow') b.until ??= day + GROWING // a plant takes seven days, so without this a player could never grow what is asked in time
    if (how === 'no') { delete b.until; b.refusals.push({ by: 'player', day }); say(b.from, 'player', life(b.from).asks.refused, 'the player said no') }
  }
  return { of, say, give, hear, answer }
}
/** The player answers one open bid now, in the middle of a day. */
export function answer(v0: Village, bid: string, how: Answer): Village {
  const v = structuredClone(v0), b = v.bids.find(x => x.id === bid)
  if (b?.outcome === 'open') hands(v).answer(b, how)
  return v
}
/** The player takes what a villager held out. */
export function take(v0: Village, id: string): Village {
  const v = structuredClone(v0), p = v.people.find(x => x.id === id)!
  if (spare(p) > 0) { p.own--; p.gave++; p.warm = v.day; v.gifts.push({ from: id, day: v.day }) }
  return v
}

export function step(v0: Village, answers: Answers = () => undefined): Village {
  const v: Village = structuredClone(v0), day = ++v.day, today = dateOf(day), now = `${today}T09:00:00.000Z`
  const { of, say, hear, answer } = hands(v)
  const farm = (p: Villager, r: F.Result, what: string) => { if (r.ok) p.farm = F.credit(r.farm, r.mint, today); else v.broke.push(`day ${day} ${p.id}: ${what} refused, ${r.why}`); return r.ok }

  // The morning: work.
  v.people.forEach((p, i) => {
    // Day one is never poor. farm.ts drops a farm that digs nothing on day one to 5 mana, and it then never affords a second bed.
    const poor = day > 1 && rng(v.seed * 7919 + day * 31 + i)() < POOR_DAY
    p.farm = F.settle(p.farm, today)
    let picked = 0
    for (const k of Object.keys(p.farm.slots)) {
      const s = p.farm.slots[k], n = Number(k)
      if (!s.plant || poor) continue // on a poor day nothing gets watered
      if (s.state === 'weeded') { if (p.farm.mana >= F.RECLEAR_COST) farm(p, F.reclear(p.farm, n, 'A bad few days', today), 'pulling weeds') }
      else if (!s.plant.ripe && p.farm.mana >= F.WATER_COST) farm(p, F.water(p.farm, n, 'mana', today), 'watering')
      if (p.farm.slots[k].plant?.ripe && farm(p, F.pick(p.farm, n, today), 'picking')) { p.own++; p.picked++; picked++ }
    }
    for (let n = 0; n < PLOTS && !poor; n++) {
      if (p.farm.slots[String(n)]?.plant) continue
      if (!p.farm.slots[String(n)] && p.farm.mana < F.TILL_COST) break
      farm(p, F.tillAndPlant(p.farm, n, `bar-${p.id}-${++p.planted}`, life(p.id).farm.grows, now, today), 'planting')
    }
    if (poor) p.lastPoor = day
    if (picked) p.lastGood = day
    const good = recent(day, p.lastGood), bad = recent(day, p.lastPoor)
    p.work = bad && p.lastPoor >= p.lastGood ? 'poor' : good ? 'good' : 'plain'
    if (poor) say(p.id, 'anyone', life(p.id).work.poor.line, 'a poor day at the farm')
    else if (picked) say(p.id, 'anyone', life(p.id).work.good.line, `picked ${picked} ${life(p.id).farm.grows}`)
  })

  // The day: ask, answer, give. The order turns each day, so nobody is always served first.
  const order = v.people.map((_, i) => v.people[(i + day) % v.people.length])
  for (const p of order) {
    const l = life(p.id), a = l.asks
    let b = bidOf(v, p.id)
    if (!b && !p.gift && !p.alone && !p.finished) {
      const does = effectOf(p)
      if (does !== 'works-alone' && (p.own >= 1 || does === 'asks-sooner')) { b = { id: `${p.id}-${day}`, from: p.id, what: l.farm.needs, grower: l.farm.grower, opened: day, asked: [], refusals: [], told: false, outcome: 'open' }; v.bids.push(b) }
    }
    if (b) {
      const last = b.asked.at(-1), to = a.neighbour && b.asked.filter(x => x.to === b!.grower).length < a.times ? b.grower : 'player'
      const times = b.asked.filter(x => x.to === to).length
      if ((!last || day - last.day >= ASK_GAP) && times < a.times && !b.until && !b.refusals.some(r => r.by === 'player')) {
        b.asked.push({ to, day }); if (to === b.grower) b.told = true
        say(p.id, to, times ? a.again! : to === 'player' ? a.player : a.neighbour!, `needs ${b.what}`)
        if (to === b.grower) hear(b)
      }
      if (b.outcome === 'open' && b.asked.some(x => x.to === 'player') && !b.refusals.some(r => r.by === 'player')) {
        const got = answers(structuredClone(b), day)
        answer(b, got)
      }
      // A neighbour who heard it and had nothing can still turn up with some later.
      if (b.outcome === 'open' && b.told && !b.refusals.some(r => r.by === b!.grower && r.day === day) && spare(of(b.grower)) > 0) hear(b)
      const asks = a.times * (a.neighbour ? 2 : 1), done = day >= Math.max(b.until ?? 0, b.opened + (asks - 1) * ASK_GAP + PATIENCE) // the same wait whatever the player answered, so a no costs the asker nothing
      if (b.outcome === 'open' && done) { b.outcome = 'alone'; b.closed = day; p.alone = true; p.cold = day; say(p.id, 'anyone', a.alone, 'nobody came') }
    }
    const need = OWN + (p.alone ? ALONE_EXTRA : 0)
    if (!p.finished && (p.gift || p.alone) && p.own >= need) { p.own -= need; p.used += need; p.finished = day; say(p.id, 'anyone', '', `${p.alone ? 'managed alone' : 'finished'}: ${l.farm.goal}`) }
  }
  v.broke.push(...faults(v))
  return v
}

/** What must hold at the end of every day. */
export function faults(v: Village): string[] {
  const out: string[] = [], at = `day ${v.day}`
  for (const p of v.people) {
    if (p.farm.mana < 0) out.push(`${at} ${p.id}: mana went under zero`)
    if (p.own < 0 || p.own !== p.picked - p.used - p.gave) out.push(`${at} ${p.id}: holds ${p.own} and the farm accounts for ${p.picked - p.used - p.gave}`)
    if (v.bids.filter(b => b.from === p.id && b.outcome === 'open').length > 1) out.push(`${at} ${p.id}: two bids at once`)
    const given = v.bids.filter(b => b.by === p.id).length + v.gifts.filter(g => g.from === p.id).length
    if (given !== p.gave) out.push(`${at} ${p.id}: gave ${p.gave} and the bids say ${given}`)
  }
  for (const b of v.bids) {
    if (b.by === b.from) out.push(`${at} ${b.id}: helped themselves`)
    if (b.by === b.grower && !b.told) out.push(`${at} ${b.id}: ${b.grower} helped without being told`)
    if (life(b.from).asks.silent && b.asked.some(x => x.to === b.grower)) out.push(`${at} ${b.id}: asked ${b.grower}, who they do not talk to`)
  }
  return out
}

/** What a player has already heard from people. A name means they have met; `alone:` and `ends:` lines are said once before anything else. */
export type Heard = readonly string[]
/** The one thing a person would say if you walked up to them now, and why. `gives` means they are holding some of their crop out to you. */
export function greets(v: Village, id: string, heard: Heard = [id]): Said & { key: string; gives?: boolean } {
  const p = v.people.find(x => x.id === id)!, l = life(id), b = bidOf(v, id), lean = leanOf(p, v.day), base = { day: v.day, who: id, to: 'player' }
  const n = b && !b.refusals.some(r => r.by === 'player') ? b.asked.filter(x => x.to === 'player').length : 0, end = p.alone ? 'alone' : 'helped'
  // The second line on odd days. A line that holds something out is said only when there is something to give, once in a week.
  const pick = (x: { line: string; more: string; gives?: boolean }) => { const free = !!x.gives && v.day % 2 === 0 && spare(p) > 0 && !v.gifts.some(g => g.from === id && v.day - g.day < QUIET); return free ? { line: x.line, gives: true, key: `gives:${id}:${v.day}` } : { line: x.gives || v.day % 2 ? x.more : x.line } }
  if (!heard.includes(id)) return { ...base, key: id, line: l.farm.tells, why: 'has not met you' }
  if (n) return { ...base, key: `ask:${b!.id}:${n}`, line: n > 1 ? l.asks.again! : l.asks.player, why: `asking for ${b!.what}` }
  if (p.alone && !p.finished && !heard.includes('alone:' + id)) return { ...base, key: 'alone:' + id, line: l.asks.alone, why: 'nobody came' }
  if (p.finished && !heard.includes('ends:' + id)) return { ...base, key: 'ends:' + id, line: l.ends[end], why: 'the thing they wanted is done' }
  if (lean !== 'home') return { ...base, key: lean, ...pick(l.leans[lean]), why: lean === 'over' ? 'asked and nobody came' : 'gave or was given help' }
  if (p.work !== 'plain') return { ...base, key: p.work, ...pick(l.work[p.work]), why: `a ${p.work} day at the farm` }
  return { ...base, key: 'plain', line: p.finished ? l.ends[end] : l.farm.tells, why: 'an ordinary day' }
}

export function runVillage(seed: number, days: number, answers?: Answers): Village {
  let v = newVillage(seed)
  for (let d = 0; d < days && !v.broke.length; d++) v = step(v, answers)
  return v
}
