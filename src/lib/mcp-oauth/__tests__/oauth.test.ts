import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { createHash } from 'node:crypto'

vi.mock('server-only', () => ({}))
const session = vi.hoisted(() => ({ player: null as null | Record<string, unknown> }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.player }))
vi.mock('@/lib/db', () => ({ db: {} }))
const access = vi.hoisted(() => ({ byPlayer: new Map<string, Record<string, unknown>>() }))
vi.mock('@/lib/council/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/council/access')>()),
  resolveCouncilAccess: async (id: string) => access.byPlayer.get(id) ?? null,
}))

import { GET as authorizeGet, POST as authorizePost } from '@/app/api/mcp/oauth/authorize/route'
import { POST as registerPost } from '@/app/api/mcp/oauth/register/route'
import { POST as tokenPost } from '@/app/api/mcp/oauth/token/route'
import { GET as protectedMeta } from '@/app/.well-known/oauth-protected-resource/api/mcp/route'
import { GET as serverMeta } from '@/app/.well-known/oauth-authorization-server/route'
import { POST as mcpPost } from '@/app/api/mcp/route'
import { boardTools } from '@/lib/mcp/tool-catalog'
import { laneOfTool } from '@/lib/work/chatgpt-lane'
import { resolveClient, registerClient, exchangeCode, exchangeRefresh, createCode, READ_ONLY_TOOLS, MEMBER_READ_TOOLS, NEWCOMER_TOOLS, grantsOffered, newcomerGrantFor, toolAllowedFor, verifyAccessToken } from '@/lib/mcp-oauth'
import { PLAY_TOOL_NAMES } from '@/lib/mcp/council-tools'

const ORIGIN = 'https://board.test'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'a'.repeat(43) + 'b'.repeat(20)
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')
const admin = { id: 'p-admin', name: 'Wendell', roles: [{ role: { key: 'admin' } }] }
const member = { id: 'p-member', name: 'Member', roles: [] }
const json = (url: string, body: unknown) =>
  new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const form = (url: string, data: Record<string, string>, headers: Record<string, string> = {}) =>
  new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(data).toString() })

beforeEach(() => {
  process.env.BARS_PUBLIC_URL = ORIGIN
  process.env.COUNCIL_MENU_TOKEN = 'council-key'
  delete process.env.MCP_OAUTH_SECRET
  session.player = admin
  access.byPlayer.clear()
  access.byPlayer.set('p-admin', { kind: 'admin' })
  access.byPlayer.set('someone-else', { kind: 'admin' })
})

async function register() {
  const res = await registerPost(json(`${ORIGIN}/api/mcp/oauth/register`, { client_name: 'Claude', redirect_uris: [REDIRECT] }))
  expect(res.status).toBe(201)
  return ((await res.json()) as { client_id: string }).client_id
}

function authorizeUrl(clientId: string, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: CHALLENGE,
    code_challenge_method: 'S256', state: 'st1', resource: `${ORIGIN}/api/mcp`, ...extra,
  })
  return `${ORIGIN}/api/mcp/oauth/authorize?${q}`
}

async function fullFlow() {
  const clientId = await register()
  const page = await authorizeGet(new NextRequest(authorizeUrl(clientId)))
  expect(page.status).toBe(200)
  const request = /name="request" value="([^"]+)"/.exec(await page.text())![1]
  const done = await authorizePost(form(`${ORIGIN}/api/mcp/oauth/authorize`, { request, decision: 'approve' }, { origin: ORIGIN }))
  const back = new URL(done.headers.get('location')!)
  expect(back.origin + back.pathname).toBe(REDIRECT)
  expect(back.searchParams.get('state')).toBe('st1')
  expect(back.searchParams.get('iss')).toBe(ORIGIN)
  const tokenRes = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, {
    grant_type: 'authorization_code', code: back.searchParams.get('code')!, code_verifier: VERIFIER, client_id: clientId, redirect_uri: REDIRECT,
  }))
  return { clientId, tokenRes, request }
}

const mcp = (headers: Record<string, string>, method = 'tools/call') =>
  mcpPost(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { name: 'whoami', arguments: {} } }),
  }))

