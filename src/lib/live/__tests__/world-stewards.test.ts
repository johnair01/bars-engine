import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { createHash } from 'node:crypto'

vi.mock('server-only', () => ({}))
// The board store holds one grant document per world; the db mock answers it like Prisma would.
const store = vi.hoisted(() => ({
  grants: [] as { docId: string; data: unknown }[],
  saved: [] as { docId: string; data: unknown; source: string }[],
  players: new Map<string, { account: { email: string; emailVerifiedAt: Date | null } | null }>(),
}))
vi.mock('@/lib/db', () => ({ db: {
  workTicket: { findUnique: async () => null },
  boardSave: {
    findMany: async () => store.grants,
    findFirst: async ({ where }: { where: { docId: string } }) => store.grants.find((g) => g.docId === where.docId) ?? null,
    create: async ({ data }: { data: { docId: string; data: unknown; source: string } }) => {
      store.saved.push(data)
      store.grants = [{ docId: data.docId, data: data.data }, ...store.grants.filter((g) => g.docId !== data.docId)]
    },
  },
  player: { findUnique: async ({ where }: { where: { id: string } }) => (store.players.has(where.id) ? { id: where.id, ...store.players.get(where.id) } : null) },
} }))
const session = vi.hoisted(() => ({ player: null as null | { id: string; name: string } }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.player }))
vi.mock('@/lib/council/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/council/access')>()),
  resolveCouncilAccess: async () => null,
}))

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { POST } from '@/app/api/mcp/route'
import { createCode, exchangeCode, NEWCOMER_TOOLS, STEWARD_TOOLS } from '@/lib/mcp-oauth'
import { createInvite, nextGrant, openInvite, stewardRefusal, worldsFrom } from '@/lib/live/world-stewards'
import { GET as claimGet, POST as claimPost } from '@/app/steward/claim/[world]/route'

const ORIGIN = 'http://localhost'
const KEY = 'council-key'
const VERIFIER = 'v'.repeat(50)
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
let files: Map<string, Uint8Array>

function newcomerToken(playerId: string): string {
  const req = { clientId: 'c1', redirectUri: REDIRECT, codeChallenge: CHALLENGE, offered: 'newcomer' as const }
  const ex = exchangeCode(createCode(req, playerId, 'newcomer'), VERIFIER, 'c1', REDIRECT)
  if (!ex.ok) throw new Error('no token')
  return ex.tokens.access_token
}

type Rpc = { result?: { content?: { text?: string }[]; isError?: boolean; tools?: { name: string }[] }; error?: { code: number; message: string } }
async function rpc(bearer: string, method: string, params: Record<string, unknown> = {}) {
  const res = await POST(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }))
  return { status: res.status, body: (await res.json()) as Rpc }
}
const call = async (bearer: string, name: string, args: Record<string, unknown>) => {
  const r = await rpc(bearer, 'tools/call', { name, arguments: args })
  const raw = r.body.result?.content?.[0]?.text ?? '{}'
  let body: Record<string, unknown>
  try { body = JSON.parse(raw) } catch { body = { error: raw } }
  return { ...r, isError: r.body.result?.isError, out: body, text: raw }
}

beforeEach(() => {
  process.env.PLAYER_SESSION_SECRET ||= 'test-only-session-secret-for-save-keys'
  process.env.BARS_PUBLIC_URL = ORIGIN
  process.env.COUNCIL_MENU_TOKEN = KEY
  delete process.env.MCP_OAUTH_SECRET
  delete process.env.WORK_LOOP_GATE
  store.grants = []
  store.saved = []
  store.players = new Map([
    ['p-pragya', { account: { email: 'pragya@example.test', emailVerifiedAt: new Date() } }],
    ['p-wendell', { account: { email: 'wendell@example.test', emailVerifiedAt: new Date() } }],
    ['p-other', { account: { email: 'other@example.test', emailVerifiedAt: null } }],
  ])
  session.player = null
  files = new Map()
  setBackend({
    name: 'memory',
    async read(key) { const b = files.get(key); return b ? { body: new Response(new Uint8Array(b)).body! } : null },
    async write(key, bytes) { files.set(key, bytes) },
  } satisfies ContentBackend)
})

