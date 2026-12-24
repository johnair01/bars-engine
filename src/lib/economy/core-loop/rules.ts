/**
 * The core loop's rules as pure functions: no database, no clock, no randomness. The game page and the headless
 * simulation both call these, so a number changed in config.ts changes both.
 *
 * One vibeulon's circuit: keep a seed, plant it, tend it with a move until it stands satisfied, harvest, sell
 * (the sale vests what the shifts minted), take a weapon in hand, meet a monster.
 * The mint is transduction.ts, unchanged.
 */
import table from '../../quest-grammar/move-table.json'
import { newState as newMintState, refine, type TransductionState } from '../transduction'
import type { Config } from './config'

type Table = {
  cycles: { sheng: Record<string, string>; ke: Record<string, string> }
  families: Record<string, { state: Record<string, string | null> }>
  moves: { id: string; family: string; from: string; to: string }[]
  states: string[]
}
const T = table as unknown as Table

export const CHANNELS = ['joy', 'anger', 'neutrality', 'fear', 'sadness'] as const
export type Channel = (typeof CHANNELS)[number]
export type Family = 'transcend' | 'generative' | 'control'
export type Stage = 0 | 1 | 2
export type Seed = { id: number; channel: Channel; stage: Stage; source: 'story' | 'self' }
export type Plot = Seed & { coins: number; steps: number }
export type Report = { feltShift: boolean; initialCharge: number | null; satisfiedIntensity: number | null }
export type Result = { ok: boolean; why?: string; coins?: number }

export type LoopState = {
  day: number
  capacity: number
  mint: TransductionState
  seeds: Seed[]
  plots: (Plot | null)[]
  crops: { channel: Channel; coins: number }[]
  vested: number
  unvested: number
  weapons: Channel[]
  monsters: Record<Channel, number>
  health: number
  tea: number
  storySeedsTaken: number
  nextId: number
  tally: { minted: number; spent: number; sold: number; losses: number; fightSeconds: number; shifts: number }
}

export function newLoop(cfg: Config, capacity: number): LoopState {
  const hp = cfg.n('forest.monsterHealth')
  return {
    day: 1, capacity, mint: newMintState(), seeds: [], plots: Array(cfg.n('homestead.plots')).fill(null), crops: [],
    vested: 0, unvested: 0, weapons: [], health: cfg.n('forest.playerHealth'), tea: 0, storySeedsTaken: 0, nextId: 1,
    monsters: { joy: hp, anger: hp, neutrality: hp, fear: hp, sadness: hp },
    tally: { minted: 0, spent: 0, sold: 0, losses: 0, fightSeconds: 0, shifts: 0 },
  }
}

/** A dial is 0 to 5, whole, or skipped. Anything else is treated as skipped, so a bad reading pays the baseline. */
export function dial(v: number | null | undefined): number | null {
  if (v == null || !Number.isFinite(v)) return null
  return Math.max(0, Math.min(5, Math.round(v)))
}

export function takeSeed(cfg: Config, s: LoopState, channel: Channel, stage: Stage, source: 'story' | 'self'): Result {
  if (s.seeds.length >= cfg.n('homestead.satchel')) return { ok: false, why: 'satchel full' }
  if (source === 'story') {
    if (s.storySeedsTaken >= cfg.n('story.seedOffers')) return { ok: false, why: 'the story has no more questions' }
    if (stage !== 0) return { ok: false, why: 'a story seed is planted dissatisfied' }
    s.storySeedsTaken++
  }
  s.seeds.push({ id: s.nextId++, channel, stage, source })
  return { ok: true }
}

export function plant(s: LoopState, seedId: number): Result {
  const i = s.plots.indexOf(null)
  const k = s.seeds.findIndex((x) => x.id === seedId)
  if (k < 0) return { ok: false, why: 'no such seed' }
  if (i < 0) return { ok: false, why: 'no empty plot' }
  s.plots[i] = { ...s.seeds.splice(k, 1)[0], coins: 0, steps: 0 }
  return { ok: true }
}

export function moveFor(channel: Channel, family: Family) {
  return T.moves.find((m) => m.family === family && m.from === channel) || null
}

/** What a move costs on a seed the player planted themselves. Aligned action is free; control still costs more. */
export function moveCost(cfg: Config, family: Family): number {
  const cost = cfg.n(`move.cost.${family}`)
  if (!cfg.b('move.alignedFree')) return cost
  return Math.max(0, cost - Math.min(cfg.n('move.cost.transcend'), cfg.n('move.cost.generative')))
}

/**
 * Tend one plot with one move. Only the player's own answer sets the outcome (cultivation contract 0.2.0): no felt
 * shift, no change and no charge. A felt shift raises the crop one state, carries it to the move's channel and,
 * where the profile mints on a shift, pays through transduction.ts.
 */