describe('metadata', () => {
  it('names the resource, the server and PKCE S256', async () => {
    const pr = (await protectedMeta().json()) as Record<string, unknown>
    expect(pr.resource).toBe(`${ORIGIN}/api/mcp`)
    expect(pr.authorization_servers).toEqual([ORIGIN])
    const as = (await serverMeta().json()) as Record<string, unknown>
    expect(as.code_challenge_methods_supported).toEqual(['S256'])
    expect(as.registration_endpoint).toBe(`${ORIGIN}/api/mcp/oauth/register`)
    expect(as.client_id_metadata_document_supported).toBe(true)
    expect(as.authorization_response_iss_parameter_supported).toBe(true)
  })
})

describe('registration', () => {
  it('refuses a plain-http redirect to a real host', () => {
    expect(registerClient({ redirect_uris: ['http://evil.example/cb'] }).ok).toBe(false)
    expect(registerClient({ redirect_uris: ['http://localhost:3000/cb'] }).ok).toBe(true)
  })
})

describe('client-ID metadata documents', () => {
  const doc = (over: Record<string, unknown> = {}) => (async () =>
    new Response(JSON.stringify({ client_id: 'https://app.example/client.json', client_name: 'App', redirect_uris: [REDIRECT], ...over }))) as unknown as typeof fetch
  it('accepts a document that names its own URL', async () => {
    expect((await resolveClient('https://app.example/client.json', doc()))?.name).toBe('App')
  })
  it('refuses a document naming another id, and private hosts', async () => {
    expect(await resolveClient('https://app.example/client.json', doc({ client_id: 'https://x.example/c.json' }))).toBeNull()
    expect(await resolveClient('https://10.0.0.1/client.json', doc())).toBeNull()
    expect(await resolveClient('https://localhost/client.json', doc())).toBeNull()
  })
})

