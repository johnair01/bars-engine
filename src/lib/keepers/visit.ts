/**
 * A player's stay in the village: the villagers' days (village.ts), the player's own farm (between/farm.ts), who they have
 * met, and the word they carry. Pure, so a test can play it. `scripts/build-story-quest.mjs <out> help` bundles this as
 * the page's runner.js; src/lib/story-quest/help/ holds the page.
 *
 * The session's design: a day ends when the player rests, and the farm counts those days and not the calendar's.
 */
import * as F from '../between/farm'
import { VOICES } from '../story-quest/voices'
import { answer, bidOf, greets, newVillage, step, take, type Village } from './village'

export { VOICES }
export const PEOPLE = Object.keys(VOICES), PLOTS = 720
export type Visit = { v: 1; story: 'village-days'; village: Village; farm: F.Farm; sown: number; cleared: number[]; heard: string[]; /** The bid whose word the player carries. */ word?: string; toured?: boolean; ended?: boolean }
export type Pick = { id: string; label: string }

const life = (id: string) => VOICES[id].life
export const nameOf = (id: string) => (id === 'player' ? 'you' : VOICES[id].name.replace(/^The /, 'the '))
const up = (s: string) => s[0].toUpperCase() + s.slice(1)
const dateOf = (day: number) => new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10)
/** Six crops, one for each villager. Each is what somebody needs. */
export const CROPS = PEOPLE.map(id => ({ id: life(id).farm.grows, for: PEOPLE.find(p => life(p).farm.needs === life(id).farm.grows)! }))

/** The village keeps what it needs to carry on. The day's talk and the villagers' old harvests are dropped, so a save fits in a link. */
const slim = (v: Village): Village => ({ ...v, said: [], people: v.people.map(p => ({ ...p, farm: { ...p.farm, harvests: [] } })) })
export const newVisit = (seed: number): Visit => {
  const village = slim(step(newVillage(seed)))
  return { v: 1, story: 'village-days', village, farm: F.settle({ ...F.newFarm(), field: PLOTS }, dateOf(village.day)), sown: 0, cleared: [], heard: [] }
}
export const day = (s: Visit) => s.village.day
/** Crops the player carries, by name. */
export const carries = (s: Visit) => { const n: Record<string, number> = {}; for (const h of s.farm.harvests) if (!h.quests.length) n[h.line] = (n[h.line] || 0) + 1; return n }
const asks = (s: Visit, id: string) => { const b = bidOf(s.village, id); return b && b.asked.some(a => a.to === 'player') && !b.refusals.some(r => r.by === 'player') ? b : undefined }
const wordOf = (s: Visit) => s.village.bids.find(b => b.id === s.word && b.outcome === 'open')