describe('who a grant names', () => {
  const grants = [
    { world: 'gift-world', stewards: [{ player: 'p-a', grantedBy: 'x', at: 't' }] },
    { world: 'mail-world', stewards: [{ email: 'Pragya@Example.test', grantedBy: 'x', at: 't' }] },
  ]
  it('matches a player id, or an email only when the account has proved it', () => {
    expect(worldsFrom(grants, 'p-a', null)).toEqual(['gift-world'])
    expect(worldsFrom(grants, 'p-b', 'pragya@example.test')).toEqual(['mail-world'])
    // A password signup leaves the email unproved, so the same typed address claims nothing.
    expect(worldsFrom(grants, 'p-b', null)).toEqual([])
    expect(worldsFrom([{ world: 'owned-world', owner: 'p-b', stewards: [] }], 'p-b', null)).toEqual(['owned-world'])
  })
  it('adds and removes one steward without touching the others', () => {
    const doc = { world: 'w', stewards: [{ player: 'p-a', grantedBy: 'x', at: 't' }] }
    const added = nextGrant(doc, { email: 'B@x.test' }, false, 'owner', 'now')
    expect(added.stewards.map((s) => s.player ?? s.email)).toEqual(['p-a', 'b@x.test'])
    expect(nextGrant(added, { player: 'p-a' }, true, 'owner', 'now').stewards.map((s) => s.email)).toEqual(['b@x.test'])
  })
})

describe('the steward refusal', () => {
  const w = ['gift-world']
  it('holds every live-store call to the steward\'s own world', () => {
    expect(stewardRefusal('put_live_files', { files: [{ path: 'gift-world/planted/a.json' }] }, w)).toBeNull()
    expect(stewardRefusal('put_live_files', { files: [{ path: 'gift-world/a.json' }, { path: 'orientation-quest-004/quest.json' }] }, w)).toContain('outside your world')
    expect(stewardRefusal('put_live_files', { files: [{ path: 'gift-world/../orientation-quest-004/x.js' }] }, w)).toContain('outside')
    expect(stewardRefusal('put_live_files', { files: [{ path: 'gift-world' }] }, w)).toContain('outside')
    expect(stewardRefusal('read_live_file', { path: 'patreon/index.html' }, w)).toContain('Calrunia')
    expect(stewardRefusal('remove_live_file', { path: 'gift-world/planted/a.json' }, w)).toBeNull()
    expect(stewardRefusal('revert_live_file', { path: 'other/a.js', sha: 'x' }, w)).toContain('outside')
    expect(stewardRefusal('list_live_files', {}, w)).toContain('needs game')
    expect(stewardRefusal('list_live_files', { game: 'gift-world' }, w)).toBeNull()
  })
})

