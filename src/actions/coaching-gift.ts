'use server'

/**
 * Coaching gift card, the in-game way (Stripe lane; Gumroad sells it outside the
 * game). Until a Stripe checkout is wired, giving runs as practice: the giver
 * walks the whole flow, no money moves, and the code is marked "practice".
 */

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { getCurrentPlayer } from '@/lib/auth'
import { mintRedemptionCode, redeemCode } from '@/lib/entitlements/service'
import {
  COACHING_GIFT_SKU,
  inGameGiftMode,
  paidGiftBookingUrl,
  parseGiftInput,
  readGiftMetadata,
  type GiftMetadata,
  type GiftSource,
} from '@/lib/coaching/gift-card'

export type GiveResult =
  | { ok: true; code: string; mode: GiftSource; amountCents: number; toName: string }
  | { ok: false; error: string }

/** The giver's practice checkout: mint one gift code carrying the note. */
export async function giveCoachingGift(input: {
  amount: string
  toName: string
  note: string
}): Promise<GiveResult> {
  const player = await getCurrentPlayer()
  if (!player) return { ok: false, error: 'Sign in to give a session.' }

  const parsed = parseGiftInput(input)
  if (!parsed.ok) return parsed

  const mode = inGameGiftMode()
  // Only practice gifts can be minted here; a paid gift is minted by the Stripe
  // webhook once it exists, never by a form.
  if (mode !== 'practice') return { ok: false, error: 'Paid gifts are not open yet.' }

  const metadata: GiftMetadata = {
    kind: 'coaching-gift',
    amountCents: parsed.amountCents,
    fromPlayerId: player.id,
    fromName: player.name,
    toName: parsed.toName,
    note: parsed.note,
  }
  const rc = await mintRedemptionCode({
    sku: COACHING_GIFT_SKU,
    source: 'practice',
    metadata: JSON.stringify(metadata),
  })
  return { ok: true, code: rc.code, mode, amountCents: parsed.amountCents, toName: parsed.toName }
}

export type GiftView =
  | {
      ok: true
      code: string
      source: GiftSource
      status: 'unredeemed' | 'redeemed_by_you' | 'redeemed_by_other' | 'void'
      gift: Pick<GiftMetadata, 'amountCents' | 'fromName' | 'toName' | 'note'>
      giverIsYou: boolean
      /** Only for a paid gift its holder has claimed. */
      bookingUrl: string | null
    }
  | { ok: false; error: string }

async function viewGift(rawCode: string, playerId: string | null): Promise<GiftView> {
  const code = rawCode.trim().toUpperCase()
  const rc = await db.redemptionCode.findUnique({ where: { code } })
  const meta = rc && rc.sku === COACHING_GIFT_SKU ? readGiftMetadata(rc.metadata) : null
  if (!rc || !meta) return { ok: false, error: 'We could not find a gift with that code.' }

  const source: GiftSource = rc.source === 'stripe' ? 'stripe' : 'practice'
  const status =
    rc.status === 'void'
      ? 'void'
      : rc.status === 'redeemed'
        ? rc.redeemedByPlayerId && rc.redeemedByPlayerId === playerId
          ? 'redeemed_by_you'
          : 'redeemed_by_other'
        : 'unredeemed'

  return {
    ok: true,
    code: rc.code,
    source,
    status,
    gift: { amountCents: meta.amountCents, fromName: meta.fromName, toName: meta.toName, note: meta.note },
    giverIsYou: playerId != null && meta.fromPlayerId === playerId,
    bookingUrl: status === 'redeemed_by_you' && source === 'stripe' ? paidGiftBookingUrl() : null,
  }
}

/** What the person opening a gift link sees. */
export async function openCoachingGift(rawCode: string): Promise<GiftView> {
  const player = await getCurrentPlayer()
  return viewGift(rawCode, player?.id ?? null)
}

/** The recipient claims the gift; it becomes theirs and no one else's. */
export async function claimCoachingGift(rawCode: string): Promise<GiftView> {
  const player = await getCurrentPlayer()
  if (!player) return { ok: false, error: 'Sign in to open your gift.' }

  const before = await viewGift(rawCode, player.id)
  if (!before.ok) return before
  if (before.giverIsYou) {
    return { ok: false, error: 'This is a gift you gave. Send the link to the person it is for.' }
  }

  const r = await redeemCode(rawCode, player.id)
  if (!r.ok) {
    const messages: Record<string, string> = {
      not_found: 'We could not find a gift with that code.',
      expired: 'This gift link is no longer open.',
      void: 'This gift was cancelled.',
      claimed_by_other: 'Someone else has already opened this gift.',
    }
    return { ok: false, error: messages[r.reason] ?? 'This gift could not be opened.' }
  }
  revalidatePath('/coaching/gift/open')
  return viewGift(rawCode, player.id)
}
