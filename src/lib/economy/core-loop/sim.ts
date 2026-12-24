/**
 * Headless play of the core loop by seeded characters. It calls rules.ts and nothing else, so it plays the same
 * game the page plays.
 *
 * Method: the headless-game-balance contract (record bibliography-economy-headless-game-balance-001, MIT, read by
 * ticket cmy21fx1w0qjx9o99q9wxu59h): same logic as the game, all randomness seeded, config as data, named and
 * versioned policies, paired seeds across candidates, one record per run, invariants as tests, sample size and
 * policy stated with every rate. Each run record carries `won` and `reached_stage` so that tool's summarize_runs.py
 * can read the JSONL as it is.
 *
 * What this cannot show: a seeded character's shift is not a person's shift. These runs show whether the rules
 * hold. They do not show that the loop satisfies anyone, and nothing here mints a real vibeulon (record
 * walkable-infinite-arcade-zero-cost-basic-play-author-ruling-001).
 */
import { buildConfig, type Config, type Value } from './config'
import {
  CHANNELS, type Channel, type LoopState, buyWeapon, controllerOf, fight, harvest, newLoop, nextDay, plant, sellAll,
  takeSeed, tend,
} from './rules'

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** How a character tends. Names are versioned: a changed policy takes a new number. */
export type TendPolicy = 'no-move@1' | 'private@1' | 'honest@1' | 'inflator@1'
/** How a character meets the forest. */
export type ForestPolicy = 'bare-hand@1' | 'controller@1' | 'stay-home@1'

export type Character = {
  seed: number
  capacity: number
  tend: TendPolicy
  forest: ForestPolicy
  /** Chance that a tended move is felt as a shift. A property of the simulated character, not a claim about people. */
  shiftRate: number
}

export type RunRecord = {
  seed: number; profile: string; policy: string; capacity: number; shiftRate: number; days: number
  minted: number; spent: number; vestedEnd: number; unvestedEnd: number; shifts: number; sold: number
  monstersCalmed: number; dayAllCalm: number | null; fightSeconds: number; losses: number; weapons: number
  dayLastPurchase: number | null; idleDays: number
  /** Fields the vendored summarize_runs.py reads. */
  won: boolean; reached_stage: number
}

function report(c: Character, rnd: () => number) {
  const feltShift = rnd() < c.shiftRate
  if (c.tend === 'private@1') return { feltShift, initialCharge: null, satisfiedIntensity: null }
  if (c.tend === 'inflator@1') return { feltShift, initialCharge: 5, satisfiedIntensity: 5 }
  const charge = 1 + Math.floor(rnd() * 5)
  return { feltShift, initialCharge: charge, satisfiedIntensity: 1 + Math.floor(rnd() * charge) }
}

function oneDay(cfg: Config, s: LoopState, c: Character, rnd: () => number) {
  const plots = cfg.n('homestead.plots')
  for (let i = 0; i < plots; i++) {
    const channel = CHANNELS[Math.floor(rnd() * CHANNELS.length)] as Channel
    if (c.tend === 'no-move@1') takeSeed(cfg, s, channel, 2, 'self')
    else if (!takeSeed(cfg, s, channel, 0, 'story').ok) takeSeed(cfg, s, channel, 0, 'self')
  }
  for (const seed of [...s.seeds]) plant(s, seed.id)
  if (c.tend !== 'no-move@1') {
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < plots; i++) if (s.plots[i] && s.plots[i]!.stage < 2) tend(cfg, s, i, 'transcend', report(c, rnd))
    }
  }
  for (let i = 0; i < plots; i++) harvest(s, i)
  sellAll(cfg, s)
}

function forest(cfg: Config, s: LoopState, c: Character): boolean {
  if (c.forest === 'stay-home@1') return false
  let bought = false
  for (const m of CHANNELS) {
    if (s.monsters[m] <= 0) continue
    let weapon: Channel | null = null
    if (c.forest === 'controller@1') {
      const w = controllerOf(m)
      if (!s.weapons.includes(w) && buyWeapon(cfg, s, w).ok) bought = true
      if (!s.weapons.includes(w)) continue // waits until the right weapon is in hand
      weapon = w
    }
    fight(cfg, s, m, weapon)
  }
  return bought
}

