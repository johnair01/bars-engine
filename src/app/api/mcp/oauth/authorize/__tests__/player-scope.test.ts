/**
 * NPG-3: a newcomer connects with the `newcomer` scope (Wendell, 2026-12-18; renamed from `player`, which is kept for
 * after orientation). Someone with no invite who is not an admin is granted `newcomer` and nothing more; asking for
 * council or council:read alone is refused; a `newcomer` token is refused on a board tool such as list_tickets; an
 * admin keeps today's choices.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { createHash } from 'node:crypto'

vi.mock('server-only', () => ({}))
const session = vi.hoisted(() => ({ player: null as null | Record<string, unknown> }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.player }))
vi.mock('@/lib/db', () => ({ db: {} }))
// No one here holds a Council invite except the admin (src/lib/council/access.ts, #1484).
const access = vi.hoisted(() => ({ byPlayer: new Map<string, Record<string, unknown>>() }))
vi.mock('@/lib/council/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/council/access')>()),
  resolveCouncilAccess: async (id: string) => access.byPlayer.get(id) ?? null,
}))

import { GET as authorizeGet, POST as authorizePost } from '@/app/api/mcp/oauth/authorize/route'
import { POST as registerPost } from '@/app/api/mcp/oauth/register/route'
import { POST as tokenPost } from '@/app/api/mcp/oauth/token/route'
import { POST as mcpPost } from '@/app/api/mcp/route'
import { callCustomBarMcpTool } from '@/lib/mcp/custom-bars'

const ORIGIN = 'https://board.test'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'a'.repeat(43) + 'b'.repeat(20)
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')
const admin = { id: 'p-admin', name: 'Wendell', roles: [{ role: { key: 'admin' } }] }
const newcomer = { id: 'p-new', name: 'Newcomer', roles: [] }

beforeEach(() => {
  process.env.BARS_PUBLIC_URL = ORIGIN
  process.env.COUNCIL_MENU_TOKEN = 'council-key'
  delete process.env.MCP_OAUTH_SECRET
  session.player = newcomer
  access.byPlayer.clear()
  access.byPlayer.set('p-admin', { kind: 'admin' })
})

async function register(): Promise<string> {
  const res = await registerPost(new Request(`${ORIGIN}/api/mcp/oauth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT] }),
  }))
  return ((await res.json()) as { client_id: string }).client_id
}

function authorizeUrl(clientId: string, scope?: string): string {
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: CHALLENGE,
    code_challenge_method: 'S256', state: 'st1', resource: `${ORIGIN}/api/mcp`, ...(scope ? { scope } : {}),
  })
  return `${ORIGIN}/api/mcp/oauth/authorize?${q}`
}

const form = (url: string, data: Record<string, string>) =>
  new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN }, body: new URLSearchParams(data).toString() })

/** Draw the consent page, post a decision, and trade any code for tokens. */
async function connect(scope: string | undefined, decision: string) {
  const clientId = await register()
  const pageRes = await authorizeGet(new NextRequest(authorizeUrl(clientId, scope)))
  const html = await pageRes.text()
  const request = /name="request" value="([^"]+)"/.exec(html)?.[1]
  if (!request) return { pageRes, html, back: null, token: null }
  const done = await authorizePost(form(`${ORIGIN}/api/mcp/oauth/authorize`, { request, decision }))
  const back = new URL(done.headers.get('location')!)
  const code = back.searchParams.get('code')
  if (!code) return { pageRes, html, back, token: null }
  const tokenRes = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, {
    grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: clientId, redirect_uri: REDIRECT,
  }))
  return { pageRes, html, back, token: (await tokenRes.json()) as { access_token: string; scope: string } }
}

const rpc = (token: string, method: string, params: Record<string, unknown> = {}) =>
  mcpPost(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method, params }),
  }))