describe('ChatGPT client-ID metadata document', () => {
  // Verbatim shape of https://chatgpt.com/oauth/client.json (2026-11-30): the singular field prefers private_key_jwt.
  const CHATGPT_ID = 'https://chatgpt.com/oauth/client.json'
  const CHATGPT_REDIRECT = 'https://chatgpt.com/connector_platform_oauth_redirect'
  const chatgptDoc = (over: Record<string, unknown> = {}) => ({
    client_id: CHATGPT_ID, client_uri: 'https://chatgpt.com/', redirect_uris: [CHATGPT_REDIRECT],
    token_endpoint_auth_method: 'private_key_jwt', token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
    grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'], response_types: ['code'],
    client_name: 'ChatGPT', token_endpoint_auth_signing_alg: 'RS256', jwks_uri: 'https://chatgpt.com/oauth/jwks.json', ...over,
  })
  const serve = (doc: Record<string, unknown>) => (async () => new Response(JSON.stringify(doc))) as unknown as typeof fetch

  it('resolves: the plural list offers none, so the legacy private_key_jwt preference does not reject it', async () => {
    const c = await resolveClient(CHATGPT_ID, serve(chatgptDoc()))
    expect(c).toMatchObject({ clientId: CHATGPT_ID, name: 'ChatGPT', redirectUris: [CHATGPT_REDIRECT] })
  })
  it('resolves the callback-id document and its redirect', async () => {
    const id = 'https://chatgpt.com/oauth/cb_123/client.json'
    const r = 'https://chatgpt.com/connector/oauth/cb_123'
    expect((await resolveClient(id, serve(chatgptDoc({ client_id: id, redirect_uris: [r] }))))?.redirectUris).toEqual([r])
  })
  it('still refuses a document that cannot use none', async () => {
    expect(await resolveClient(CHATGPT_ID, serve(chatgptDoc({ token_endpoint_auth_methods_supported: ['private_key_jwt'] })))).toBeNull()
    expect(await resolveClient(CHATGPT_ID, serve(chatgptDoc({ token_endpoint_auth_methods_supported: 'none' })))).toBeNull()
    const { token_endpoint_auth_methods_supported: _drop, ...legacy } = chatgptDoc()
    expect(await resolveClient(CHATGPT_ID, serve(legacy))).toBeNull() // singular only, and it is private_key_jwt
    expect(await resolveClient(CHATGPT_ID, serve(chatgptDoc({ token_endpoint_auth_method: undefined, token_endpoint_auth_methods_supported: undefined })))).not.toBeNull()
  })
  it('still refuses a mismatched client_id and a non-https or fragment redirect', async () => {
    expect(await resolveClient(CHATGPT_ID, serve(chatgptDoc({ client_id: 'https://evil.example/client.json' })))).toBeNull()
    expect(await resolveClient(CHATGPT_ID, serve(chatgptDoc({ redirect_uris: ['http://chatgpt.com/cb'] })))).toBeNull()
  })

  it('runs the whole flow: authorize page, PKCE, resource, redirect check, token without a client assertion', async () => {
    vi.stubGlobal('fetch', serve(chatgptDoc()))
    try {
      const url = (extra: Record<string, string> = {}) => authorizeUrl(CHATGPT_ID, { redirect_uri: CHATGPT_REDIRECT, scope: 'council', ...extra })
      const page = await authorizeGet(new NextRequest(url()))
      expect(page.status).toBe(200)
      expect(await page.text()).toContain('Connect (read and write)')
      // A redirect URI the document does not list is still refused, and nothing redirects.
      const bad = await authorizeGet(new NextRequest(url({ redirect_uri: 'https://chatgpt.com/other' })))
      expect(bad.status).toBe(400)
      // PKCE is still required.
      expect((await authorizeGet(new NextRequest(url({ code_challenge_method: 'plain' })))).headers.get('location')).toContain('error=invalid_request')
      const request = /name="request" value="([^"]+)"/.exec(await (await authorizeGet(new NextRequest(url()))).text())![1]
      const done = await authorizePost(form(`${ORIGIN}/api/mcp/oauth/authorize`, { request, decision: 'approve' }, { origin: ORIGIN }))
      const back = new URL(done.headers.get('location')!)
      expect(back.origin + back.pathname).toBe(CHATGPT_REDIRECT)
      const tokenRes = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, {
        grant_type: 'authorization_code', code: back.searchParams.get('code')!, code_verifier: VERIFIER, client_id: CHATGPT_ID,
        redirect_uri: CHATGPT_REDIRECT, resource: `${ORIGIN}/api/mcp`,
      }))
      expect(tokenRes.status).toBe(200)
      const t = (await tokenRes.json()) as { access_token: string; scope: string }
      expect(t.scope).toBe('council')
      expect((await mcp({ authorization: `Bearer ${t.access_token}` })).status).toBe(200)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('the sign-in flow', () => {
  it('gives claude.ai a token that the MCP route accepts, and whoami names the player', async () => {
    const { tokenRes } = await fullFlow()
    expect(tokenRes.status).toBe(200)
    const t = (await tokenRes.json()) as { access_token: string; refresh_token: string }
    const res = await mcp({ authorization: `Bearer ${t.access_token}` })
    expect(res.status).toBe(200)
    const out = JSON.parse(((await res.json()) as { result: { content: { text: string }[] } }).result.content[0].text)
    expect(out).toMatchObject({ board: 'council', signedInVia: 'oauth', player: 'p-admin' })
  })

  it('refreshes', async () => {
    const { clientId, tokenRes } = await fullFlow()
    const t = (await tokenRes.json()) as { refresh_token: string }
    const again = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: clientId }))
    expect(again.status).toBe(200)
  })

  it('refuses a wrong PKCE verifier', async () => {
    const clientId = await register()
    const code = createCode({ clientId, redirectUri: REDIRECT, codeChallenge: CHALLENGE }, 'p-admin')
    expect(exchangeCode(code, 'z'.repeat(50), clientId, REDIRECT).ok).toBe(false)
    expect(exchangeCode(code, VERIFIER, clientId, REDIRECT).ok).toBe(true)
    expect(exchangeCode(code, VERIFIER, clientId, 'https://other.example/cb').ok).toBe(false)
  })

  it('sends a signed-out visitor to /login and offers an uninvited non-admin the newcomer grant alone', async () => {
    const clientId = await register()
    session.player = null
    const out = await authorizeGet(new NextRequest(authorizeUrl(clientId)))
    expect(out.status).toBe(302)
    expect(out.headers.get('location')).toContain('/login?returnTo=')
    session.player = { id: 'p2', name: 'Guest', roles: [] }
    const page = await authorizeGet(new NextRequest(authorizeUrl(clientId)))
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('Connect as a newcomer')
    expect(html).not.toContain('Connect (read and write)')
    expect(html).not.toContain('Connect read-only')
  })

  it('refuses an unregistered redirect, a missing PKCE challenge and a stolen consent form', async () => {
    const clientId = await register()
    expect((await authorizeGet(new NextRequest(authorizeUrl(clientId, { redirect_uri: 'https://evil.example/cb' })))).status).toBe(400)
    const noPkce = await authorizeGet(new NextRequest(authorizeUrl(clientId, { code_challenge_method: 'plain' })))
    expect(new URL(noPkce.headers.get('location')!).searchParams.get('error')).toBe('invalid_request')
    const { request } = await fullFlow()
    session.player = { ...admin, id: 'someone-else' }
    expect((await authorizePost(form(`${ORIGIN}/api/mcp/oauth/authorize`, { request, decision: 'approve' }))).status).toBe(400)
  })
})

