/**
 * "I did the act" (H-say-it, scripted-run step 8). The player says, in their own words, that they took the act of the
 * seed they hold; the line becomes a second crop on THEIR OWN farm (A8). Pure: no database, no React.
 *
 * Two ledgers stay apart: this writes the player's farm only. It takes no Farm.shared, no pot and no shipped count, and
 * a test pins that the shared count is not an input. The family is the player's own satisfaction (from the packet), the
 * form is the seed's kind of help (A3). Tilling costs the player's own mana, as every tap on their own field does; a
 * refusal is decided before mana moves (tillAndPlant).
 */
import { SLOTS, tillAndPlant, type Farm } from '@/lib/between/farm'
import type { Crop } from '@/lib/between/crops'
import { CHANNELS } from '@/lib/between/crops'
import { SEEDS, type Seed } from './content'

export type SayIt = { domain: string; family: string; line: string; playerId: string; now: string; today: string }
export type SayItResult = { ok: boolean; farm: Farm; why?: string; again?: boolean; crop?: Crop; slot?: number }

/** One act-crop per player per seed: the same seed said twice plants once. */
export const actBarId = (playerId: string, domain: string) => `act-${domain.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${playerId}`

export const seedFor = (domain: unknown): Seed | undefined => SEEDS.find((s) => s.domain === domain)

export function sayIt(farm: Farm, a: SayIt): SayItResult {
  const seed = seedFor(a.domain)
  if (!seed) return { ok: false, farm, why: 'That is not one of the four seeds' }
  if (!(CHANNELS as ReadonlyArray<string>).includes(a.family)) return { ok: false, farm, why: 'Pick the feeling you were after first' }
  if (!a.line || !a.line.trim()) return { ok: false, farm, why: 'Say it in your own words, one line is enough' }
  const barId = actBarId(a.playerId, seed.domain)
  if (Object.values(farm.slots).some((s) => s.plant?.barId === barId)) return { ok: true, farm, again: true }
  let slot = -1
  for (let i = 0; i < SLOTS; i++) if (!farm.slots[String(i)]) { slot = i; break }
  if (slot < 0) return { ok: false, farm, why: 'No bare slot on the farm' }
  const crop = { family: a.family, form: seed.domain } as Crop
  const r = tillAndPlant(farm, slot, barId, a.line, a.now, a.today, crop)
  return r.ok ? { ok: true, farm: r.farm, crop, slot } : { ok: false, farm, why: r.why }
}
