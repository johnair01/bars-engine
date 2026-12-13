/**
 * @file Rhizomia account door (ticket cmxkugylb03rv2oeh37alxydl), behind a flag.
 * @description A member signs up with an ordinary bars-engine account. Consent and the grant attach to that account's
 * player id. There is no invite page, no separate consent route and no signing key: the caller (a route, later) hands in
 * the principal the existing sign-in flow already proved, and this module decides what that principal may do.
 * Pure over the injected Store; reads flags from an injected env, never from tool arguments.
 * Spec: store records/rhizomia-scoped-mcp-access-002-account-door-spec.
 */
import { MEMBER_TOOLS, STEWARD_TOOLS, callGranted, createGrant, revokeGrant, type Args, type Grant, type Result, type Store } from './index'

export type Principal = { playerId: string }
export type Env = Record<string, string | undefined>
export const DEFAULT_QUOTA = { callsPerDay: 200, bytesTotal: 1_000_000, spendUnits: 0 }
export const GRANT_DAYS = 30

const list = (v?: string) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean)

/** Flag state. Off unless RHIZOMIA_ACCOUNT_DOOR=1. Pilot players are named by id; empty list means nobody. */
export function doorConfig(env: Env) {
  return { on: env.RHIZOMIA_ACCOUNT_DOOR === '1', members: list(env.RHIZOMIA_PILOT_MEMBERS), stewards: list(env.RHIZOMIA_PILOT_STEWARDS), workspaceId: env.RHIZOMIA_PILOT_WORKSPACE ?? '' }
}

/** What the consent screen shows and the member accepts: tools, quotas, workspace and expiry, as one digest. */
export function consentText(role: 'member' | 'steward', workspaceId: string) {
  const tools = role === 'steward' ? [...MEMBER_TOOLS, ...STEWARD_TOOLS] : [...MEMBER_TOOLS]
  return { workspaceId, role, tools, quota: DEFAULT_QUOTA, days: GRANT_DAYS, digest: `${workspaceId}|${role}|${tools.join(',')}|${DEFAULT_QUOTA.callsPerDay}/${DEFAULT_QUOTA.bytesTotal}/${DEFAULT_QUOTA.spendUnits}|${GRANT_DAYS}` }
}

export const liveGrantFor = (store: Store, playerId: string, now: number): Grant | undefined =>
  [...store.grants.values()].find((g) => g.memberId === playerId && (g.revokedAt === undefined || g.revokedAt > now) && g.expiresAt > now)

/** Join: the signed-in account accepts the exact consent digest. Refused when the flag is off, the account is not a pilot
 *  account, the digest differs, or the account already holds a live grant. Role comes from the pilot list, never the request. */
export function joinWithAccount(store: Store, p: Principal | null, acceptedDigest: string, env: Env, now: number): { grant: Grant } | { error: string } {
  const c = doorConfig(env)
  if (!c.on) return { error: 'door_off' }
  if (!p?.playerId) return { error: 'sign_in_required' }
  if (!c.workspaceId) return { error: 'no_pilot_workspace' }
  const role = c.stewards.includes(p.playerId) ? 'steward' : c.members.includes(p.playerId) ? 'member' : null
  if (!role) return { error: 'not_in_pilot' }
  if (liveGrantFor(store, p.playerId, now)) return { error: 'already_joined' }
  const t = consentText(role, c.workspaceId)
  if (acceptedDigest !== t.digest) return { error: 'consent_mismatch' }
  const grant = createGrant(store, { memberId: p.playerId, workspaceId: c.workspaceId, role, tools: t.tools, quota: t.quota, expiresAt: now + GRANT_DAYS * 86400, consentedAt: now }, now)
  return { grant }
}

/** A tool call from a signed-in account. Standing is re-checked on every call: flag, pilot list, then the grant guard. */
export function callAsAccount(store: Store, p: Principal | null, env: Env, now: number, tool: string, args: Args = {}): Result {
  const c = doorConfig(env)
  if (!c.on) return { ok: false, error: 'door_off' }
  if (!p?.playerId) return { ok: false, error: 'sign_in_required' }
  if (![...c.members, ...c.stewards].includes(p.playerId)) return { ok: false, error: 'not_in_pilot' }
  const g = liveGrantFor(store, p.playerId, now)
  if (!g) return { ok: false, error: 'not_joined' }
  return callGranted(store, g, now, tool, args)
}

/** Leave: revokes the account's grant. Items are removed by the delete_mine tool. */
export function leave(store: Store, p: Principal | null, now: number): { ok: boolean } {
  const g = p ? liveGrantFor(store, p.playerId, now) : undefined
  if (g) revokeGrant(store, g.id, now)
  return { ok: !!g }
}
