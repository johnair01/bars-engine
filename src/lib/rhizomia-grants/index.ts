/**
 * @file Rhizomia scoped contributor grants (pilot kernel, ticket cmxi72klk02cc2oehcppgw5sf).
 * @description A per-member, per-workspace grant model for MCP contributors, kept apart from the council token and the
 * admin-only OAuth grant in src/lib/mcp-oauth. Pure functions over an injected store: no database, no route, no live
 * grant. Spec: store records/rhizomia-scoped-mcp-access-001-spec. Nothing here is wired to /api/mcp.
 *
 * Rules held in code: scope comes only from the grant record, never from tool arguments or content; a BAR is private to
 * its owner until shared on purpose; promotion to the collective is a steward act; credentials are short-lived and
 * checked against the grant's revocation on every call; the audit trail holds metadata, never content or secrets.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/** The only tools a contributor grant can name. No execution, no admin, no board write: those are not in this list. */
export const MEMBER_TOOLS = [
  'bar_create', 'bar_read', 'bar_list', 'bar_update', 'bar_share', 'bar_unshare', 'bar_submit',
  'asset_register', 'scope_inspect', 'audit_mine', 'export_mine', 'delete_mine',
] as const
export const STEWARD_TOOLS = ['bar_promote', 'bar_reject', 'audit_workspace'] as const
export type MemberTool = (typeof MEMBER_TOOLS)[number]
export type StewardTool = (typeof STEWARD_TOOLS)[number]
export type Tool = MemberTool | StewardTool

export const CREDENTIAL_TTL_SECONDS = 15 * 60

export type Quota = { callsPerDay: number; bytesTotal: number; spendUnits: number }
export type Grant = {
  id: string; memberId: string; workspaceId: string; role: 'member' | 'steward'
  tools: Tool[]; quota: Quota; createdAt: number; expiresAt: number; revokedAt?: number
  consentedAt: number // one-time consent record: the member accepted this exact scope
}
export type Visibility = 'private' | 'shared' | 'collective'
export type Item = {
  id: string; workspaceId: string; ownerId: string; kind: 'bar' | 'asset'; body: string
  visibility: Visibility; sharedWith: string[]; submitted: boolean
  provenance: { source: string; license: string; createdBy: string; createdAt: number } | null
}
export type AuditEntry = { at: number; grantId: string; memberId: string; workspaceId: string; tool: string; itemId?: string; decision: 'allow' | 'deny'; reason?: string }

export type Store = {
  grants: Map<string, Grant>
  items: Map<string, Item>
  usage: Map<string, { day: string; calls: number; bytes: number; spend: number }>
  audit: AuditEntry[]
  log: string[] // what a server would write to its log; tests scan it for secrets
}
export const newStore = (): Store => ({ grants: new Map(), items: new Map(), usage: new Map(), audit: [], log: [] })

/* ---------- credentials: short-lived, signed, checked against the grant on every call ---------- */

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const sign = (payload: string, key: string) => createHmac('sha256', key).update(payload).digest()

/** Issue a credential for a grant. It names the grant id and an expiry only; scope is looked up server-side. */
export function issueCredential(grant: Grant, key: string, now: number, audience = 'rhizomia-mcp'): string {
  const body = b64(JSON.stringify({ gid: grant.id, aud: audience, exp: Math.min(now + CREDENTIAL_TTL_SECONDS, grant.expiresAt), jti: randomBytes(8).toString('hex') }))
  return `${body}.${b64(sign(body, key))}`
}

