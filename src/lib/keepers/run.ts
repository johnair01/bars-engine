/**
 * Commons keepers work their own farms with no screen. Ticket cmy25d9ug0qz19o99tf8aoq9o; design: pass
 * commons-homestead-loop-1_2026-12-24 (one farm per actor, the same rules a player walks, keeper work mints nothing).
 *
 * Each day a keeper takes one piece of work: an open quest step in the Commons, or a simulated ticket when the Commons
 * has nothing for them. They walk to the home door, plant it as a BAR and tend it. A quest step grows to full by
 * tending. A ticket plays the five moves, one a day: Wake Up plants, Open Up, Clean Up and Grow Up water, Show Up ripens.
 *
 * Every farm act goes through src/lib/between/farm.ts. Pure and seeded: no database, clock, network or language model.
 * Nothing here claims a real ticket or mints a real vibeulon. "Would mint" is what the same acts would pay a player.
 */
import * as F from '../between/farm'
import { yieldCoins, newState as newYield, type TransductionState } from '../economy/transduction'
import { layers, proficiency, QI_PER_MOVE } from '../cultivation/sheet'

export type Commons = {
  sha256: string
  npcs: { id: string; at: number[]; speed: number }[]
  homeDoor: { id: string; at: number[]; url: string; door?: { to: string } }
  quests: { id: string; title: string; requires: string[]; steps: { npc: string; move: string; prompt: string; action?: { url?: string; go?: string; kind?: string } }[] }[]
}

/**
 * How a day's mana is set. `live` is farm.ts as it ships, which record mana-is-action-economy-author-ruling-001 replaced.
 * The other three are the open answers A, B and C to board row mae-lapse-mana-q-1.
 */
export const RULES = ['live', 'lifetime', 'recent', 'both'] as const
export type Rule = (typeof RULES)[number]
/** steady waters with mana; practising tries Emotional Alchemy first; lapsing practises, then stops halfway through. */
export const HABITS = ['steady', 'practising', 'lapsing'] as const
export type Habit = (typeof HABITS)[number]

/** Placeholders so the ruled shape can run. None is Wendell's number: his ruling of 2026-12-25 names no number. */
export const PLACEHOLDER = {
  baseMana: 5, manaPerLayer: 2, manaPerRecentShift: 1, recentDays: 7,
  tillCost: F.TILL_COST, waterCost: F.WATER_COST, reclearCost: F.RECLEAR_COST,
  /** Proficiency points that take one mana off a cost. No cost falls under 1. */
  proficiencyPerMana: 5,
  /** Chance that a simulated practice is felt as a shift. It says nothing about people. */
  shiftRate: 0.6,
}
export type Numbers = typeof PLACEHOLDER

/** Faults a run must catch. `lost-seed` drops a planting in silence; `wrong-farm` puts one on a neighbour's farm. */
export const FAULTS = ['lost-seed', 'wrong-farm'] as const
export type Fault = (typeof FAULTS)[number]

export type Options = { commons: Commons; seed: number; days: number; rule: Rule; habit: Habit | 'mixed'; keepers?: string[]; numbers?: Partial<Numbers>; fault?: Fault }

type Job = { barId: string; line: string; kind: 'quest' | 'ticket'; quest?: string; step?: number; day: number; tended: number; done: boolean }
type Keeper = {
  id: string; habit: Habit; farm: F.Farm; jobs: Job[]; walk: number
  qi: number; shifts: number[]; uses: { till: number; water: number }; paid: TransductionState
  tally: Tally
}
export type Tally = {
  quests: number; tickets: number; finished: number; manaOpened: number; manaSpent: number; shortDays: number
  /** What the farm route mints today for these acts, and what the ruled yield would pay. */
  routeMint: number; ruledMint: number
}
export type KeeperReport = { id: string; habit: Habit; walkMetres: number; walkSeconds: number; manaByDay: number[]; /** Null when they never watered with mana. */ lowestWaterCost: number | null } & Tally
export type Report = {
  seed: number; days: number; rule: Rule; commons: string; keepers: KeeperReport[]; questsDone: string[]
  /** Broken rules in this run. Any entry fails it. */
  broke: string[]
  /** Places where the live game has nothing for a keeper to use, read from the Commons data. */
  holes: string[]
  log: string[]
}

export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const dateOf = (day: number) => new Date(Date.UTC(2027, 0, day)).toISOString().slice(0, 10)
const metres = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[2] - b[2])

