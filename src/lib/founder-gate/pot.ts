/**
 * The common pot (hole H-pot; board ffl-places-pot-1, Wendell answered A on 2026-11-29: the common pot gets built first).
 * The player carries the first harvest to the hall and it goes into the pot every player shares. The pot holds the
 * crop's family and form and the day, and nothing that names the player: no id, no payment word, no line.
 * It is a record, not a count of money. The shared count of books and dollars still moves only on his mark (A8).
 * Pure: `carry` takes the farm and the quest and returns new ones, like farm.ts and quest-state.ts.
 */
import { pick, type Farm, type Harvest } from '@/lib/between/farm'
import type { Crop } from '@/lib/between/crops'
import { CROP_FAMILY, CHANNELS } from '@/lib/between/crops'
import { meet, FIRST_HARVEST, type QuestRecord } from './quest-state'

export const POT_KEY = `pot-${FIRST_HARVEST}`
export type PotItem = { crop: Crop | null; on: string }
export type PotView = { total: number; items: PotItem[]; byFamily: Record<string, number> }
export type CarryResult = { ok: boolean; why?: string; farm: Farm; quest: QuestRecord; item?: PotItem }

const giftBar = (ref: string) => `gift-${ref}`
const isChannel = (c: unknown): c is Crop['family'] => CHANNELS.includes(c as Crop['family'])

/** What the pot keeps of a harvest. */
export const itemOf = (h: Pick<Harvest, 'crop'>, on: string): PotItem => ({ crop: h.crop ?? null, on })

/** Read whatever a row holds into a pot item, or null when it is not one. */
export function asPotItem(raw: unknown): PotItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as { crop?: { family?: unknown; form?: unknown } | null; on?: unknown }
  if (typeof r.on !== 'string') return null
  const c = r.crop
  const crop = c && isChannel(c.family) && typeof c.form === 'string' ? ({ family: c.family, form: c.form } as Crop) : null
  return { crop, on: r.on }
}

/** The pot as every player sees it. Newest last; the family counts are the shelf of what has been given. */
export function viewPot(items: ReadonlyArray<PotItem>): PotView {
  const byFamily: Record<string, number> = {}
  for (const i of items) if (i.crop) byFamily[CROP_FAMILY[i.crop.family].name] = (byFamily[CROP_FAMILY[i.crop.family].name] ?? 0) + 1
  return { total: items.length, items: [...items].sort((a, b) => a.on.localeCompare(b.on)), byFamily }
}

/** The slot that holds the ripe crop his gift mark planted, or -1. */
export function giftSlot(farm: Farm, giftRef: string | null): number {
  if (!giftRef) return -1
  for (const [i, s] of Object.entries(farm.slots)) if (s.plant?.barId === giftBar(giftRef) && s.plant.ripe) return Number(i)
  return -1
}

/**
 * The player's tap: carry the held harvest to the pot. Picks the ripe gift crop, puts it in the pot and completes the
 * quest. A refused act changes nothing. "Met" means the harvest is in the pot; it does not claim the player helped.
 */
export function carry(farm: Farm, quest: QuestRecord, today: string): CarryResult {
  if (quest.state !== 'held') return { ok: false, why: `a harvest is carried from a held quest, and this one is ${quest.state}`, farm, quest }
  const i = giftSlot(farm, quest.giftRef)
  if (i < 0) return { ok: false, why: 'the ripe crop is not on the farm', farm, quest }
  const p = pick(farm, i, today)
  if (!p.ok || !p.harvest) return { ok: false, why: p.why ?? 'the crop could not be picked', farm, quest }
  const m = meet(quest, { on: today })
  if (!m.ok) return { ok: false, why: m.why, farm, quest }
  return { ok: true, farm: p.farm, quest: m.record, item: itemOf(p.harvest, today) }
}