/** Play one seeded character for a number of days and return one record. Same inputs, same record. */
export function runCharacter(cfg: Config, c: Character, days: number): RunRecord {
  const rnd = mulberry32(c.seed)
  const s = newLoop(cfg, c.capacity)
  let dayAllCalm: number | null = null, dayLastPurchase: number | null = null
  for (let d = 1; d <= days; d++) {
    oneDay(cfg, s, c, rnd)
    if (forest(cfg, s, c)) dayLastPurchase = d
    const calm = CHANNELS.filter((m) => s.monsters[m] <= 0).length
    if (calm === CHANNELS.length && dayAllCalm == null) dayAllCalm = d
    if (d < days) nextDay(cfg, s)
  }
  const calmed = CHANNELS.filter((m) => s.monsters[m] <= 0).length
  return {
    seed: c.seed, profile: cfg.profile, policy: `${c.tend}+${c.forest}`, capacity: c.capacity, shiftRate: c.shiftRate, days,
    minted: s.tally.minted, spent: s.tally.spent, vestedEnd: s.vested, unvestedEnd: s.unvested, shifts: s.tally.shifts,
    sold: s.tally.sold, monstersCalmed: calmed, dayAllCalm, fightSeconds: +s.tally.fightSeconds.toFixed(2),
    losses: s.tally.losses, weapons: s.weapons.length, dayLastPurchase,
    idleDays: dayLastPurchase == null ? days : days - dayLastPurchase,
    won: calmed === CHANNELS.length, reached_stage: calmed,
  }
}

/** Many seeded characters under one policy. Seeds are 1..n, so two configs run on paired seeds. */
export function monteCarlo(cfg: Config, base: Omit<Character, 'seed'>, n: number, days: number): RunRecord[] {
  return Array.from({ length: n }, (_, i) => runCharacter(cfg, { ...base, seed: i + 1 }, days))
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

export type Finding = { id: string; flagged: boolean; says: string; n: number; policy: string }

/**
 * The checks. Each asks one question that a run can answer yes or no, and says the sample and the policy.
 * A flag means the rules allow it, at these numbers, for these seeded characters.
 */
export function detect(cfg: Config, opts: { n?: number; days?: number; capacity?: number; shiftRate?: number } = {}): Finding[] {
  const n = opts.n ?? 200, days = opts.days ?? 30, capacity = opts.capacity ?? 2, shiftRate = opts.shiftRate ?? 0.6
  const who = { capacity, shiftRate }
  const idle = monteCarlo(cfg, { ...who, tend: 'no-move@1', forest: 'stay-home@1' }, n, days)
  const honest = monteCarlo(cfg, { ...who, tend: 'honest@1', forest: 'controller@1' }, n, days)
  const bare = monteCarlo(cfg, { ...who, tend: 'honest@1', forest: 'bare-hand@1' }, n, days)
  const sinks = CHANNELS.length * cfg.n('weapon.accessPrice')
  const idleBalance = mean(honest.map((r) => r.vestedEnd))
  const perDay = mean(honest.map((r) => r.minted)) / days
  const out: Finding[] = []
  const noMove = mean(idle.map((r) => r.minted))
  out.push({ id: 'income-without-a-move', flagged: noMove > 0, n, policy: 'no-move@1+stay-home@1',
    says: `A character who plays no move mints ${noMove.toFixed(1)} vibeulons in ${days} days.` })
  out.push({ id: 'nothing-left-to-buy', flagged: idleBalance > sinks, n, policy: 'honest@1+controller@1',
    says: `Everything for sale costs ${sinks}. The character mints ${perDay.toFixed(2)} a day and ends day ${days} holding ${idleBalance.toFixed(1)} with nothing to spend them on.` })
  out.push({ id: 'losing-costs-nothing', flagged: cfg.b('forest.lossRefillsHealth') && cfg.n('tea.price') > 0, n: 0, policy: 'read from config',
    says: `A loss refills health for nothing, and tea costs ${cfg.n('tea.price')} to do the same.` })
  const bareWins = bare.filter((r) => r.won).length
  out.push({ id: 'weapon-not-needed', flagged: bareWins > 0, n, policy: 'honest@1+bare-hand@1',
    says: `${bareWins} of ${n} characters calm all five monsters with no weapon in hand.` })
  const bareSecs = mean(bare.filter((r) => r.won).map((r) => r.fightSeconds)), armedSecs = mean(honest.filter((r) => r.won).map((r) => r.fightSeconds))
  const armedWins = honest.filter((r) => r.won).length
  out.push({ id: 'weapon-does-not-help', flagged: !(armedWins > 0 && (bareWins === 0 || armedSecs < bareSecs)), n, policy: 'paired seeds, controller@1 against bare-hand@1',
    says: `With the controlling weapon the five fights take ${armedSecs.toFixed(2)} s in all; bare-handed they take ${bareWins ? bareSecs.toFixed(2) + ' s' : 'no end'}.` })
  const dominated = cfg.n('move.cost.control') > cfg.n('move.cost.generative') && !cfg.b('move.cropChannelMatters')
  out.push({ id: 'control-move-never-worth-it', flagged: dominated, n: 0, policy: 'read from config',
    says: 'A control move costs more than a generative one, raises the crop the same one state, and nothing reads which channel the crop ends in.' })
  return out
}

/** Try each value of one parameter and return the findings for each: the smallest search that answers a question. */
export function search(profile: string, key: string, values: Value[], opts: Parameters<typeof detect>[1] = {}) {
  return values.map((value) => ({ value, findings: detect(buildConfig(profile, { [key]: value }), opts) }))
}