/** What the Commons lacks for a keeper to walk the whole loop. Each line goes away when the data gains the piece. */
export function holesIn(c: Commons): string[] {
  const out: string[] = []
  if (!c.homeDoor.door) out.push(`The home door (${c.homeDoor.id}) opens ${c.homeDoor.url.split('/').pop()}, one page for everyone. It names no home for the one walking through it.`)
  const idle = c.npcs.filter((n) => !c.quests.some((q) => q.steps.some((s) => s.npc === n.id)))
  if (idle.length) out.push(`No quest gives ${idle.map((n) => n.id).join(', ')} any work.`)
  for (const q of c.quests.filter((x) => /plant/i.test(x.title)))
    if (!q.steps.some((s) => /farm|homestead/i.test(s.action?.url ?? s.action?.go ?? ''))) out.push(`The quest "${q.title}" has no step that leads to a farm.`)
  out.push('A finished quest step has no store to be written to. This run keeps it in memory.')
  return out
}

export function runKeepers(o: Options): Report {
  const n: Numbers = { ...PLACEHOLDER, ...o.numbers }
  const c = o.commons
  const broke: string[] = [], log: string[] = []
  const stepsDone = new Set<string>()
  const taken = new Set<string>()
  const questDone = (id: string) => c.quests.find((q) => q.id === id)?.steps.every((_, i) => stepsDone.has(`${id}-${i}`)) ?? false
  const roster = c.npcs.filter((x) => !o.keepers || o.keepers.includes(x.id))
  if (!roster.length) throw new Error('no such keeper in the Commons')

  /** One stream per keeper, so changing one keeper's habit leaves the others' luck alone. */
  const rnds = roster.map((_, i) => rng(o.seed * 1009 + i))
  const manaByDay: number[][] = roster.map(() => [])
  const lowestWater = roster.map(() => Infinity)
  let faultLeft = o.fault ? 1 : 0

  const ks: Keeper[] = roster.map((x, i) => ({
    id: x.id, habit: o.habit === 'mixed' ? HABITS[Math.floor(rnds[i]() * HABITS.length)] : o.habit,
    farm: F.newFarm(), jobs: [], walk: metres(x.at, c.homeDoor.at), qi: 0, shifts: [], uses: { till: 0, water: 0 }, paid: newYield(),
    tally: { quests: 0, tickets: 0, finished: 0, manaOpened: 0, manaSpent: 0, shortDays: 0, routeMint: 0, ruledMint: 0 },
  }))

  const dayMana = (k: Keeper, day: number) => {
    const lifetime = n.manaPerLayer * layers({ qi: k.qi, breakthroughs: 0 })
    const recent = n.manaPerRecentShift * k.shifts.filter((d) => day - d <= n.recentDays).length
    return n.baseMana + (o.rule === 'recent' ? 0 : lifetime) + (o.rule === 'lifetime' ? 0 : recent)
  }
  const cost = (base: number, uses: number) =>
    o.rule === 'live' ? base : Math.max(1, base - Math.floor(proficiency(uses) / n.proficiencyPerMana))

  /** One farm act at a quoted price. farm.ts still decides whether the act is legal; only the price is swapped. */
  const act = (k: Keeper, price: number, shipped: number, go: (f: F.Farm) => F.Result): F.Result => {
    const pool = k.farm.mana
    if (pool < price) return { farm: k.farm, ok: false, why: 'Not enough mana', mint: 0 }
    const r = go({ ...k.farm, mana: shipped })
    if (!r.ok) return r
    const spent = r.farm.mana < shipped ? price : 0
    k.farm = { ...r.farm, mana: pool - spent }
    k.tally.manaSpent += spent
    return r
  }

  for (let day = 1; day <= o.days; day++) {
    const today = dateOf(day), now = `${today}T09:00:00.000Z`
    ks.forEach((k, ki) => {
      const rnd = rnds[ki]
      const say = (s: string) => log.push(`day ${day} ${k.id}: ${s}`)
      const mint = (count: number) => {
        if (!count) return
        k.tally.routeMint += count
        if (o.rule === 'live') k.farm = F.credit(k.farm, count, today)
      }
      k.farm = F.settle(k.farm, today)
      if (o.rule !== 'live') k.farm = { ...k.farm, mana: dayMana(k, day) }
      manaByDay[ki].push(k.farm.mana)
      k.tally.manaOpened += k.farm.mana
      let short = false

      // Tend what is already growing before taking anything new.
      for (const job of k.jobs.filter((j) => !j.done)) {
        const slot = Object.keys(k.farm.slots).find((s) => k.farm.slots[s].plant?.barId === job.barId)
        if (slot === undefined) continue // the check below reports it
        const i = Number(slot)
        if (k.farm.slots[slot].state === 'weeded') {
          const r = act(k, cost(n.reclearCost, k.uses.water), F.RECLEAR_COST, (f) => F.reclear(f, i, 'Out of mana', today))
          if (!r.ok) { short = true; continue }
          job.tended++
          mint(r.mint)
        } else if (job.kind === 'ticket' && job.tended >= 3) {
          const r = F.ripen(k.farm, i, `Show Up: ${job.line}`, today)
          if (!r.ok) { broke.push(`day ${day} ${k.id}: ripen refused, ${r.why}`); continue }
          k.farm = r.farm
        } else {
          const practises = k.habit === 'practising' || (k.habit === 'lapsing' && day <= o.days / 2)
          const shift = practises && rnd() < n.shiftRate
          // The live rule accepts any words as an aligned act. The ruled one asks for the felt shift.
          const aligned = practises && (o.rule === 'live' || shift)
          const price = aligned ? 0 : cost(n.waterCost, k.uses.water)
          const r = act(k, price, F.WATER_COST, (f) => F.water(f, i, aligned ? { aligned: 'practised' } : 'mana', today))
          if (!r.ok) {
            if (r.why !== 'Not enough mana') broke.push(`day ${day} ${k.id}: water refused, ${r.why}`)
            short = true
            continue
          }
          if (!aligned) lowestWater[ki] = Math.min(lowestWater[ki], price)
          job.tended++
          k.uses.water++
          mint(r.mint)
          if (shift) {
            k.qi += QI_PER_MOVE
            k.shifts.push(day)
            const y = yieldCoins({ key: `${job.barId}-${day}`, day: today, initialCharge: null, satisfiedIntensity: null, feltShift: true, capacity: 1 }, k.paid)
            if (y.coins) { k.paid.today[today] = (k.paid.today[today] ?? 0) + 1; k.paid.seen[`${job.barId}-${day}`] = true }
            k.tally.ruledMint += y.coins
          }
        }
        if (k.farm.slots[slot].plant?.ripe) {
          const r = F.pick(k.farm, i, today)
          if (!r.ok) { broke.push(`day ${day} ${k.id}: pick refused, ${r.why}`); continue }
          k.farm = r.farm
          mint(r.mint)
          job.done = true
          k.tally.finished++
          if (job.kind === 'quest') stepsDone.add(`${job.quest}-${job.step}`)
          say(`picked ${job.barId}`)
        }
      }

      // Take one new piece of work: the Commons first, then a ticket.
      const open = c.quests.filter((q) => q.requires.every(questDone)).flatMap((q) => q.steps.map((s, i) => ({ q, s, i })))
        .find(({ q, s, i }) => s.npc === k.id && !taken.has(`${q.id}-${i}`) && (i === 0 || stepsDone.has(`${q.id}-${i - 1}`)))
      const job: Job = open
        ? { barId: `bar-${open.q.id}-${open.i}`, line: open.s.prompt, kind: 'quest', quest: open.q.id, step: open.i, day, tended: 0, done: false }
        : { barId: `bar-ticket-${k.id}-${day}`, line: `Simulated ticket ${day}`, kind: 'ticket', day, tended: 0, done: false }
      const bed = Object.keys(k.farm.slots).find((s) => k.farm.slots[s].state === 'tilled')
      const slot = bed !== undefined ? Number(bed) : Array.from({ length: F.SLOTS }, (_, i) => i).find((i) => !k.farm.slots[String(i)])
      if (slot === undefined) { say('no room for new work'); return }
      const price = bed !== undefined ? 0 : cost(n.tillCost, k.uses.till)
      const r = act(k, price, F.TILL_COST, (f) => F.tillAndPlant(f, slot, job.barId, job.line, now, today))
      if (!r.ok) {
        if (r.why !== 'Not enough mana') broke.push(`day ${day} ${k.id}: plant refused, ${r.why}`)
        short = true
      } else {
        if (bed === undefined) k.uses.till++
        k.jobs.push(job)
        if (open) taken.add(`${open.q.id}-${open.i}`)
        k.tally[open ? 'quests' : 'tickets']++
        if (open) say(`took "${job.line}" from the Commons, walked ${k.walk.toFixed(1)} m to the home door, planted it in slot ${slot}`)
        if (faultLeft && o.fault) {
          faultLeft--
          const planted = k.farm.slots[String(slot)]
          const slots = { ...k.farm.slots }
          delete slots[String(slot)]
          k.farm = { ...k.farm, slots }
          if (o.fault === 'wrong-farm') {
            const other = ks[(ki + 1) % ks.length]
            other.farm = { ...other.farm, slots: { ...other.farm.slots, [String(F.SLOTS - 1)]: planted } }
          }
        }
      }
      if (short) k.tally.shortDays++
    })
    for (const line of check(ks)) broke.push(`day ${day} ${line}`)
    if (broke.length) break // stop at the first broken day, so the report names the cause
  }

  return {
    seed: o.seed, days: o.days, rule: o.rule, commons: c.sha256, broke, holes: holesIn(c), log,
    questsDone: c.quests.filter((q) => questDone(q.id)).map((q) => q.id),
    keepers: ks.map((k, i) => ({
      id: k.id, habit: k.habit, walkMetres: +k.walk.toFixed(1), walkSeconds: +(k.walk / roster[i].speed).toFixed(0),
      manaByDay: manaByDay[i], lowestWaterCost: Number.isFinite(lowestWater[i]) ? lowestWater[i] : null, ...k.tally,
    })),
  }
}

