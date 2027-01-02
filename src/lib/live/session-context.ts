/**
 * Live session context (ticket cmxnrpbp1016nkv9nsiehpz6i, part 1 of 4 of cmxnnfphz00oekv9nhdoipfdv).
 * What a live environment may know about who is looking at it, derived on the server from the session cookie and
 * independent of any composition.json. The page is sandboxed and holds no credential; it asks the wrapper, the wrapper
 * asks /api/worldsmith/session, and this module decides.
 *
 *   visitor                 no session
 *   signed-in-no-character  a session, but no archetype, nation or avatar chosen yet
 *   character               a session with a character
 *   admin                   a session holding the admin role (read from the player's roles on the server only)
 *
 * The payload carries render-safe identity, a minimal character descriptor and per-environment grants. It never
 * carries email, password hash, session ids, BAR or playbook answers, or the raw avatar config.
 */
import { capabilityOf, envError, type Who } from '@/lib/live/worldsmith'

export type SessionState = 'visitor' | 'signed-in-no-character' | 'character' | 'admin'

/** The slice of a player row this module reads. A caller passes the row; nothing else is read from it. */
export type SessionPlayer = {
  id: string
  name: string
  pronouns?: string | null
  avatarSpritePath?: string | null
  avatarConfig?: string | null
  nation?: { name: string; element?: string | null } | null
  archetype?: { name: string } | null
  roles?: { role: { key: string } }[]
}

export type Grants = {
  walk: true
  /** save one draft beside the canon (guest scope) */
  saveDraft: boolean
  /** publish a composition revision */
  publish: boolean
  rollback: boolean
  readDrafts: boolean
  /** publish a captured picture to the Council. One scoped permission: this environment only, no other infrastructure. */
  capturePicture: { scope: string } | null
  /** direct writes from the page to live files or the store; always refused */
  directWrite: false
}

export type SessionContext = {
  ok: true
  state: SessionState
  environment: string
  identity: { id: string; name: string; pronouns: string | null } | null
  character: { archetype: string | null; nation: string | null; element: string | null; sprite: string | null } | null
  grants: Grants
}

export const isAdmin = (p: SessionPlayer | null): boolean => !!p?.roles?.some(r => r.role.key === 'admin')
const hasCharacter = (p: SessionPlayer) => !!(p.archetype || p.nation || p.avatarSpritePath || (p.avatarConfig && p.avatarConfig.trim() && p.avatarConfig.trim() !== '{}'))

export function stateOf(p: SessionPlayer | null): SessionState {
  if (!p) return 'visitor'
  if (isAdmin(p)) return 'admin'
  return hasCharacter(p) ? 'character' : 'signed-in-no-character'
}

export function grantsFor(state: SessionState, env: string): Grants {
  const who: Who = state === 'visitor' ? null : { id: 'x', name: 'x', admin: state === 'admin' }
  const cap = capabilityOf(who)
  return {
    walk: true,
    saveDraft: cap === 'guest' || cap === 'owner',
    publish: cap === 'owner',
    rollback: cap === 'owner',
    readDrafts: cap === 'owner',
    capturePicture: state === 'character' || state === 'admin' ? { scope: env } : null,
    directWrite: false,
  }
}

export function sessionContext(p: SessionPlayer | null, env: string): SessionContext | { ok: false; error: string } {
  const bad = envError(env)
  if (bad) return { ok: false, error: bad }
  const state = stateOf(p)
  return {
    ok: true, state, environment: env,
    identity: p ? { id: p.id, name: p.name, pronouns: p.pronouns ?? null } : null,
    character: p && (state === 'character' || state === 'admin') && hasCharacter(p)
      ? { archetype: p.archetype?.name ?? null, nation: p.nation?.name ?? null, element: p.nation?.element ?? null, sprite: p.avatarSpritePath ?? null }
      : null,
    grants: grantsFor(state, env),
  }
}

/** Whether a requested operation is allowed. Unknown operations and direct writes are refused. */
export function allows(ctx: Pick<SessionContext, 'grants'>, op: string): boolean {
  switch (op) {
    case 'walk': return true
    case 'draft': return ctx.grants.saveDraft
    case 'publish': return ctx.grants.publish
    case 'rollback': return ctx.grants.rollback
    case 'read-drafts': return ctx.grants.readDrafts
    case 'capture-picture': return ctx.grants.capturePicture !== null
    default: return false
  }
}