describe('the MCP route', () => {
  it('still takes the council token and answers a bad one with the sign-in pointer', async () => {
    expect((await mcp({ authorization: 'Bearer council-key' })).status).toBe(200)
    const no = await mcp({ authorization: 'Bearer nope' })
    expect(no.status).toBe(401)
    expect(no.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp", scope="council:read"`)
  })

  it('refuses a token aimed at another audience', async () => {
    const { signJwt } = await import('@/lib/wa/jwt')
    const forged = signJwt({ typ: 'at', sub: 'p', iss: ORIGIN, aud: 'https://elsewhere', exp: 9999999999 }, 'council-key')
    expect((await mcp({ authorization: `Bearer ${forged}` })).status).toBe(401)
  })
})

// ---- council:read, the read-only grant (Council Gateway for ChatGPT) ---------------------------------------------

const CHATGPT_REDIRECT = 'https://chatgpt.com/connector_platform_oauth_redirect'

async function signIn(opts: { redirect?: string; scope?: string; decision?: string } = {}) {
  const redirect = opts.redirect ?? REDIRECT
  const reg = await registerPost(json(`${ORIGIN}/api/mcp/oauth/register`, { client_name: 'Client', redirect_uris: [redirect] }))
  const clientId = ((await reg.json()) as { client_id: string }).client_id
  const extra: Record<string, string> = { redirect_uri: redirect }
  if (opts.scope) extra.scope = opts.scope
  const page = await authorizeGet(new NextRequest(authorizeUrl(clientId, extra)))
  expect(page.status).toBe(200)
  const html = await page.text()
  const request = /name="request" value="([^"]+)"/.exec(html)![1]
  const done = await authorizePost(form(`${ORIGIN}/api/mcp/oauth/authorize`, { request, decision: opts.decision ?? 'approve_read' }, { origin: ORIGIN }))
  const back = new URL(done.headers.get('location')!)
  if (!back.searchParams.get('code')) return { html, back, token: null as null | { access_token: string; refresh_token: string; scope: string }, clientId }
  const tokenRes = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, {
    grant_type: 'authorization_code', code: back.searchParams.get('code')!, code_verifier: VERIFIER, client_id: clientId, redirect_uri: redirect,
  }))
  return { html, back, clientId, token: (await tokenRes.json()) as { access_token: string; refresh_token: string; scope: string } }
}

const rpc = (token: string, method: string, params: Record<string, unknown> = {}) =>
  mcpPost(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params }),
  }))

const WRITE_TOOLS = ['post_rows', 'put_picture', 'post_board_docs', 'steer_ticket', 'close_ticket', 'put_content', 'post_ticket',
  'close_read', 'close_say', 'put_live_files', 'revert_live_file', 'remove_live_file',
  'put_kit_files', 'revert_kit_file', 'remove_kit_file', 'answer_look', 'ask_look']

