/** Narrow owner-only bridge from Council OAuth to an ordinary disposable browser player. */
import type { Principal } from '@/lib/mcp/council-route-core-a'
import { boardOwnerId } from '@/lib/board/owner'
import { WA_ADMIN_API_TOKEN, WA_ADMIN_API_URL } from '@/lib/wa/config'
import { isTestAccountEmail } from '@/lib/wa/test-accounts'
import { createDisposableTestPlayer, deleteDisposableTestPlayer } from '@/lib/wa/test-account-checkout'

export const TEST_PLAYER_CHECKOUT_TOOL = {
  name: 'checkout_test_player',
  title: 'Check out a disposable test player',
  description: 'Create one fresh wa-test account for actual browser play. Only the full-scope Board owner OAuth grant may call this. Open the returned one-use sign-in link in a fresh browser, then prove the player identity in that session before claiming play. The link expires in five minutes; do not post it to a Board record.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
}

export const TEST_PLAYER_RELEASE_TOOL = {
  name: 'release_test_player',
  title: 'Release a disposable test player',
  description: 'Delete only the specified wa-test account after play evidence is saved. Owner OAuth only. If game rows still reference it, refuse and retain the actor for deliberate cleanup.',
  inputSchema: { type: 'object', properties: { email: { type: 'string' } }, required: ['email'], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
}

export function mayCheckoutTestPlayer(who: Principal): boolean {
  const owner = boardOwnerId()
  return !!owner && who.via === 'oauth' && who.scope === 'council' && who.access === 'admin' && who.playerId === owner
}

export async function checkoutTestPlayer(who: Principal) {
  if (!mayCheckoutTestPlayer(who)) return { ok: false as const, error: 'Only the Board owner OAuth grant may check out a test player.' }
  if (!WA_ADMIN_API_TOKEN) return { ok: false as const, error: 'WA test account sign-in is not configured.' }
  const { email, playerId, signInUrl } = await createDisposableTestPlayer(WA_ADMIN_API_URL)
  return { ok: true as const, email, playerId, signInUrl, expiresInSeconds: 300 }
}

export async function releaseTestPlayer(who: Principal, email: string) {
  if (!mayCheckoutTestPlayer(who)) return { ok: false as const, error: 'Only the Board owner OAuth grant may release a test player.' }
  if (!isTestAccountEmail(email)) return { ok: false as const, error: 'Only a wa-test account can be released.' }
  try {
    const result = await deleteDisposableTestPlayer(email)
    return { ok: result === 'deleted', email, result }
  } catch {
    return { ok: false as const, email, error: 'Test player owns rows the release route cannot remove; retain the actor for deliberate cleanup.' }
  }
}