export function tend(cfg: Config, s: LoopState, plotIndex: number, family: Family, report: Report): Result {
  const p = s.plots[plotIndex]
  if (!p) return { ok: false, why: 'empty plot' }
  const move = moveFor(p.channel, family)
  const next = T.families[family]?.state[T.states[p.stage]]
  if (!move || next == null || T.states.indexOf(next) <= p.stage) return { ok: false, why: 'that move is not offered here' }
  if (!report.feltShift) return { ok: true, why: 'nothing moved', coins: 0 }
  const cost = moveCost(cfg, family)
  if (cost > s.vested) return { ok: false, why: 'not enough vested vibeulons' }
  s.vested -= cost
  s.tally.spent += cost
  p.stage = T.states.indexOf(next) as Stage
  p.channel = move.to as Channel
  p.steps++
  s.tally.shifts++
  let coins = 0
  if (cfg.b('mint.onShift')) {
    coins = refine(s.mint, {
      key: `seed-${p.id}-step-${p.steps}`, day: `day-${s.day}`, feltShift: true, capacity: s.capacity,
      initialCharge: dial(report.initialCharge), satisfiedIntensity: dial(report.satisfiedIntensity),
    }).coins
    p.coins += coins
    s.tally.minted += coins
    if (cfg.b('mint.vestAtSale')) s.unvested += coins
    else s.vested += coins
  }
  return { ok: true, coins }
}

export function harvest(s: LoopState, plotIndex: number): Result {
  const p = s.plots[plotIndex]
  if (!p || p.stage !== 2) return { ok: false, why: 'nothing ripe here' }
  s.crops.push({ channel: p.channel, coins: p.coins })
  s.plots[plotIndex] = null
  return { ok: true }
}

/** Sell every crop. The sale is the milestone that vests what the crop's shifts minted. */
export function sellAll(cfg: Config, s: LoopState): Result {
  let coins = 0
  for (const c of s.crops) {
    if (cfg.b('mint.vestAtSale')) { s.unvested -= c.coins; s.vested += c.coins }
    const flat = cfg.n('sale.coinsPerCrop')
    s.vested += flat
    s.tally.minted += flat
    coins += c.coins + flat
    s.tally.sold++
  }
  s.crops = []
  return { ok: true, coins }
}

export function buyWeapon(cfg: Config, s: LoopState, channel: Channel): Result {
  const price = cfg.n('weapon.accessPrice')
  if (s.weapons.includes(channel)) return { ok: false, why: 'already in hand' }
  if (s.vested < price) return { ok: false, why: 'not enough vested vibeulons' }
  s.vested -= price
  s.tally.spent += price
  s.weapons.push(channel)
  return { ok: true }
}

/** The weapon channel whose control (ke) target is this monster's channel. */
export function controllerOf(monster: Channel): Channel {
  return CHANNELS.find((c) => T.cycles.ke[c] === monster) as Channel
}

export function damage(cfg: Config, weapon: Channel | null, monster: Channel): number {
  if (!weapon) return cfg.n('weapon.damage.bareHand')
  return T.cycles.ke[weapon] === monster ? cfg.n('weapon.damage.controlling') : cfg.n('weapon.damage.plain')
}

/**
 * One meeting with one monster, to its end. The player strikes at once and then on a fixed beat; the monster bites
 * at once and then on its own beat. No chance is involved: the outcome follows from what the player brought.
 */
export function fight(cfg: Config, s: LoopState, monster: Channel, weapon: Channel | null): Result & { won: boolean; seconds: number; bites: number } {
  if (weapon && !s.weapons.includes(weapon)) return { ok: false, why: 'that weapon is not in hand', won: false, seconds: 0, bites: 0 }
  if (s.monsters[monster] <= 0) return { ok: false, why: 'already calm', won: true, seconds: 0, bites: 0 }
  const dmg = damage(cfg, weapon, monster)
  const strike = cfg.n('forest.strikeEverySeconds'), bite = cfg.n('forest.biteEverySeconds')
  let t = 0, nextStrike = 0, nextBite = 0, bites = 0
  for (let guard = 0; guard < 100000; guard++) {
    t = Math.min(nextStrike, nextBite)
    if (nextBite <= nextStrike) {
      s.health -= cfg.n('forest.biteDamage'); bites++; nextBite += bite
      if (s.health <= 0) break
    } else {
      s.monsters[monster] -= dmg; nextStrike += strike
      if (s.monsters[monster] <= 0) break
    }
  }
  s.tally.fightSeconds += t
  const won = s.monsters[monster] <= 0
  if (!won) {
    s.tally.losses++
    if (cfg.b('forest.lossRefillsHealth')) s.health = cfg.n('forest.playerHealth')
    if (!cfg.b('forest.monsterKeepsWounds')) s.monsters[monster] = cfg.n('forest.monsterHealth')
  } else s.monsters[monster] = 0
  return { ok: true, won, seconds: t, bites }
}

/** The player rests at the homestead: a new day, and health comes back. */
export function nextDay(cfg: Config, s: LoopState) {
  s.day++
  s.health = cfg.n('forest.playerHealth')
}
