import 'server-only'

import { redirect } from 'next/navigation'
import { getCurrentPlayer } from '@/lib/auth'

/**
 * The party pages (/goodbye-party, /valkyrie-party, /valkyrie-party/altar) are private:
 * Wendell asked on 2026-12-07 that they ask for a sign-in before they show anything.
 * A signed-out visitor goes to the site's login and comes back here afterwards.
 */
export async function requireSignedInForPartyPage(returnTo: string) {
  const player = await getCurrentPlayer()
  if (!player) redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`)
  return player
}

/**
 * The same rule for the party data routes under /api/party, so the page gate cannot be
 * skipped by calling the data directly. Returns a 401 response for a signed-out caller,
 * or null when the caller is signed in.
 */
export async function partyApiSignInRequired(): Promise<Response | null> {
  const player = await getCurrentPlayer()
  if (player) return null
  return Response.json({ ok: false, error: 'Sign in to open this party.' }, { status: 401 })
}
