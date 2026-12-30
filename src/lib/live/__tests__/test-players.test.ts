import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, type NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
// The board store and the few tables a test player touches, answered the way Prisma would.
const store = vi.hoisted(() => ({
  saves: [] as { collection: string; docId: string; data: unknown }[],
  invites: [] as Record<string, unknown>[],
  accounts: [] as Record<string, unknown>[],
  players: [] as Record<string, unknown>[],
  bars: [] as Record<string, unknown>[],
  n: 0,
}))
vi.mock('@/lib/db', () => {
  const latest = (collection: string, docId?: string) =>
    store.saves.filter((s) => s.collection === collection && (docId === undefined || s.docId === docId))
  return { db: {
    workTicket: { findUnique: async () => null },
    boardSave: {
      findFirst: async ({ where }: { where: { collection: string; docId: string } }) => latest(where.collection, where.docId)[0] ?? null,
      findMany: async ({ where }: { where: { collection: string } }) => {
        const seen = new Set<string>()
        return latest(where.collection).filter((s) => (seen.has(s.docId) ? false : (seen.add(s.docId), true)))
      },
      create: async ({ data }: { data: { collection: string; docId: string; data: unknown } }) => { store.saves.unshift(data) },
    },
    invite: { create: async ({ data }: { data: Record<string, unknown> }) => { const row = { id: `inv-${++store.n}`, ...data }; store.invites.push(row); return row } },
    account: { create: async ({ data }: { data: Record<string, unknown> }) => { const row = { id: `acc-${++store.n}`, ...data }; store.accounts.push(row); return row } },
    player: {
      create: async ({ data }: { data: Record<string, unknown> }) => { const row = { id: `tp-${++store.n}`, ...data }; store.players.push(row); return row },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const p = store.players.find((x) => x.id === where.id)
        return p ? { id: p.id, account: { email: 'x', emailVerifiedAt: null } } : null
      },
    },
    customBar: {
      findMany: async (q: { where: { creatorId: string } }) => store.bars.filter((b) => b.creatorId === q.where.creatorId)
        .map((b) => ({ id: b.id, type: b.type ?? 'vibe', moveType: b.moveType ?? null, campaignRef: null, strandMetadata: null })),
    },
  } }
})
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => null }))
vi.mock('@/lib/council/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/council/access')>()),
  resolveCouncilAccess: async () => null,
}))

import { POST } from '@/app/api/mcp/route'
import { GET as linkGet, POST as linkPost } from '@/app/api/auth/test-player-link/route'
import { openLink, type TestPlayerDoc } from '@/lib/live/test-players'
import { verifyPlayerSession } from '@/lib/player-session'

const ORIGIN = 'http://localhost'
const KEY = 'council-key'

type Rpc = { result?: { content?: { text?: string }[]; isError?: boolean; tools?: { name: string }[] }; error?: { code: number; message: string } }
async function rpc(bearer: string, method: string, params: Record<string, unknown> = {}) {
  const res = await POST(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }))
  return { status: res.status, body: (await res.json()) as Rpc }
}
const call = async (args: Record<string, unknown>) => {
  const r = await rpc(KEY, 'tools/call', { name: 'test_player', arguments: args })
  const raw = r.body.result?.content?.[0]?.text ?? '{}'
  let out: Record<string, unknown>
  try { out = JSON.parse(raw) } catch { out = { error: raw } }
  return { isError: r.body.result?.isError, out, text: raw, rpcError: r.body.error }
}

beforeEach(() => {
  process.env.BARS_PUBLIC_URL = ORIGIN
  process.env.COUNCIL_MENU_TOKEN = KEY
  process.env.PLAYER_SESSION_SECRET = 'a-test-session-secret-long-enough'
  delete process.env.MCP_OAUTH_SECRET
  delete process.env.WORK_LOOP_GATE
  store.saves = []
  store.invites = []
  store.accounts = []
  store.players = []
  store.bars = []
  store.n = 0
})