describe('a world steward on a newcomer connection', () => {
  async function grant(args: Record<string, unknown>) { return call(KEY, 'steward_world', args) }
  async function seedWorld() {
    const put = await call(KEY, 'put_live_files', { files: [{ path: 'gift-world/candidate/index.html', text: '<p>A world.</p>' }] })
    expect(put.isError).toBe(false)
  }

  it('has only the newcomer tools until the owner names them steward', async () => {
    const r = await rpc(newcomerToken('p-pragya'), 'tools/list')
    expect(r.body.result!.tools!.map((t) => t.name).sort()).toEqual([...NEWCOMER_TOOLS].sort())
  })

  it('refuses a grant for a world with no live files, or for a player who does not exist', async () => {
    expect((await grant({ world: 'gift-world', player: 'p-pragya' })).text).toContain('no live files')
    await seedWorld()
    expect((await grant({ world: 'gift-world', player: 'p-nobody' })).text).toContain('no player p-nobody')
    expect((await grant({ world: 'gift-world', player: 'p-pragya', email: 'a@b.test' })).text).toContain('exactly one')
  })

  it('plants and tends inside the world, with no ticket, and reaches nothing else', async () => {
    await seedWorld()
    const g = await grant({ world: 'gift-world', player: 'p-pragya' })
    expect(g.isError).toBe(false)
    expect(store.saved[0]).toMatchObject({ docId: 'gift-world', source: 'mcp:council-token' })
    const token = newcomerToken('p-pragya')

    const listed = (await rpc(token, 'tools/list')).body.result!.tools!.map((t) => t.name).sort()
    expect(listed).toEqual([...new Set([...NEWCOMER_TOOLS, ...STEWARD_TOOLS])].sort())

    // Plant: a path outside candidate/ needs no ticket for a steward, and the copy is hers, not voice-scanned.
    const plant = await call(token, 'put_live_files', { files: [{ path: 'gift-world/planted/unthought.json', text: '{"title":"Unthought"}' }], by: 'someone else' })
    expect(plant.isError).toBe(false)
    const listing = await call(token, 'list_live_files', { game: 'gift-world' })
    const entry = (listing.out.files as Record<string, { by: string; sha: string }>)['gift-world/planted/unthought.json']
    expect(entry.by).toBe('steward:p-pragya')
    expect(listing.out.games).toBeUndefined()

    // Tend: rewrite it, read it back, revert it, take it down.
    expect((await call(token, 'put_live_files', { files: [{ path: 'gift-world/planted/unthought.json', text: '{"title":"Unthought","tended":[1]}' }] })).isError).toBe(false)
    expect((await call(token, 'read_live_file', { path: 'gift-world/planted/unthought.json' })).out.text).toContain('tended')
    expect((await call(token, 'revert_live_file', { path: 'gift-world/planted/unthought.json', sha: entry.sha })).isError).toBe(false)
    expect((await call(token, 'remove_live_file', { path: 'gift-world/planted/unthought.json' })).isError).toBe(false)

    // Calrunia at large, other worlds and the board stay closed.
    const outside = await call(token, 'put_live_files', { files: [{ path: 'orientation-quest-004/candidate/x.json', text: '{}' }] })
    expect(outside.isError).toBe(true)
    expect(outside.text).toContain('goes to the world\'s creator')
    expect(files.has('live/orientation-quest-004/candidate/x.json')).toBe(false)
    expect((await call(token, 'list_live_files', {})).isError).toBe(true)
    for (const tool of ['list_tickets', 'read_rows', 'put_kit_files', 'post_rows', 'query_custom_bars', 'list_bars'])
      expect((await rpc(token, 'tools/call', { name: tool, arguments: {} })).status, tool).toBe(403)
    expect((await call(token, 'steward_world', { world: 'gift-world' })).isError).toBe(false)
    expect((await call(token, 'steward_world', { world: 'orientation-quest-004' })).isError).toBe(true)
  })

  it('counts an email grant only for an account that proved that email', async () => {
    await seedWorld()
    await grant({ world: 'gift-world', email: 'PRAGYA@example.test' })
    await grant({ world: 'gift-world', email: 'other@example.test' })
    const proved = (await rpc(newcomerToken('p-pragya'), 'tools/list')).body.result!.tools!.map((t) => t.name)
    expect(proved).toContain('put_live_files')
    const unproved = (await rpc(newcomerToken('p-other'), 'tools/list')).body.result!.tools!.map((t) => t.name)
    expect(unproved).not.toContain('put_live_files')
  })

  it('closes again when the owner removes the grant', async () => {
    await seedWorld()
    await grant({ world: 'gift-world', player: 'p-pragya' })
    await grant({ world: 'gift-world', player: 'p-pragya', remove: true })
    const r = await rpc(newcomerToken('p-pragya'), 'tools/call', { name: 'put_live_files', arguments: { files: [{ path: 'gift-world/a.json', text: '{}' }] } })
    expect(r.status).toBe(403)
  })
})

