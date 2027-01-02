/**
 * Throwaway accounts for automated WorkAdventure tests (Wendell, 2026-11-25: "I need a way for you to create and
 * delete test accounts so we can automate this kind of testing").
 *
 * Every test account has an email `wa-test-<hex>@test.invalid`. `.invalid` can never be a real mailbox (RFC 2606),
 * and the delete route refuses any other address, so it cannot touch a real player.
 */
import { randomBytes } from 'node:crypto'

export const TEST_EMAIL_PREFIX = 'wa-test-'
export const TEST_EMAIL_DOMAIN = '@test.invalid'

export function isTestAccountEmail(email: string): boolean {
  const value = email.trim().toLowerCase()
  return /^wa-test-[a-f0-9]+@test\.invalid$/.test(value)
}

export type NewTestAccount = { tag: string; email: string; password: string; name: string; inviteToken: string }

export function newTestAccount(): NewTestAccount {
  const tag = randomBytes(6).toString('hex')
  return {
    tag,
    email: `${TEST_EMAIL_PREFIX}${tag}${TEST_EMAIL_DOMAIN}`,
    password: randomBytes(12).toString('base64url'),
    name: `WA Test ${tag.slice(0, 4)}`,
    inviteToken: `${TEST_EMAIL_PREFIX}${tag}`,
  }
}

/** A wa-test account with a chosen email and player name: a named worker's (src/lib/wa/worker-accounts.ts). */
export function namedTestAccount(email: string, name: string): NewTestAccount {
  if (!isTestAccountEmail(email)) throw new Error(`not a ${TEST_EMAIL_PREFIX}<hex>${TEST_EMAIL_DOMAIN} email`)
  const tag = email.slice(TEST_EMAIL_PREFIX.length, -TEST_EMAIL_DOMAIN.length)
  return { tag, email, password: randomBytes(12).toString('base64url'), name, inviteToken: `${TEST_EMAIL_PREFIX}${tag}` }
}

/** Match only the original synthetic player/invite, never a lookalike account or another player. */
export function generatedTestPlayerBinding(email: string, playerId: string) {
  return {
    id: playerId,
    creatorType: 'human',
    contactType: 'email',
    contactValue: email,
    invite: {
      is: {
        token: email.slice(0, -TEST_EMAIL_DOMAIN.length),
        status: 'used',
        uses: 1,
        maxUses: 1,
        preassignedRoleKey: null,
        forgerId: null,
      },
    },
  }
}