describe('spawning a test player', () => {
  it('makes a player whose account holds no password and an address no one can receive mail at', async () => {
    const r = await call({ action: 'spawn', name: 'Steven stand-in' })
    expect(r.isError).toBe(false)
    expect(r.out.name).toBe('Steven stand-in')
    expect(store.accounts).toHaveLength(1)
    expect(store.accounts[0].passwordHash).toBeUndefined()
    expect(String(store.accounts[0].email)).toMatch(/@test-players\.invalid$/)
    expect(r.text).not.toMatch(/password"\s*:/)
    expect(store.players[0].onboardingComplete).toBe(false)
  })

  it('lists the test players it spawned, without any link hash', async () => {
    const s = await call({ action: 'spawn' })
    await call({ action: 'link', player: s.out.player })
    const list = await call({ action: 'list' })
    const players = list.out.testPlayers as { player: string; links: Record<string, unknown>[] }[]
    expect(players.map((p) => p.player)).toEqual([s.out.player])
    expect(players[0].links[0].hash).toBeUndefined()
    expect(players[0].links[0].state).toBe('open')
  })
})

describe('calling the board as a test player', () => {
  it('answers whoami, orientation_status and orientation_walk the way a newcomer connection would', async () => {
    const { out } = await call({ action: 'spawn' })
    const who = await call({ action: 'call', player: out.player, tool: 'whoami' })
    const answer = who.out.answer as Record<string, unknown>
    expect(answer.player).toBe(out.player)
    expect(answer.scope).toBe('newcomer')
    expect(answer.access).toBe('newcomer')

    const status = await call({ action: 'call', player: out.player, tool: 'orientation_status' })
    expect(status.out.isError).toBe(false)
    const steps = status.out.answer as { done: number; of: number; finished: boolean }
    expect(steps.done).toBe(0)
    expect(steps.finished).toBe(false)

    const walk = await call({ action: 'call', player: out.player, tool: 'orientation_walk', args: { link: 'not a walk' } })
    expect(walk.out.refused).toBe(false)
    expect(walk.out.isError).toBe(true)
  })

  it('meets the newcomer refusal for a board tool, as a newcomer would', async () => {
    const { out } = await call({ action: 'spawn' })
    for (const tool of ['list_tickets', 'log_move', 'post_rows', 'steward_world']) {
      const r = await call({ action: 'call', player: out.player, tool })
      expect(r.out.refused).toBe(true)
      expect(String(r.out.answer)).toContain('not open to a newcomer connection')
    }
  })

  it('acts only as a player it spawned, and never calls itself', async () => {
    store.players.push({ id: 'real-person' })
    expect((await call({ action: 'call', player: 'real-person', tool: 'whoami' })).text).toContain('is not a test player')
    expect((await call({ action: 'link', player: 'real-person' })).text).toContain('is not a test player')
    const { out } = await call({ action: 'spawn' })
    expect((await call({ action: 'call', player: out.player, tool: 'test_player' })).text).toContain('cannot call test_player')
  })

  it('is closed to a newcomer connection itself', async () => {
    const { out } = await call({ action: 'spawn' })
    const r = await call({ action: 'call', player: out.player, tool: 'test_player', args: { action: 'spawn' } })
    expect(r.isError).toBe(true)
    expect(store.players).toHaveLength(1)
  })
})

describe('the one-use sign-in link', () => {
  async function linkFor() {
    const { out } = await call({ action: 'spawn', name: 'Walker' })
    const l = await call({ action: 'link', player: out.player })
    expect(l.isError).toBe(false)
    return { player: String(out.player), url: new URL(String(l.out.link)) }
  }
  const post = (url: URL, origin = ORIGIN) => {
    const form = new FormData()
    form.set('p', url.searchParams.get('p') ?? '')
    form.set('t', url.searchParams.get('t') ?? '')
    return linkPost(new NextRequest(url.toString(), { method: 'POST', headers: { origin }, body: form }))
  }

  it('shows a button on GET and spends nothing, so a preview cannot use it', async () => {
    const { url } = await linkFor()
    const page = await linkGet(new NextRequest(url.toString()))
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('Sign in as Walker')
    expect((await linkGet(new NextRequest(url.toString()))).status).toBe(200)
  })

  it('signs the browser in as the test player on POST, lands it in the Commons, and works once', async () => {
    const { player, url } = await linkFor()
    const res = await post(url)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(`${ORIGIN}/board/creations/commons`)
    const cookie = (res as NextResponse).cookies.get('bars_player_id')
    expect(cookie && verifyPlayerSession(cookie.value)).toBe(player)
    expect((await post(url)).status).toBe(410)
    expect(await (await linkGet(new NextRequest(url.toString()))).text()).toContain('already been used')
  })

  it('refuses a form from another site, a wrong token and an unsafe landing', async () => {
    const { url } = await linkFor()
    expect((await post(url, 'https://evil.example')).status).toBe(403)
    const wrong = new URL(url); wrong.searchParams.set('t', 'nope')
    expect((await post(wrong)).status).toBe(410)
    const { out } = await call({ action: 'spawn' })
    expect((await call({ action: 'link', player: out.player, landing: '//evil.example' })).text).toContain('landing is a path')
  })

  it('reads an expired link as expired', () => {
    const doc: TestPlayerDoc = { player: 'tp', name: 'n', email: 'e', spawnedBy: 'x', at: 't',
      links: [{ id: 'i', hash: 'h', landing: '/', createdBy: 'x', at: 't', expiresAt: new Date(0).toISOString() }] }
    expect(openLink(doc, '', Date.now())).toEqual({ ok: false, why: 'unknown' })
  })
})
