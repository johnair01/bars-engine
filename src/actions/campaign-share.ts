'use server'

/** The campaign home's Share and Take back. The rules are in src/lib/campaign/shared-words.ts. */
import { revalidatePath } from 'next/cache'
import { getCurrentPlayer } from '@/lib/auth'
import { db } from '@/lib/db'
import { shareWords, unshareWords } from '@/lib/campaign/shared-words'

const SIGN_IN = { error: 'Sign in first.' }
const home = (slug: string) => `/campaign/${encodeURIComponent(slug)}/home`

export async function shareWithCampaign(input: { slug: string; words: string; barId?: string }): Promise<{ ok: true } | { error: string }> {
  const player = await getCurrentPlayer()
  if (!player) return SIGN_IN
  const r = await shareWords(db, player.id, { slug: String(input.slug ?? ''), words: String(input.words ?? ''), barId: input.barId ? String(input.barId) : undefined })
  if ('error' in r) return r
  revalidatePath(home(input.slug))
  return { ok: true }
}

export async function takeBackFromCampaign(input: { slug: string; shareId: string }): Promise<{ ok: true } | { error: string }> {
  const player = await getCurrentPlayer()
  if (!player) return SIGN_IN
  const r = await unshareWords(db, player.id, String(input.shareId ?? ''))
  if ('ok' in r) revalidatePath(home(input.slug))
  return r
}
