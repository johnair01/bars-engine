/**
 * Core loop numbers, in one place. Ticket cmy219r7o0qje9o99xsdq4tik.
 *
 * Every number says whose it is (council lesson, 2026-08-22: "No number is inferred on Wendell's behalf. Where a
 * number appears, say whose it is."):
 *   wendell          his ruling, with the row or record that holds it
 *   contract         the shared move table or cultivation contract
 *   council-proposal a proposal by the council or an agent; not ruled
 *   demo-value       copied from the core loop demo page, which labels its numbers demo values
 *
 * The mint itself is not here. It is src/lib/economy/transduction.ts, ruled on board rows tf001-yield-model-1 (A)
 * and tf001-skipped-dial-1 (A), and this module calls it as it stands.
 */
import table from '../../quest-grammar/move-table.json'

export type Whose = 'wendell' | 'contract' | 'council-proposal' | 'demo-value'
export type Value = number | boolean
export type Param = { value: Value; whose: Whose; source: string }

const DEMO = 'core loop demo page, claude.ai/artifact/EKnoa9qbLx3F7shvkYySZJ, version 1798134040-3472'
const TABLE = 'src/lib/quest-grammar/move-table.json (cost_source: proposal)'
const fam = (table as { families: Record<string, { cost: number }> }).families

/** The demo page's numbers, plus the rules the demo follows. This is the base every profile starts from. */
export const BASE: Record<string, Param> = {
  'mint.onShift': { value: false, whose: 'demo-value', source: DEMO + ': the page mints nothing when a crop shifts' },
  'mint.vestAtSale': { value: true, whose: 'wendell', source: 'chat, 2026-12-12: vibeulons do not vest until the work they bought completes a milestone' },
  'sale.coinsPerCrop': { value: 3, whose: 'demo-value', source: DEMO },
  'move.cost.transcend': { value: fam.transcend.cost, whose: 'council-proposal', source: TABLE },
  'move.cost.generative': { value: fam.generative.cost, whose: 'council-proposal', source: TABLE },
  'move.cost.control': { value: fam.control.cost, whose: 'council-proposal', source: TABLE },
  'move.alignedFree': { value: true, whose: 'wendell', source: 'record walkable-infinite-arcade-oracle-card-economy-author-ruling-001: aligned action free; control more expensive than generate' },
  'move.cropChannelMatters': { value: false, whose: 'demo-value', source: DEMO + ': every crop sells alike and nothing reads its channel' },
  'weapon.accessPrice': { value: 3, whose: 'demo-value', source: DEMO },
  'weapon.damage.bareHand': { value: 1, whose: 'demo-value', source: DEMO },
  'weapon.damage.plain': { value: 2, whose: 'demo-value', source: DEMO },
  'weapon.damage.controlling': { value: 5, whose: 'demo-value', source: DEMO },
  'forest.playerHealth': { value: 8, whose: 'demo-value', source: DEMO },
  'forest.monsterHealth': { value: 10, whose: 'demo-value', source: DEMO },
  'forest.strikeEverySeconds': { value: 0.45, whose: 'demo-value', source: DEMO },
  'forest.biteEverySeconds': { value: 1.4, whose: 'demo-value', source: DEMO },
  'forest.biteDamage': { value: 1, whose: 'demo-value', source: DEMO },
  'forest.lossRefillsHealth': { value: true, whose: 'demo-value', source: DEMO },
  'forest.monsterKeepsWounds': { value: true, whose: 'demo-value', source: DEMO },
  'tea.price': { value: 1, whose: 'demo-value', source: DEMO },
  'homestead.plots': { value: 6, whose: 'demo-value', source: DEMO },
  'homestead.satchel': { value: 8, whose: 'demo-value', source: DEMO },
  'story.seedOffers': { value: 12, whose: 'demo-value', source: DEMO },
}

/** A profile is a named set of overrides on BASE. `demo` is the page as it stands. */
export const PROFILES: Record<string, Record<string, Param>> = {
  demo: {},
  ruled: {
    'mint.onShift': { value: true, whose: 'wendell', source: 'board row tf001-yield-model-1, answer A (2026-12-09): a felt shift pays, bounded by what was transformed' },
    'sale.coinsPerCrop': { value: 0, whose: 'council-proposal', source: 'pass core-loop-numbers-1_2026-12-24: the sale vests what the shift minted and mints nothing itself' },
    'forest.monsterKeepsWounds': { value: false, whose: 'council-proposal', source: 'pass core-loop-numbers-1_2026-12-24: a loss sends the player home and the monster recovers' },
  },
}

export type Config = { profile: string; params: Record<string, Param>; n: (key: string) => number; b: (key: string) => boolean }

/**
 * Build a config: BASE, then the profile, then any overrides for one stage or one experiment.
 * An override that names an unknown key is refused, so a typo cannot add a silent parameter.
 */
export function buildConfig(profile: keyof typeof PROFILES | string = 'ruled', overrides: Record<string, Value | Param> = {}): Config {
  if (!(profile in PROFILES)) throw new Error(`no such profile: ${profile}`)
  const params: Record<string, Param> = { ...BASE, ...PROFILES[profile] }
  for (const [key, v] of Object.entries(overrides)) {
    if (!(key in BASE)) throw new Error(`no such parameter: ${key}`)
    const p: Param = typeof v === 'object' ? v : { value: v, whose: 'council-proposal', source: 'override for one run' }
    if (typeof p.value !== typeof BASE[key].value) throw new Error(`${key} takes a ${typeof BASE[key].value}`)
    if (typeof p.value === 'number' && !Number.isFinite(p.value)) throw new Error(`${key} must be a finite number`)
    params[key] = p
  }
  const get = (key: string): Value => {
    if (!(key in params)) throw new Error(`no such parameter: ${key}`)
    return params[key].value
  }
  return { profile: String(profile), params, n: (k) => get(k) as number, b: (k) => get(k) as boolean }
}

/** The whole table, for a config file, a tuning bench or a report. */
export function configTable(cfg: Config) {
  return Object.entries(cfg.params).map(([key, p]) => ({ key, ...p }))
}