/** What a villager says now and what the player can answer. */
export function talk(s: Visit, id: string): { line: string; key: string; picks: Pick[] } {
  const g = greets(s.village, id, s.heard), fresh = g.key === id, b = bidOf(s.village, id), mine = asks(s, id), w = wordOf(s), picks: Pick[] = []
  if (fresh && mine) return { line: g.line, key: g.key, picks: [{ id: 'more', label: 'Can I help?' }] }
  if (b && carries(s)[b.what] && !b.refusals.some(r => r.by === 'player')) picks.push({ id: 'give', label: `Give ${b.what}` })
  if (w?.grower === id) picks.push({ id: 'tell', label: life(w.from).asks.silent ? `Somebody needs ${w.what}` : `${up(nameOf(w.from))} needs ${w.what}` })
  if (mine && !mine.told && s.word !== mine.id) picks.push({ id: 'carry', label: `I'll ask ${nameOf(mine.grower)}` })
  if (mine && !mine.until && !carries(s)[mine.what]) picks.push({ id: 'grow', label: `I'll grow some ${mine.what}` })
  if (mine) picks.push({ id: 'no', label: "I can't this time" })
  if (g.gives) picks.push({ id: 'take', label: `Take some ${life(id).farm.grows}` })
  picks.push({ id: 'bye', label: mine ? "I'll think about it" : picks.length ? 'Not now' : 'Goodbye' })
  return { line: g.line, key: g.key, picks }
}
const hear = (s: Visit, id: string): Visit => { const { key } = greets(s.village, id, s.heard); return s.heard.includes(key) || (key !== id && !key.includes(':')) ? s : { ...s, heard: [...s.heard, key] } }
/** One answer to a villager. `line` is what they say back, when they say anything. */
export function choose(s0: Visit, id: string, pick: string): { visit: Visit; line?: string } {
  const offered = talk(s0, id).picks.some(p => p.id === pick), a = life(id)
  if (!offered) return { visit: s0 }
  const s = hear(s0, id), b = bidOf(s.village, id)!
  const spend = (f: F.Farm, crop: string, to: string): F.Farm => { const i = f.harvests.findIndex(h => !h.quests.length && h.line === crop); return { ...f, harvests: f.harvests.map((h, k) => (k === i ? { ...h, quests: [to] } : h)) } }
  switch (pick) {
    case 'give': return { visit: { ...s, farm: spend(s.farm, b.what, b.id), village: slim(answer(s.village, b.id, 'give')), word: s.word === b.id ? undefined : s.word }, line: a.asks.helped }
    case 'no': return { visit: { ...s, village: slim(answer(s.village, b.id, 'no')), word: s.word === b.id ? undefined : s.word }, line: a.asks.refused }
    case 'grow': return { visit: { ...s, village: slim(answer(s.village, b.id, 'grow')) } }
    case 'carry': return { visit: { ...s, word: b.id } }
    case 'tell': { const w = wordOf(s)!, village = slim(answer(s.village, w.id, 'carry')); return { visit: { ...s, village, word: undefined }, line: village.bids.find(x => x.id === w.id)!.outcome === 'given' ? a.answers.yes : a.answers.no } }
    case 'take': { const today = dateOf(day(s)); return { visit: { ...s, village: slim(take(s.village, id)), farm: { ...s.farm, harvests: [...s.farm.harvests, { fromBarId: `gift-${id}-${day(s)}`, line: a.farm.grows, notes: [], pickedOn: today, vibeulon: 1, quests: [] }] } } } }
    default: return { visit: s }
  }
}

/** Sleep. The village has its day, and `news` says what a person would hear about on waking. */
export function rest(s0: Visit): { visit: Visit; news: string[] } {
  const was = s0.village, village = slim(step(was)), farm = F.settle(s0.farm, dateOf(village.day)), s: Visit = { ...s0, village, farm }
  if (!wordOf(s)) delete s.word
  const news: string[] = []
  for (const p of village.people) {
    const b = asks(s, p.id), old = was.people.find(x => x.id === p.id)!, n = up(nameOf(p.id))
    if (b && !asks(s0, p.id)) news.push(`${n} is looking for ${b.what}.`)
    if (greets(village, p.id, [...s.heard, 'ends:' + p.id]).gives && !greets(was, p.id, [...s0.heard, 'ends:' + p.id]).gives && s.heard.includes(p.id)) news.push(`${n} has ${life(p.id).farm.grows} to spare.`)
    if (p.finished && !old.finished) news.push(`${n} has finished.`)
    else if (p.alone && !old.alone) news.push(`${n} has stopped asking.`)
  }
  const weeds = Object.values(farm.slots).some((x, i) => x.state === 'weeded' && Object.values(s0.farm.slots)[i]?.state !== 'weeded')
  if (weeds) news.push('Weeds have come up on your farm.')
  return { visit: s, news }
}
export const over = (s: Visit) => s.village.people.every(p => p.finished)

/** How each villager's goal stands, and who helped. */
export function ledger(s: Visit): { id: string; name: string; text: string }[] {
  return s.village.people.map(p => {
    const l = life(p.id).farm, b = bidOf(s.village, p.id), got = s.village.bids.find(x => x.from === p.id && x.outcome === 'given')
    const text = got ? `${up(got.what)} from ${nameOf(got.by!)}` : p.alone ? 'Nobody came. Managed alone' : b ? (b.until ? `Waiting for the ${l.needs} you are growing` : `Looking for ${l.needs}`) : `Will need ${l.needs}`
    return { id: p.id, name: VOICES[p.id].name, text: s.heard.includes(p.id) || got || p.alone || b ? text : 'You have not met' }
  })
}

