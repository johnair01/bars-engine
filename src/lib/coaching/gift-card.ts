/**
 * Coaching gift card: one 90-minute session with Wendell, paid for by one player
 * and given to another. Wendell, 2026-12-08: Stripe is the way players buy it
 * inside the game; Gumroad sells it to people outside the game.
 *
 * The in-game flow runs in "practice" mode until a Stripe checkout is wired:
 * the giver walks the whole gift, no money moves, and the code it mints is
 * marked source "practice" so it can never open the real booking link.
 *
 * The gift rides on the redemption codes the Gumroad webhook already mints
 * (RedemptionCode, sku `coaching-gift`), so redeeming one is the same act as
 * redeeming a book code. The giver's note lives in the code's metadata.
 */

export const COACHING_GIFT_SKU = 'coaching-gift'

/**
 * Prices are Wendell's (money is reserved to him in council/faces.yaml). These
 * are the draft positions from the gift card doc of 2026-12-08, waiting on his
 * ruling on the board row `coaching-gift-price`.
 */
export const GIFT_MIN_CENTS = 1000
export const GIFT_SUGGESTED_CENTS = 7500
export const GIFT_MAX_CENTS = 100000

/** The other prices of a session, shown beside the amount for reference. */
export const SESSION_TIERS_CENTS = [7500, 15000, 25000] as const

export const NOTE_MAX = 500
export const NAME_MAX = 80

/** How the gift was paid for. Only "stripe" opens the real booking link. */
export type GiftSource = 'practice' | 'stripe'

export interface GiftMetadata {
  kind: 'coaching-gift'
  amountCents: number
  fromPlayerId: string
  fromName: string
  toName: string
  note: string
}

export type ParsedGift =
  | { ok: true; amountCents: number; toName: string; note: string }
  | { ok: false; error: string }

/** Read a dollar amount a person typed ("75", "$75", "75.50") as cents. */
export function parseDollarsToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/^\$/, '').replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  return Math.round(Number(cleaned) * 100)
}

export function formatCents(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`
}

/** Check what the giver typed. Every message is a whole sentence a player reads. */
export function parseGiftInput(input: { amount: string; toName: string; note: string }): ParsedGift {
  const amountCents = parseDollarsToCents(input.amount)
  if (amountCents == null) {
    return { ok: false, error: 'Type the amount in dollars, like 75.' }
  }
  if (amountCents < GIFT_MIN_CENTS) {
    return { ok: false, error: `The smallest gift is ${formatCents(GIFT_MIN_CENTS)}.` }
  }
  if (amountCents > GIFT_MAX_CENTS) {
    return { ok: false, error: `The largest gift is ${formatCents(GIFT_MAX_CENTS)}.` }
  }
  const toName = input.toName.trim()
  if (!toName) return { ok: false, error: 'Write the name of the person you are giving it to.' }
  if (toName.length > NAME_MAX) {
    return { ok: false, error: `Keep their name under ${NAME_MAX} characters.` }
  }
  const note = input.note.trim()
  if (note.length > NOTE_MAX) {
    return { ok: false, error: `Keep the note under ${NOTE_MAX} characters.` }
  }
  return { ok: true, amountCents, toName, note }
}

/** Read a code's metadata back, or null when it is not a coaching gift. */
export function readGiftMetadata(raw: string | null | undefined): GiftMetadata | null {
  if (!raw) return null
  try {
    const m = JSON.parse(raw) as Partial<GiftMetadata>
    if (m.kind !== 'coaching-gift' || typeof m.amountCents !== 'number') return null
    return {
      kind: 'coaching-gift',
      amountCents: m.amountCents,
      fromPlayerId: String(m.fromPlayerId ?? ''),
      fromName: String(m.fromName ?? ''),
      toName: String(m.toName ?? ''),
      note: String(m.note ?? ''),
    }
  } catch {
    return null
  }
}

/**
 * The private booking link a paid gift opens. It lives in a server env var so
 * the secret Calendly type never reaches the page source; a practice gift never
 * reads it.
 */
export function paidGiftBookingUrl(): string | null {
  const url = process.env.COACHING_GIFT_BOOKING_URL?.trim()
  return url && url.startsWith('https://') ? url : null
}

/** "stripe" once a checkout is wired; until then every in-game gift is practice. */
export function inGameGiftMode(): GiftSource {
  return 'practice'
}
