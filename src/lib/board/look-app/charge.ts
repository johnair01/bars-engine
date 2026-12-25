/**
 * @file The charge card's contract: what it offers and what a press on it saves.
 * @description Wendell, 2026-12-25: "The card for how did it land needs to get redesigned so it can take multiple
 * charges and use the slider interface. This is the capture charge card and pops up for vibeulon reasons and to text
 * satisfaction. It should have a different contact". So it offers none of the card moves, lanes or campaigns: one
 * slider from 0 to 5 for each feeling, as many as he moves, and words only if he wants them. No slider starts filled
 * (charge-first contract v0.2: no prefill presented as the player's answer). Pure.
 */
import contract from '../../cultivation/contract/bar-cultivation.json'
import { ELEMENT_TOKENS } from '../../ui/card-tokens'

export type Side = 'satisfied' | 'dissatisfied'
export interface ChargeFeeling { name: string; side: Side; color: string }
export interface Charged { feeling: string; strength: number }
export interface ChargeView { feelings: ChargeFeeling[]; mine: string }

export const FEELINGS: readonly ChargeFeeling[] = (['satisfied', 'dissatisfied'] as const).flatMap((side) =>
  contract.elements.map((e) => ({ name: e[side].name, side, color: ELEMENT_TOKENS[e.element as keyof typeof ELEMENT_TOKENS].gem })))

/** A row is a charge card when it names the kind, or is a closing read posted before the kind existed. */
export const isChargeRow = (row: unknown) => {
  const r = row as { cardKind?: unknown; closingRead?: unknown } | null | undefined
  return !!r && (r.cardKind === 'charge' || !!r.closingRead)
}

/** The charge card's own part of a view. `mine` is the agent's read, shown as words and never put on a slider. */
export function chargeView(row: unknown): ChargeView {
  const options = (row as { options?: { label?: unknown }[] } | null)?.options
  const mine = Array.isArray(options) ? options.map((o) => String(o?.label ?? '')).find((l) => l.startsWith('My read: ')) : ''
  return { feelings: [...FEELINGS], mine: mine ?? '' }
}

/** The answer one press saves, or the sentence that refuses it. No charges means nothing moved. */
export function chargeBody(raw: { charges?: unknown; own_words?: unknown }, via: string, now: Date):
  { body: Record<string, unknown> } | { error: string } {
  if (!Array.isArray(raw.charges)) return { error: 'A charge card sends its charges as a list' }
  const charges: Charged[] = []
  for (const c of raw.charges as { feeling?: unknown; strength?: unknown }[]) {
    const f = FEELINGS.find((x) => x.name === c?.feeling), n = c?.strength
    if (!f) return { error: `${String(c?.feeling)} is not one of the ten feelings` }
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 5) return { error: `${f.name} takes a strength from 1 to 5` }
    if (charges.some((x) => x.feeling === f.name)) return { error: `${f.name} is named twice` }
    charges.push({ feeling: f.name, strength: n })
  }
  const words = typeof raw.own_words === 'string' ? raw.own_words.trim().slice(0, 2000) : ''
  const said = charges.length ? charges.map((c) => `${c.feeling} ${c.strength}`).join(', ') : 'Nothing moved'
  // The words go in `note` too; `steer` is what the record reads, so the charges lead it.
  return { body: { choice: '', steer: words ? `${said}. In his own words: ${words}` : `${said}.`, cardMove: 'charge', charges,
    ...(words ? { note: words } : {}), savedAt: now.toISOString(), via } }
}