describe('the read-only grant', () => {
  it('metadata advertises the three scopes', async () => {
    expect(((await serverMeta().json()) as { scopes_supported: string[] }).scopes_supported).toEqual(['council', 'council:read', 'newcomer'])
    expect(((await protectedMeta().json()) as { scopes_supported: string[] }).scopes_supported).toEqual(['council', 'council:read', 'newcomer'])
  })

  it('offers read and write or read-only to Claude, and keeps the old approve button working', async () => {
    const a = await signIn({ decision: 'approve' })
    expect(a.html).toContain('Connect (read and write)')
    expect(a.html).toContain('Connect read-only')
    expect(a.token!.scope).toBe('council')
    expect((await rpc(a.token!.access_token, 'tools/list')).status).toBe(200)
    const tools = ((await (await rpc(a.token!.access_token, 'tools/list')).json()) as { result: { tools: { name: string }[] } }).result.tools
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(WRITE_TOOLS.filter((n) => n !== 'answer_look' && n !== 'ask_look')))
  })

  it('offers read-only alone to a request for council:read, and read and write to ChatGPT', async () => {
    expect(grantsOffered('council:read')).toBe('read')
    expect(grantsOffered('council council:read')).toBe('both')
    expect(grantsOffered(undefined)).toBe('both')
    const r = await signIn({ scope: 'council:read' })
    expect(r.html).not.toContain('Connect (read and write)')
    // ChatGPT is not clamped: it may be given read and write when the person chooses it.
    const c = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council', decision: 'approve' })
    expect(c.token!.scope).toBe('council')
  })

  it('refuses a forged full approval on a read-only page', async () => {
    const r = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council:read', decision: 'approve' })
    expect(r.token).toBeNull()
    expect(r.back.searchParams.get('error')).toBe('access_denied')
  })

  it('lists read tools plus all play tools, with their definitions unchanged, and discovers over an authenticated call', async () => {
    const { token } = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council:read' })
    expect(token!.scope).toBe('council:read')
    // An interactive lane's tools are shown only to a client that lane admits, and this client is on no lane.
    const readable = READ_ONLY_TOOLS.filter((n) => !laneOfTool(n))
    const full = boardTools()
    const ro = ((await (await rpc(token!.access_token, 'tools/list')).json()) as { result: { tools: { name: string }[] } }).result.tools
    const visible = [...new Set([...readable, ...PLAY_TOOL_NAMES])]
    expect(ro.map((t) => t.name).sort()).toEqual([...visible].sort())
    expect(ro).toEqual(JSON.parse(JSON.stringify(full.filter((t) => readable.includes(t.name) || PLAY_TOOL_NAMES.has(t.name)))))
    expect(ro.map((t) => t.name)).toContain('pipeline_status')
    for (const w of WRITE_TOOLS) expect(ro.map((t) => t.name)).not.toContain(w)
  })

  it('keeps the allowlist and the tools\' readOnlyHint in step', async () => {
    const full = boardTools() as { name: string; annotations?: { readOnlyHint?: boolean } }[]
    const hinted = full.filter((t) => t.annotations?.readOnlyHint === true).map((t) => t.name).sort()
    expect(hinted).toEqual([...READ_ONLY_TOOLS].sort())
    for (const n of READ_ONLY_TOOLS) expect(full.map((t) => t.name)).toContain(n)
  })

  it('runs pipeline_status with read-only credentials', async () => {
    const { token } = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council:read' })
    const res = await rpc(token!.access_token, 'tools/call', { name: 'pipeline_status', arguments: { strand: 'council-gateway' } })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { error?: unknown; result: { content: { text: string }[]; isError?: boolean } }
    expect(body.error).toBeUndefined()
    expect(body.result.isError).not.toBe(true)
    expect(body.result.content[0].text.length).toBeGreaterThan(0)
  })

  it('rejects every mutation, by name and by legacy name, before any handler runs', async () => {
    const { token } = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council:read' })
    for (const name of [...WRITE_TOOLS, 'board.post', 'not_a_tool']) {
      const res = await rpc(token!.access_token, 'tools/call', { name, arguments: {} })
      expect(res.status, name).toBe(403)
      expect(res.headers.get('www-authenticate')).toContain('insufficient_scope')
      expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32003)
    }
  })

  it('keeps the grant through a refresh and does not widen it', async () => {
    const { token, clientId } = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council:read' })
    const again = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, { grant_type: 'refresh_token', refresh_token: token!.refresh_token, client_id: clientId }))
    expect(((await again.json()) as { scope: string }).scope).toBe('council:read')
  })

  it('treats a token with no scope claim as read-only, and leaves the council token whole', async () => {
    const { signJwt } = await import('@/lib/wa/jwt')
    const { createHmac } = await import('node:crypto')
    const key = createHmac('sha256', 'council-key').update('bars-engine mcp-oauth v1').digest('base64url')
    const old = signJwt({ typ: 'at', sub: 'p-admin', cid: 'x', iss: ORIGIN, aud: `${ORIGIN}/api/mcp`, iat: 1, exp: 9999999999 }, key)
    expect((await rpc(old, 'tools/call', { name: 'post_rows', arguments: {} })).status).toBe(403)
    const out = JSON.parse(((await (await rpc('council-key', 'tools/call', { name: 'whoami' })).json()) as { result: { content: { text: string }[] } }).result.content[0].text)
    expect(out.tools).toEqual(expect.arrayContaining(['post_rows', 'put_live_files']))
  })
})