describe('a claim link', () => {
  async function seedWorld(world = 'gift-world') {
    expect((await call(KEY, 'put_live_files', { files: [{ path: `${world}/candidate/index.html`, text: '<p>A world.</p>' }] })).isError).toBe(false)
  }
  async function makeLink(args: Record<string, unknown> = {}) {
    const r = await call(KEY, 'steward_world', { world: 'gift-world', invite: true, ...args })
    expect(r.isError, r.text).toBe(false)
    const link = new URL(String(r.out.link))
    return { link, token: link.searchParams.get('t')!, id: (r.out.invite as { id: string }).id }
  }
  const ctx = (world: string) => ({ params: Promise.resolve({ world }) })
  const open = (world: string, token: string) => claimGet(new NextRequest(`${ORIGIN}/steward/claim/${world}?t=${token}`), ctx(world))
  const claim = (world: string, token: string) => claimPost(new NextRequest(`${ORIGIN}/steward/claim/${world}?t=${token}`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN }, body: new URLSearchParams({ t: token }).toString(),
  }), ctx(world))

  it('keeps only the hash, shows the token once, and never shows the hash to the owner', async () => {
    await seedWorld()
    const { link, token } = await makeLink()
    expect(link.pathname).toBe('/steward/claim/gift-world')
    expect(token.length).toBeGreaterThanOrEqual(43)
    expect(JSON.stringify(store.saved)).not.toContain(token)
    const view = await call(KEY, 'steward_world', { world: 'gift-world' })
    expect(view.text).not.toContain('"hash"')
    expect((view.out.invites as { state: string }[])[0].state).toBe('open')
  })

  it('sends a signed-out visitor to sign up and back, and a GET never claims', async () => {
    await seedWorld()
    const { token } = await makeLink()
    const html = await (await open('gift-world', token)).text()
    expect(html).toContain(`/signup?returnTo=${encodeURIComponent(`/steward/claim/gift-world?t=${token}`)}`)
    session.player = { id: 'p-pragya', name: 'Pragya' }
    const signedIn = await open('gift-world', token)
    const signedInHtml = await signedIn.text()
    expect(signedInHtml).toContain('Join this world')
    // Both the header and document policy matter: a conflicting no-referrer meta overrides the header
    // and Chrome sends `Origin: null` on the native form POST. Keep the token/path out of Referer, not Origin.
    expect(signedIn.headers.get('referrer-policy')).toBe('strict-origin')
    expect(signedInHtml).toContain('<meta name="referrer" content="strict-origin">')
    expect(signedInHtml).not.toContain('<meta name="referrer" content="no-referrer">')
    expect((await rpc(newcomerToken('p-pragya'), 'tools/list')).body.result!.tools!.map((t) => t.name)).not.toContain('put_live_files')
  })

  it('makes the first person to claim it the steward, lands them in the world, and then stops working', async () => {
    await seedWorld()
    const { token } = await makeLink()
    session.player = { id: 'p-pragya', name: 'Pragya' }
    const res = await claim('gift-world', token)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toMatch(/^[^#]*\/live\/gift-world\/candidate\/index\.html\?steward=1#sv=wp1\.[\w.-]+$/)
    expect((await rpc(newcomerToken('p-pragya'), 'tools/list')).body.result!.tools!.map((t) => t.name)).toContain('put_live_files')
    const view = await call(KEY, 'steward_world', { world: 'gift-world' })
    expect(view.out.invites).toMatchObject([{ state: 'claimed', claimedBy: 'p-pragya' }])
    // Used twice: someone else with the same link gets nothing.
    session.player = { id: 'p-other', name: 'Other' }
    const again = await claim('gift-world', token)
    expect(again.status).toBe(410)
    expect(await again.text()).toContain('already been used')
    expect((await rpc(newcomerToken('p-other'), 'tools/list')).body.result!.tools!.map((t) => t.name)).not.toContain('put_live_files')
  })

  it('refuses a cancelled link, an expired link, a link for another world and a made-up one', async () => {
    await seedWorld()
    await seedWorld('other-world')
    session.player = { id: 'p-pragya', name: 'Pragya' }
    const cancelled = await makeLink()
    expect((await call(KEY, 'steward_world', { world: 'gift-world', cancel: cancelled.id })).isError).toBe(false)
    expect(await (await claim('gift-world', cancelled.token)).text()).toContain('took it back')
    expect(await (await open('gift-world', cancelled.token)).text()).toContain('took it back')

    const fresh = await makeLink()
    expect(await (await claim('other-world', fresh.token)).text()).toContain('does not open this world')
    expect(await (await claim('gift-world', 'x'.repeat(43))).text()).toContain('does not open this world')
    expect((await rpc(newcomerToken('p-pragya'), 'tools/list')).body.result!.tools!.map((t) => t.name)).not.toContain('put_live_files')

    const doc = { world: 'gift-world', stewards: [], invites: (store.grants[0].data as { invites: never[] }).invites }
    const later = Date.now() + 73 * 3_600_000
    expect(openInvite(doc, fresh.token, later)).toEqual({ ok: false, why: 'expired' })
    vi.useFakeTimers({ now: later, toFake: ['Date'] })
    try { expect(await (await claim('gift-world', fresh.token)).text()).toContain('expired') } finally { vi.useRealTimers() }
  })

  it('lets a local steward make or cancel a link only in their own world', async () => {
    await seedWorld()
    const token = newcomerToken('p-pragya')
    expect((await rpc(token, 'tools/call', { name: 'steward_world', arguments: { world: 'gift-world', invite: true } })).status).toBe(403)
    expect((await call(KEY, 'steward_world', { world: 'gift-world', player: 'p-pragya' })).isError).toBe(false)
    const invited = await call(token, 'steward_world', { world: 'gift-world', invite: true })
    expect(invited.isError).toBe(false)
    const id = (invited.out.invite as { id: string }).id
    expect((await call(token, 'steward_world', { world: 'gift-world', cancel: id })).isError).toBe(false)
    expect((await call(token, 'steward_world', { world: 'other-world', invite: true })).isError).toBe(true)
  })

  it('refuses an owner link from a steward of a world nobody owns yet, and keeps the steward link open to them', async () => {
    await seedWorld()
    expect((await call(KEY, 'steward_world', { world: 'gift-world', player: 'p-wendell' })).isError).toBe(false)
    const token = newcomerToken('p-wendell')
    const r = await call(token, 'steward_world', { world: 'gift-world', invite: true, owner: true })
    expect(r.isError).toBe(true)
    expect(r.text).toContain('only the Council')
    expect((await call(KEY, 'steward_world', { world: 'gift-world' })).out.invites).toEqual([])
    expect((await call(token, 'steward_world', { world: 'gift-world', invite: true })).isError).toBe(false)
    expect((await call(KEY, 'steward_world', { world: 'gift-world', invite: true, owner: true })).isError).toBe(false)
  })

  const GIFT = { from: 'Wendell', to: 'Ada <b>', open: { title: 'Something is growing.', body: 'Put your hand down.', button: 'Touch the ground' },
    lights: ['One.', 'Two.', 'Three.'], ask: 'Who made these?', answer: 'You did.', note: 'I grew you a world.', kept: { title: 'It is yours.', body: 'I tend it with you.' } }
  const giveGift = (gift: unknown) => call(KEY, 'put_live_files', { files: [{ path: 'gift-world/candidate/gift.json', text: JSON.stringify(gift) }] })

  it('opens an owner link on the giver\'s own page, signed out or in, and claims only on a press', async () => {
    await seedWorld()
    expect((await giveGift(GIFT)).isError).toBe(false)
    const { token } = await makeLink({ owner: true })
    const out = await open('gift-world', token)
    const html = await out.text()
    expect(out.headers.get('referrer-policy')).toBe('strict-origin')
    expect(html).toContain('From Wendell, to Ada &lt;b&gt;')
    expect(html).not.toContain('Ada <b>')
    expect(html).toContain(`data-signup="/signup?returnTo=${encodeURIComponent(`/steward/claim/gift-world?t=${token}&at=take`)}"`)
    session.player = { id: 'p-pragya', name: 'Pragya' }
    const back = await (await claimGet(new NextRequest(`${ORIGIN}/steward/claim/gift-world?t=${token}&at=take`), ctx('gift-world'))).text()
    expect(back).toContain('data-at="2"')
    expect(back).toContain('You are signed in as Pragya.')
    expect(back).not.toContain('data-signup')
    expect((await call(KEY, 'steward_world', { world: 'gift-world' })).out.owner).toBeNull()
    const press = () => claimPost(new NextRequest(`${ORIGIN}/steward/claim/gift-world?t=${token}`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN, accept: 'application/json' }, body: new URLSearchParams({ t: token }).toString(),
    }), ctx('gift-world'))
    expect(await (await press()).json()).toEqual({ landing: expect.stringMatching(/^\/live\/gift-world\/candidate\/index\.html#sv=wp1\.[\w.-]+$/) })
    expect((await call(KEY, 'steward_world', { world: 'gift-world' })).out.owner).toBe('p-pragya')
    expect((await press()).status).toBe(410)
  })

  it('gives the world away when the owner links to an unowned gift, and never for a steward or an owned world', async () => {
    await seedWorld()
    const role = async (bearer: string, args: object = {}) => ((await call(bearer, 'steward_world', { world: 'gift-world', invite: true, ...args })).out.invite as { role: string }).role
    expect(await role(KEY)).toBe('steward')
    await giveGift(GIFT)
    expect(await role(KEY, { owner: false })).toBe('steward')
    await call(KEY, 'steward_world', { world: 'gift-world', player: 'p-wendell' })
    expect(await role(newcomerToken('p-wendell'))).toBe('steward')
    const { token } = await makeLink()
    session.player = { id: 'p-pragya', name: 'Pragya' }
    expect(await (await open('gift-world', token)).text()).toContain('From Wendell, to')
    expect((await claim('gift-world', token)).status).toBe(303)
    expect((await call(KEY, 'steward_world', { world: 'gift-world' })).out.owner).toBe('p-pragya')
    expect(await role(KEY)).toBe('steward')
  })

  it('keeps the plain page for a steward link, and for a gift file that fails its check', async () => {
    await seedWorld()
    session.player = { id: 'p-pragya', name: 'Pragya' }
    await giveGift(GIFT)
    expect(await (await open('gift-world', (await makeLink({ owner: false })).token)).text()).toContain('Join this world')
    await giveGift({ ...GIFT, lights: ['Only one.'] })
    expect(await (await open('gift-world', (await makeLink({ owner: true })).token)).text()).toContain('This world is yours')
  })

  it('makes the gift claimant owner and the issuer a co-steward with local admin access', async () => {
    await seedWorld()
    const link = await createInvite({ world: 'gift-world', owner: true }, 'player:p-wendell', async () => true)
    expect(link.ok).toBe(true)
    if (!link.ok) return
    expect(link.invite.role).toBe('owner')
    session.player = { id: 'p-pragya', name: 'Pragya' }
    expect(await (await open('gift-world', link.token)).text()).toContain('This world is yours')
    expect((await claim('gift-world', link.token)).status).toBe(303)
    const view = await call(KEY, 'steward_world', { world: 'gift-world' })
    expect(view.out.owner).toBe('p-pragya')
    expect((view.out.stewards as { player: string }[]).map((s) => s.player)).toEqual(['p-pragya', 'p-wendell'])
    for (const player of ['p-pragya', 'p-wendell']) {
      const token = newcomerToken(player)
      expect((await rpc(token, 'tools/list')).body.result!.tools!.map((t) => t.name)).toContain('steward_world')
      expect((await call(token, 'steward_world', { world: 'gift-world', invite: true })).isError).toBe(false)
      expect((await call(token, 'steward_world', { world: 'gift-world', player: 'p-other' })).isError).toBe(false)
      expect((await call(token, 'steward_world', { world: 'gift-world', player: 'p-other', remove: true })).isError).toBe(false)
      expect((await call(token, 'steward_world', { world: 'other-world', invite: true })).isError).toBe(true)
    }
    expect((await call(newcomerToken('p-wendell'), 'steward_world', { world: 'gift-world', player: 'p-pragya', remove: true })).text).toContain('owner cannot be removed')
    expect((await call(KEY, 'steward_world', { world: 'gift-world', invite: true, owner: true })).text).toContain('already has an owner')
  })

  it('refuses a claim that a signed-out visitor posts, or a form from another site', async () => {
    await seedWorld()
    const { token } = await makeLink()
    expect((await claim('gift-world', token)).status).toBe(403)
    session.player = { id: 'p-pragya', name: 'Pragya' }
    const foreign = await claimPost(new NextRequest(`${ORIGIN}/steward/claim/gift-world`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.test' }, body: new URLSearchParams({ t: token }).toString(),
    }), ctx('gift-world'))
    expect(foreign.status).toBe(403)
    const opaque = await claimPost(new NextRequest(`${ORIGIN}/steward/claim/gift-world`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'null' }, body: new URLSearchParams({ t: token }).toString(),
    }), ctx('gift-world'))
    expect(opaque.status).toBe(403)
    expect(await opaque.text()).toContain('This form came from another site')
    const view = await call(KEY, 'steward_world', { world: 'gift-world' })
    expect(view.out.invites).toMatchObject([{ state: 'open' }])
    expect(view.out.stewards).toEqual([])
  })
})
