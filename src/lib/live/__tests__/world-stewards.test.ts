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
vi.mock('@/lib/council/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/council/access')>()),
  resolveCouncilAccess: async () => null,
}))

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { POST } from '@/app/api/mcp/route'
import { createCode, exchangeCode, NEWCOMER_TOOLS, STEWARD_TOOLS } from '@/lib/mcp-oauth'
import { nextGrant, stewardRefusal, worldsFrom } from '@/lib/live/world-stewards'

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
  process.env.BARS_PUBLIC_URL = ORIGIN
  process.env.COUNCIL_MENU_TOKEN = KEY
  delete process.env.MCP_OAUTH_SECRET
  delete process.env.WORK_LOOP_GATE
  store.grants = []
  store.saved = []
  store.players = new Map([
    ['p-pragya', { account: { email: 'pragya@example.test', emailVerifiedAt: new Date() } }],
    ['p-other', { account: { email: 'other@example.test', emailVerifiedAt: null } }],
  ])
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
    for (const tool of ['list_tickets', 'read_rows', 'put_kit_files', 'post_rows', 'steward_world', 'query_custom_bars', 'list_bars'])
      expect((await rpc(token, 'tools/call', { name: tool, arguments: {} })).status, tool).toBe(403)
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