describe('the invite gate for invited members', () => {
  it('refuses council and council:read to an account with no invite or admin role (it may connect as a newcomer)', async () => {
    session.player = { id: 'p-guest', name: 'Guest', roles: [] }
    for (const scope of ['council', 'council:read']) {
      const clientId = await register()
      const res = await authorizeGet(new NextRequest(authorizeUrl(clientId, { scope })))
      expect(res.status).toBe(302)
      expect(new URL(res.headers.get('location')!).searchParams.get('error')).toBe('invalid_scope')
    }
  })

  it('offers an invited contributor the safe read list and the one feedback tool, and an observer the read list alone', async () => {
    session.player = member
    access.byPlayer.set('p-member', { kind: 'member', role: 'contributor' })
    const r = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council', decision: 'approve_read' })
    expect(r.html).not.toContain('Connect (read and write)')
    expect(r.html).toContain('Connect read-only')
    expect(r.html).toContain('send a feedback note')
    expect(r.token!.scope).toBe('council:read')
    const list = async () => {
      const res = await rpc(r.token!.access_token, 'tools/list')
      expect(res.status).toBe(200)
      return ((await res.json()) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name).sort()
    }
    const names = await list()
    expect(names).toEqual([...new Set([...MEMBER_READ_TOOLS, ...PLAY_TOOL_NAMES, 'post_feedback'])].sort())
    expect(names).toContain('play_record_reading')
    access.byPlayer.set('p-member', { kind: 'member', role: 'observer' })
    expect(await list()).toEqual([...new Set([...MEMBER_READ_TOOLS, ...PLAY_TOOL_NAMES])].sort())
    expect(names).not.toContain('post_rows')
    expect(names).not.toContain('read_research_model')
  })

  it('refuses a forged full approval from an invited member', async () => {
    session.player = member
    access.byPlayer.set('p-member', { kind: 'member', role: 'contributor' })
    const r = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council', decision: 'approve' })
    expect(r.token).toBeNull()
    expect(r.back.searchParams.get('error')).toBe('access_denied')
  })

  it('refuses writes and private-reference reads for an invited member', async () => {
    session.player = member
    access.byPlayer.set('p-member', { kind: 'member', role: 'observer' })
    const { token } = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council:read' })
    const write = await rpc(token!.access_token, 'tools/call', { name: 'post_rows', arguments: {} })
    expect(write.status).toBe(403)
    expect(((await write.json()) as { error: { code: number } }).error.code).toBe(-32003)
    const privatePicture = await rpc(token!.access_token, 'tools/call', {
      name: 'read_picture', arguments: { namespace: 'private-reference', id: 'foundry-image-x' },
    })
    expect(privatePicture.status).toBe(403)
    const privateRef = await rpc(token!.access_token, 'tools/call', {
      name: 'resolve_reference', arguments: { id: 'foundry-file-x' },
    })
    expect(privateRef.status).toBe(403)
  })

  it('stops a revoked member at the next request and at refresh', async () => {
    session.player = member
    access.byPlayer.set('p-member', { kind: 'member', role: 'contributor' })
    const { token, clientId } = await signIn({ redirect: CHATGPT_REDIRECT, scope: 'council:read' })
    expect((await rpc(token!.access_token, 'tools/list')).status).toBe(200)
    access.byPlayer.delete('p-member')
    const mcpRes = await rpc(token!.access_token, 'tools/list')
    expect(mcpRes.status).toBe(403)
    const refresh = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, {
      grant_type: 'refresh_token', refresh_token: token!.refresh_token, client_id: clientId,
    }))
    expect(refresh.status).toBe(400)
    expect(((await refresh.json()) as { error: string }).error).toBe('invalid_grant')
  })
})

// ---- newcomer, the grant before player (NPG-3, Wendell 2026-12-18) -------------------------------------------------------