/** What must hold at the end of every day. */
function check(ks: Keeper[]): string[] {
  const out: string[] = []
  for (const k of ks) {
    if (k.farm.mana < 0) out.push(`${k.id}: mana went under zero`)
    const growing = Object.values(k.farm.slots).flatMap((s) => (s.plant ? [s.plant.barId] : []))
    const owed = k.jobs.filter((j) => !j.done).map((j) => j.barId)
    for (const id of owed) if (!growing.includes(id)) out.push(`${k.id}: took ${id} and it is not on their farm`)
    for (const id of growing) if (!owed.includes(id)) out.push(`${k.id}: ${id} grows on their farm and they never took it`)
    if (k.farm.harvests.length !== k.jobs.filter((j) => j.done).length) out.push(`${k.id}: harvests and finished work disagree`)
  }
  return out
}

export type Row = { rule: Rule; habit: Habit; keeperDays: number; finishedPerDay: number; shortShare: number; unspentShare: number; manaFirst: number; manaMid: number; manaLast: number; routeMintPerDay: number; ruledMintPerDay: number; lowestWaterCost: number | null }

/** Every rule against every habit on the same seeds. */
export function balance(commons: Commons, seeds: number, days: number, numbers?: Partial<Numbers>): Row[] {
  return RULES.flatMap((rule) => HABITS.map((habit) => {
    const all = Array.from({ length: seeds }, (_, i) => runKeepers({ commons, seed: i + 1, days, rule, habit, numbers }))
    const broken = all.find((r) => r.broke.length)
    if (broken) throw new Error(`seed ${broken.seed}: ${broken.broke[0]}`)
    const ks = all.flatMap((r) => r.keepers), kd = ks.length * days
    const sum = (f: (k: KeeperReport) => number) => ks.reduce((a, k) => a + f(k), 0)
    const at = (d: number) => +(sum((k) => k.manaByDay[d - 1]) / ks.length).toFixed(1)
    const water = ks.flatMap((k) => (k.lowestWaterCost === null ? [] : [k.lowestWaterCost]))
    return {
      rule, habit, keeperDays: kd, finishedPerDay: +(sum((k) => k.finished) / kd).toFixed(2), shortShare: +(sum((k) => k.shortDays) / kd).toFixed(2),
      unspentShare: +(1 - sum((k) => k.manaSpent) / sum((k) => k.manaOpened)).toFixed(2),
      manaFirst: at(1), manaMid: at(Math.ceil(days / 2)), manaLast: at(days),
      routeMintPerDay: +(sum((k) => k.routeMint) / kd).toFixed(2), ruledMintPerDay: +(sum((k) => k.ruledMint) / kd).toFixed(2),
      lowestWaterCost: water.length ? Math.min(...water) : null,
    }
  }))
}