export function verifyCredential(store: Store, token: string, key: string, now: number, audience = 'rhizomia-mcp'): { grant: Grant } | { error: string } {
  const [body, mac] = token.split('.')
  if (!body || !mac) return { error: 'malformed' }
  const want = sign(body, key)
  const got = Buffer.from(mac, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { error: 'bad_signature' }
  let claims: { gid: string; aud: string; exp: number }
  try { claims = JSON.parse(Buffer.from(body, 'base64url').toString()) } catch { return { error: 'malformed' } }
  if (claims.aud !== audience) return { error: 'wrong_audience' }
  if (claims.exp <= now) return { error: 'expired' }
  const grant = store.grants.get(claims.gid)
  if (!grant) return { error: 'unknown_grant' }
  if (grant.revokedAt !== undefined && grant.revokedAt <= now) return { error: 'revoked' }
  if (grant.expiresAt <= now) return { error: 'grant_expired' }
  return { grant }
}

/** Refresh: a new short credential, only while the grant stands (an expired credential cannot refresh; reauthentication is required). */
export function refreshCredential(store: Store, token: string, key: string, now: number): { token: string } | { error: string } {
  const v = verifyCredential(store, token, key, now, 'rhizomia-mcp')
  return 'error' in v ? v : { token: issueCredential(v.grant, key, now) }
}

/* ---------- grants ---------- */

export function createGrant(store: Store, g: Omit<Grant, 'id' | 'createdAt'>, now: number): Grant {
  const allowed = g.role === 'steward' ? [...MEMBER_TOOLS, ...STEWARD_TOOLS] : [...MEMBER_TOOLS]
  const bad = g.tools.filter((t) => !(allowed as readonly string[]).includes(t))
  if (bad.length) throw new Error(`tool not grantable to a ${g.role}: ${bad.join(',')}`)
  if (!g.consentedAt) throw new Error('consent required')
  const grant: Grant = { ...g, id: `g_${randomBytes(6).toString('hex')}`, createdAt: now }
  store.grants.set(grant.id, grant)
  return grant
}
export const revokeGrant = (store: Store, id: string, now: number) => { const g = store.grants.get(id); if (g) g.revokedAt = now }

/* ---------- the guard: every tool call passes through call() ---------- */

const day = (now: number) => new Date(now * 1000).toISOString().slice(0, 10)
const SECRET_RE = /[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g
/** Strip anything shaped like a credential from a log line. */
export const redact = (s: string) => s.replace(SECRET_RE, '[redacted]')

function record(store: Store, grant: Grant, tool: string, decision: 'allow' | 'deny', now: number, itemId?: string, reason?: string) {
  store.audit.push({ at: now, grantId: grant.id, memberId: grant.memberId, workspaceId: grant.workspaceId, tool, itemId, decision, reason })
  store.log.push(redact(`${new Date(now * 1000).toISOString()} ${grant.id} ${tool} ${itemId ?? '-'} ${decision}${reason ? ' ' + reason : ''}`))
}

export type Args = { workspaceId?: string; memberId?: string; itemId?: string; body?: string; license?: string; source?: string; shareWith?: string; spend?: number; tool?: string; [k: string]: unknown }
export type Result = { ok: true; data?: unknown } | { ok: false; error: string }

/** Can this member read this item? Owner always; a named share; collective in the same workspace. Never across workspaces. */
export const canRead = (g: Grant, it: Item) =>
  it.workspaceId === g.workspaceId && (it.ownerId === g.memberId || it.sharedWith.includes(g.memberId) || it.visibility === 'collective')

export function call(store: Store, token: string, key: string, now: number, tool: string, args: Args = {}): Result {
  const v = verifyCredential(store, token, key, now)
  if ('error' in v) { store.log.push(`${new Date(now * 1000).toISOString()} auth ${tool} deny ${v.error}`); return { ok: false, error: v.error } }
  return callGranted(store, v.grant, now, tool, args)
}

/** The guard for a grant already standing: used by the credential door above and by the account door (account-door.ts). */
export function callGranted(store: Store, g: Grant, now: number, tool: string, args: Args = {}): Result {
  if (g.revokedAt !== undefined && g.revokedAt <= now) return { ok: false, error: 'revoked' }
  if (g.expiresAt <= now) return { ok: false, error: 'grant_expired' }
  const deny = (reason: string, itemId?: string): Result => { record(store, g, tool, 'deny', now, itemId, reason); return { ok: false, error: reason } }

  // Scope comes from the grant alone. A call that names another member or workspace is refused, not reinterpreted.
  if (!(g.tools as string[]).includes(tool)) return deny('tool_not_granted')
  if (args.workspaceId !== undefined && args.workspaceId !== g.workspaceId) return deny('cross_workspace')
  if (args.memberId !== undefined && args.memberId !== g.memberId) return deny('cross_member')

  // Quota: calls per day, bytes total, spend.
  const u = store.usage.get(g.id) ?? { day: day(now), calls: 0, bytes: 0, spend: 0 }
  if (u.day !== day(now)) { u.day = day(now); u.calls = 0 }
  if (args.spend !== undefined && (!Number.isFinite(args.spend) || args.spend < 0)) return deny('invalid_spend')
  const size = Buffer.byteLength(args.body ?? '', 'utf8')
  if (u.calls + 1 > g.quota.callsPerDay) return deny('quota_calls')
  if (u.bytes + size > g.quota.bytesTotal) return deny('quota_bytes')
  if (u.spend + (args.spend ?? 0) > g.quota.spendUnits) return deny('quota_spend')

  const out = run(store, g, tool as Tool, args, now)
  if (!out.ok) return deny(out.error, args.itemId)
  u.calls += 1; u.bytes += size; u.spend += args.spend ?? 0; store.usage.set(g.id, u)
  record(store, g, tool, 'allow', now, args.itemId)
  return out
}

function run(store: Store, g: Grant, tool: Tool, a: Args, now: number): Result {
  const item = a.itemId ? store.items.get(a.itemId) : undefined
  const owned = () => (item && item.workspaceId === g.workspaceId && item.ownerId === g.memberId ? item : undefined)
  switch (tool) {
    case 'bar_create': case 'asset_register': {
      if (tool === 'asset_register' && (!a.license || !a.source)) return { ok: false, error: 'provenance_required' }
      const id = `i_${randomBytes(5).toString('hex')}`
      store.items.set(id, { id, workspaceId: g.workspaceId, ownerId: g.memberId, kind: tool === 'bar_create' ? 'bar' : 'asset', body: a.body ?? '',
        visibility: 'private', sharedWith: [], submitted: false,
        provenance: tool === 'asset_register' ? { source: a.source!, license: a.license!, createdBy: g.memberId, createdAt: now } : null })
      return { ok: true, data: { id } }
    }
    case 'bar_read': return item && canRead(g, item) ? { ok: true, data: { id: item.id, body: item.body, provenance: item.provenance } } : { ok: false, error: 'not_found' }
    case 'bar_list': return { ok: true, data: [...store.items.values()].filter((i) => canRead(g, i)).map((i) => i.id) }
    case 'bar_update': { const it = owned(); if (!it) return { ok: false, error: 'not_found' }; it.body = a.body ?? it.body; return { ok: true } }
    case 'bar_share': { const it = owned(); if (!it || !a.shareWith) return { ok: false, error: 'not_found' }
      const target = [...store.grants.values()].find((x) => x.memberId === a.shareWith && x.workspaceId === g.workspaceId && !x.revokedAt)
      if (!target) return { ok: false, error: 'recipient_not_in_workspace' }
      if (it.kind === 'asset' && !it.provenance) return { ok: false, error: 'provenance_required' }
      it.sharedWith = [...new Set([...it.sharedWith, a.shareWith])]; it.visibility = 'shared'; return { ok: true } }
    case 'bar_unshare': { const it = owned(); if (!it) return { ok: false, error: 'not_found' }
      it.sharedWith = it.sharedWith.filter((m) => m !== a.shareWith); if (!it.sharedWith.length) it.visibility = 'private'; return { ok: true } }
    case 'bar_submit': { const it = owned(); if (!it) return { ok: false, error: 'not_found' }; it.submitted = true; return { ok: true } }
    case 'bar_promote': case 'bar_reject': {
      const it = item && item.workspaceId === g.workspaceId ? item : undefined
      if (!it || !it.submitted) return { ok: false, error: 'not_submitted' } // a steward sees only what a member submitted
      if (tool === 'bar_promote') it.visibility = 'collective'; else it.submitted = false
      return { ok: true } }
    case 'scope_inspect': return { ok: true, data: { memberId: g.memberId, workspaceId: g.workspaceId, role: g.role, tools: g.tools, quota: g.quota, expiresAt: g.expiresAt, consentedAt: g.consentedAt } }
    case 'audit_mine': return { ok: true, data: store.audit.filter((e) => e.memberId === g.memberId && e.workspaceId === g.workspaceId) }
    case 'audit_workspace': return { ok: true, data: store.audit.filter((e) => e.workspaceId === g.workspaceId) } // metadata only: AuditEntry has no content field
    case 'export_mine': return { ok: true, data: [...store.items.values()].filter((i) => i.workspaceId === g.workspaceId && i.ownerId === g.memberId) }
    case 'delete_mine': { for (const [id, i] of store.items) if (i.workspaceId === g.workspaceId && i.ownerId === g.memberId) store.items.delete(id); revokeGrant(store, g.id, now); return { ok: true } }
  }
}
