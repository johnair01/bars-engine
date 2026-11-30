import 'server-only'

/**
 * A marked gift grows a crop on the giver's own farm (H-till-mana, H-marks). The mark, not the player, tills the slot,
 * so the player's mana is untouched, and the gift mark sits on the crop. The crop's family and form come from the
 * player's saved seed packet when there is one; a player with no packet gets the generic pod.
 */
import { updatePlayerFarm } from '@/lib/between/farm-store'
import { plantByMark, markShipped, ripenByMark } from '@/lib/between/farm'
import { cropOf } from './seed-packet'
import { getPacket } from './packet-server'
import { offerFirstHarvest } from './quest-state-server'

const giftBar = (ref: string) => `gift-${ref}`
const today = () => new Date().toISOString().slice(0, 10)

export async function growGiftCrop(m: { playerId: string; word: string; ref: string }): Promise<{ planted: boolean; why?: string }> {
  const rec = await getPacket(m.playerId)
  const crop = rec ? cropOf(rec.packet) : undefined
  const now = new Date().toISOString()
  let why: string | undefined
  const farm = await updatePlayerFarm(m.playerId, f => {
    const r = plantByMark(f, { ref: m.ref, barId: giftBar(m.ref), line: m.word, crop, now, today: today() })
    why = r.why
    return r.ok ? r.farm : null
  })
  return farm && !why ? { planted: true } : { planted: false, why: why ?? 'No farm for that player' }
}

/** The book shipped: the same gift's crop gets its second mark. `giftRef` is the gift's reference; `ref` is the shipping's. */
export async function markGiftShipped(m: { playerId: string; giftRef: string; ref: string }): Promise<{ marked: boolean; why?: string }> {
  let why: string | undefined
  const farm = await updatePlayerFarm(m.playerId, f => {
    const r = markShipped(f, { barId: giftBar(m.giftRef), ref: m.ref, today: today() })
    why = r.why
    return r.ok ? r.farm : null
  })
  return farm && !why ? { marked: true } : { marked: false, why: why ?? 'No farm for that player' }
}

/** His mark ripens the gift's crop at once. `giftRef` is the gift's reference; `ref` is this mark's. */
export async function ripenGiftCrop(m: { playerId: string; giftRef: string; ref: string }): Promise<{ ripened: boolean; why?: string }> {
  let why: string | undefined
  const farm = await updatePlayerFarm(m.playerId, f => {
    const r = ripenByMark(f, { barId: giftBar(m.giftRef), ref: m.ref, today: today() })
    why = r.why
    return r.ok ? r.farm : null
  })
  return farm && !why ? { ripened: true } : { ripened: false, why: why ?? 'No farm for that player' }
}

/**
 * His mark, whole (ruled by Wendell on fh-triggers-look-1, A, 2026-11-29: "Your mark ripens the crop and offers the quest").
 * The mark plants the gift's crop, ripens it, and the Diplomat Elder offers "the first harvest". Every step is safe to
 * repeat: the same mark twice plants once, ripens once and offers once, so a mark that failed part-way retries cleanly.
 * The Elder's line is ELDER_OFFER_LINE in quest-state.ts (his pick, ffl-elder-words-2 C).
 */
export async function markGift(m: { playerId: string; word: string; ref: string }): Promise<{ planted: boolean; ripened: boolean; offered: boolean; why?: string }> {
  const planted = await growGiftCrop(m)
  if (!planted.planted) return { planted: false, ripened: false, offered: false, why: planted.why }
  const ripe = await ripenGiftCrop({ playerId: m.playerId, giftRef: m.ref, ref: `ripe-${m.ref}` })
  if (!ripe.ripened) return { planted: true, ripened: false, offered: false, why: ripe.why }
  // A refusal here means the quest is already begun (a second gift never reopens it); that is the right answer, not a failure.
  const quest = await offerFirstHarvest(m.playerId, m.ref)
  return { planted: true, ripened: true, offered: quest.ok, ...(quest.ok ? {} : { why: quest.why }) }
}