// ---- the player's farm ----
export const plants = (s: Visit) => Object.values(s.farm.slots).filter(x => x.plant)
/** What pressing Act on this plot does. Watering, weeding and picking reach every plant that needs it, so a morning is one press. */
export function plotAct(s: Visit, k: number): 'plant' | 'water' | 'weed' | 'pick' | undefined {
  const x = s.farm.slots[String(k)]
  if (!x?.plant) return 'plant'
  return x.plant.ripe ? 'pick' : x.state === 'weeded' ? 'weed' : x.plant.lastTendedOn === dateOf(day(s)) ? undefined : 'water'
}
export const PLOT_LABEL = { plant: 'Plant here', water: 'Water your plants', weed: 'Pull the weeds', pick: 'Pick your harvest' }
export function work(s: Visit, k: number, crop?: string): { visit: Visit; why?: string } {
  const what = plotAct(s, k), today = dateOf(day(s))
  if (!what) return { visit: s, why: 'Watered. Rest until morning' }
  if (what === 'plant') {
    if (!CROPS.some(c => c.id === crop)) return { visit: s, why: 'Choose a seed' }
    const r = F.tillAndPlant(s.farm, k, `bar-you-${s.sown + 1}`, crop!, `${today}T09:00:00.000Z`, today)
    return r.ok ? { visit: { ...s, farm: r.farm, sown: s.sown + 1 } } : { visit: s, why: r.why }
  }
  let farm = s.farm, why: string | undefined, did = false
  for (const [i, x] of Object.entries(s.farm.slots)) {
    if (!x.plant || plotAct(s, Number(i)) !== what) continue
    const r = what === 'pick' ? F.pick(farm, Number(i), today) : what === 'weed' ? F.reclear(farm, Number(i), 'I was away', today) : F.water(farm, Number(i), 'mana', today)
    if (r.ok) { farm = F.credit(r.farm, r.mint, today); did = true } else why = r.why
  }
  return { visit: { ...s, farm }, why: did ? undefined : why }
}
export const clear = (s: Visit, k: number): Visit => ({ ...s, cleared: [...new Set([...s.cleared, k])] })
const thirsty = (s: Visit) => plants(s).some(x => x.plant!.ripe || x.state === 'weeded' || (x.plant!.lastTendedOn !== dateOf(day(s)) && s.farm.mana > 0))

/** Where the cue points. It is a suggestion: every villager can be talked to at any time. */
export function next(s: Visit): { to: string; cue: string } {
  const w = wordOf(s), have = carries(s), can = PEOPLE.find(id => { const b = bidOf(s.village, id); return b && have[b.what] && !b.refusals.some(r => r.by === 'player') })
  if (w) return { to: w.grower, cue: `Ask ${nameOf(w.grower)} for ${w.what}` }
  if (can) return { to: can, cue: `Take ${bidOf(s.village, can)!.what} to ${nameOf(can)}` }
  const call = PEOPLE.find(id => asks(s, id) && !s.heard.includes(greets(s.village, id, [...s.heard, id]).key))
  if (call) return { to: call, cue: `${up(nameOf(call))} is asking for ${bidOf(s.village, call)!.what}` }
  const owed = PEOPLE.map(id => bidOf(s.village, id)).find(b => b?.until), growing = (crop: string) => plants(s).some(x => x.plant!.line === crop)
  if (owed && !growing(owed.what) && s.farm.mana >= F.TILL_COST) return { to: 'farm', cue: `Plant ${owed.what} for ${nameOf(owed.from)}` }
  const open = PEOPLE.find(id => { const g = greets(s.village, id, s.heard); return g.gives && !s.heard.includes(g.key) })
  if (open) return { to: open, cue: `${up(nameOf(open))} has ${life(open).farm.grows} to spare` }
  const met = PEOPLE.filter(id => s.heard.includes(id)), stranger = PEOPLE.find(id => !met.includes(id))
  if (stranger && (day(s) === 1 || !plants(s).length)) return { to: stranger, cue: `Meet ${nameOf(stranger)}` }
  if (!plants(s).length) return { to: 'farm', cue: 'Plant something at home' }
  if (thirsty(s)) return { to: 'farm', cue: plants(s).some(x => x.plant!.ripe) ? 'Your crop is ready at home' : 'Your plants need you' }
  return { to: 'farm', cue: 'Rest until morning' }
}

export const pack = (s: Visit) => btoa(unescape(encodeURIComponent(JSON.stringify(s)))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
/** Open a save, or begin a new stay. A save of another story begins a new stay here. */
export function start(save?: string | null, seed = 1 + Math.floor(Math.random() * 9999)): Visit {
  try { const s = JSON.parse(decodeURIComponent(escape(atob((save || '').replace(/-/g, '+').replace(/_/g, '/'))))); if (s?.v === 1 && s.story === 'village-days' && s.village?.people?.length === PEOPLE.length && s.farm?.slots && Array.isArray(s.heard)) return s } catch { /* a new stay */ }
  return newVisit(seed)
}
