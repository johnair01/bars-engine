/**
 * Live page handshake (ticket cmxnrpc5z016qkv9ndinvzp3c, part 2 of 4 of cmxnnfphz00oekv9nhdoipfdv).
 * Pure helpers for the wrapper: which invitations a visitor sees and where Sign In and Create Character send them back to.
 * The return target is always the wrapper page of the same environment, never a value the live page supplies.
 */
import { isSafeAppPath } from '@/lib/safe-return-to'
import type { SessionContext } from '@/lib/live/session-context'

/** Same shape as the server's environment id check. This module runs in the browser, so it cannot import the server-only
 * worldsmith module (node:fs); the server has already refused reserved ids before it answers a session. */
const ENV_ID = /^[a-z0-9][a-z0-9-]{2,47}$/

/** A same-site path with no backslash, control character or protocol-relative start. */
export function isSafeReturn(path: unknown): path is string {
  return typeof path === 'string' && path.length < 512 && isSafeAppPath(path) && !/[\\\u0000-\u001f]/.test(path)
}

/** The wrapper path for an environment, or null when the environment id is not valid. */
export function envReturnPath(env: string): string | null {
  return ENV_ID.test(env) ? `/worldsmith/${env}` : null
}

export function signInHref(returnTo: string): string {
  return `/login?returnTo=${encodeURIComponent(returnTo)}`
}

export function createCharacterHref(returnTo: string): string {
  return `/character-creator?returnTo=${encodeURIComponent(returnTo)}`
}

export type Invitation = { kind: 'sign-in'; label: string; href: string } | { kind: 'create-character'; label: string; href: string }

/** Invitations for the current state. A visitor gets both; a signed-in player with no character gets Create Character. */
export function invitationsFor(ctx: Pick<SessionContext, 'state' | 'environment'> | null): Invitation[] {
  if (!ctx) return []
  const back = envReturnPath(ctx.environment)
  if (!back) return []
  if (ctx.state === 'visitor') {
    return [
      { kind: 'sign-in', label: 'Sign in', href: signInHref(back) },
      { kind: 'create-character', label: 'Create a character', href: createCharacterHref(back) },
    ]
  }
  if (ctx.state === 'signed-in-no-character') return [{ kind: 'create-character', label: 'Create your character', href: createCharacterHref(back) }]
  return []
}

/** Where /character-creator sends someone who is not signed in: login, which returns to the creator with its own return target kept. */
export function creatorLoginHref(returnTo: string | null): string {
  const here = returnTo && isSafeReturn(returnTo) ? `/character-creator?returnTo=${encodeURIComponent(returnTo)}` : '/character-creator'
  return signInHref(here)
}
