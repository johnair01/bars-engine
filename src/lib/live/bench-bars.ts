/**
 * The Commons workbenches, and what each leaves behind. Wendell, 2026-12-30: "I think all the exhibits should emit bars
 * tagged to the creations". Any bench uses the one action in player-creations.ts; a new bench is a new line here.
 */
export const BENCHES = {
  'garden-of-ideas': 'Garden of Ideas', 'sigil-foundry': 'Sigil Foundry', worldsmith: 'Worldsmith', 'asset-foundry': 'Asset Foundry',
  'joiner-axe': 'Joiner’s bench', props: 'Props bench', animation: 'Animation bench', spirits: 'Spirits bench',
  'character-creation': 'Character bench', 'emotional-alchemy': 'Emotional Alchemy bench', 'i-ching': 'I Ching bench', 'council-cabinet': 'Council cabinet',
} as const
export type Bench = keyof typeof BENCHES
export const isBench = (v: unknown): v is Bench => typeof v === 'string' && Object.hasOwn(BENCHES, v)

/** A BAR a workbench wrote. It lives inside its creation, and is a BAR of an ordinary type in every other way. */
export const BENCH_BAR_SOURCE = 'commons-workbench'

/**
 * Leaves workbench BARs out of a loose list of BARs: they are read by opening the creation they are on. One that has been
 * planted stands on its own again, so it is listed. The null branch matters: most BARs have no source at all.
 */
export const looseBars = { OR: [{ questSource: null }, { questSource: { not: BENCH_BAR_SOURCE } }, { gardenId: { not: null } }] }