describe('a newcomer connects with the newcomer scope', () => {
  it('grants a non-admin newcomer, and nothing more, whether the client asks for no scope or every scope', async () => {
    for (const scope of [undefined, 'newcomer', 'council council:read newcomer']) {
      const r = await connect(scope, 'approve_newcomer')
      expect(r.pageRes.status, String(scope)).toBe(200)
      expect(r.html).toContain('Connect as a newcomer')
      expect(r.html).not.toContain('Connect (read and write)')
      expect(r.token!.scope, String(scope)).toBe('newcomer')
    }
  })

  it('refuses a non-admin who asks for council or council:read', async () => {
    for (const scope of ['council', 'council:read', 'council council:read']) {
      const clientId = await register()
      const res = await authorizeGet(new NextRequest(authorizeUrl(clientId, scope)))
      expect(res.status, scope).toBe(302)
      const back = new URL(res.headers.get('location')!)
      expect(back.origin + back.pathname).toBe(REDIRECT)
      expect(back.searchParams.get('error'), scope).toBe('invalid_scope')
      expect(back.searchParams.get('code')).toBeNull()
      expect(back.searchParams.get('state')).toBe('st1')
    }
  })

  it('refuses a forged council or council:read approval on a newcomer page', async () => {
    for (const decision of ['approve', 'approve_read']) {
      const r = await connect(undefined, decision)
      expect(r.token, decision).toBeNull()
      expect(r.back!.searchParams.get('error')).toBe('access_denied')
    }
  })

  it('refuses a newcomer token on list_tickets, and on a write tool, before any handler runs', async () => {
    const { token } = await connect(undefined, 'approve_newcomer')
    for (const name of ['list_tickets', 'read_ticket', 'post_rows', 'award_vibeulon', 'log_move']) {
      const res = await rpc(token!.access_token, 'tools/call', { name, arguments: {} })
      expect(res.status, name).toBe(403)
      expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32003)
    }
    expect((await rpc(token!.access_token, 'tools/call', { name: 'whoami', arguments: {} })).status).toBe(200)
  })

  it('keeps a newcomer BAR in its own account: a write into another account is refused, not proposed', async () => {
    const who = { via: 'oauth' as const, playerId: 'p-new', clientId: 'c', scope: 'newcomer' }
    const r = await callCustomBarMcpTool('create_custom_bar',
      { title: 'Wake Up', description: 'first move', creatorId: 'someone-else', provenance: { source: 'test' } }, who)
    expect(r!.isError).toBe(true)
    expect(JSON.stringify(r!.content)).toContain('own account only')
  })
})

describe('a newcomer mints no colorless vibeulon (Wendell, 2026-12-18)', () => {
  it('refuses agent on a newcomer connection before anything is written, and keeps it for a council sign-in', async () => {
    const player = { via: 'oauth' as const, playerId: 'p-new', clientId: 'c', scope: 'newcomer' }
    const r = await callCustomBarMcpTool('create_custom_bar',
      { title: 'Wake Up', description: 'first move', agent: 'claude/pretend', provenance: { source: 'test' } }, player)
    expect(r!.isError).toBe(true)
    expect(JSON.stringify(r!.content)).toContain('cannot pass agent')
    // A council sign-in passing agent is not refused by this rule (it goes on to the database, which this test has none of).
    const admin = { via: 'oauth' as const, playerId: 'p-admin', clientId: 'c', scope: 'council' }
    const a = await callCustomBarMcpTool('create_custom_bar',
      { title: 'Wake Up', description: 'first move', agent: 'claude/real', provenance: { source: 'test' } }, admin).catch((e: unknown) => e)
    expect(JSON.stringify(a)).not.toContain('cannot pass agent')
  })
})

describe('an admin keeps today\'s choices', () => {
  it('is offered read and write or read-only, and gets council', async () => {
    session.player = admin
    const r = await connect(undefined, 'approve')
    expect(r.html).toContain('Connect (read and write)')
    expect(r.html).toContain('Connect read-only')
    expect(r.html).not.toContain('Connect as a newcomer')
    expect(r.token!.scope).toBe('council')
    const ro = await connect('council:read', 'approve_read')
    expect(ro.token!.scope).toBe('council:read')
  })
})