describe('the newcomer grant', () => {
  const newcomer = { id: 'p-new', name: 'Newcomer', roles: [] as { role: { key: string } }[] }

  it('offers newcomer to a request with no scope or one that names newcomer, and refuses council or council:read alone', () => {
    expect(newcomerGrantFor(undefined)).toBe('newcomer')
    expect(newcomerGrantFor('')).toBe('newcomer')
    expect(newcomerGrantFor('newcomer')).toBe('newcomer')
    expect(newcomerGrantFor('council council:read newcomer')).toBe('newcomer')
    expect(newcomerGrantFor('council')).toBeNull()
    expect(newcomerGrantFor('council:read')).toBeNull()
    expect(newcomerGrantFor('council council:read')).toBeNull()
  })

  it('lets newcomer reach its own list only: never a board read tool, never a write tool', () => {
    expect([...NEWCOMER_TOOLS].sort()).toEqual(['computer_status', 'create_custom_bar', 'orientation_status', 'orientation_walk', 'whoami'])
    for (const t of NEWCOMER_TOOLS) expect(toolAllowedFor('newcomer', t)).toBe(true)
    // mark_weed opens only to a qualified character (src/lib/computer/commons-computer.ts), never by the scope alone.
    expect(toolAllowedFor('newcomer', 'mark_weed')).toBe(false)
    for (const t of ['list_tickets', 'read_ticket', 'read_rows', 'find_records', 'query_custom_bars', ...WRITE_TOOLS, 'award_vibeulon', 'claude_team_claim'])
      expect(toolAllowedFor('newcomer', t), t).toBe(false)
    expect(toolAllowedFor('council', 'post_rows')).toBe(true)
    expect(toolAllowedFor('council:read', 'list_tickets')).toBe(true)
    expect(toolAllowedFor('council:read', 'create_custom_bar')).toBe(false)
  })

  it('keeps newcomer through a code exchange and a refresh, and verifies the access token as newcomer', () => {
    const req = { clientId: 'c1', redirectUri: REDIRECT, codeChallenge: CHALLENGE, offered: 'newcomer' as const }
    const ex = exchangeCode(createCode(req, 'p-new', 'newcomer'), VERIFIER, 'c1', REDIRECT)
    expect(ex.ok && ex.tokens.scope).toBe('newcomer')
    if (!ex.ok) return
    expect(verifyAccessToken(ex.tokens.access_token)).toEqual({ playerId: 'p-new', clientId: 'c1', scope: 'newcomer' })
    const again = exchangeRefresh(ex.tokens.refresh_token, 'c1')
    expect(again.ok && again.tokens.scope).toBe('newcomer')
  })

  it('needs no invite, lists only the newcomer tools, and refuses list_tickets before any handler runs', async () => {
    session.player = newcomer
    const { token, clientId } = await signIn({ decision: 'approve_newcomer' })
    expect(token!.scope).toBe('newcomer')
    const listed = ((await (await rpc(token!.access_token, 'tools/list')).json()) as { result: { tools: { name: string }[] } }).result.tools
    expect(listed.map((t) => t.name).sort()).toEqual([...NEWCOMER_TOOLS].sort())
    const res = await rpc(token!.access_token, 'tools/call', { name: 'list_tickets', arguments: {} })
    expect(res.status).toBe(403)
    expect(res.headers.get('www-authenticate')).toContain('insufficient_scope')
    const body = (await res.json()) as { error: { code: number; message: string } }
    expect(body.error.code).toBe(-32003)
    expect(body.error.message).toContain('scope newcomer')
    const who = JSON.parse(((await (await rpc(token!.access_token, 'tools/call', { name: 'whoami' })).json()) as { result: { content: { text: string }[] } }).result.content[0].text)
    expect(who).toMatchObject({ player: 'p-new', scope: 'newcomer', workLane: null })
    const refresh = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, { grant_type: 'refresh_token', refresh_token: token!.refresh_token, client_id: clientId }))
    expect(((await refresh.json()) as { scope: string }).scope).toBe('newcomer')
  })

  it('keeps an invited member on the member read list, not the newcomer grant', async () => {
    session.player = member
    access.byPlayer.set('p-member', { kind: 'member', role: 'contributor' })
    const r = await signIn({ redirect: CHATGPT_REDIRECT, decision: 'approve_newcomer' })
    expect(r.html).not.toContain('Connect as a newcomer')
    expect(r.token).toBeNull()
    expect(r.back.searchParams.get('error')).toBe('access_denied')
  })
})
