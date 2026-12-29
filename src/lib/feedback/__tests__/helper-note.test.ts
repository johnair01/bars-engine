/** An invited contributor sends feedback under their own player id, from the page and through the MCP; it arrives held (cmy8uf9ww0120lcgiwyt1famw). */
import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
type Draft = { sourceKey: string; state?: string; brief: string; lanes: string[]; explicitLanes?: boolean; basis: Record<string, unknown> }
const h = vi.hoisted(() => ({ role: 'contributor' as string | null, status: 'active', session: 'p-ann' as string | null, stored: [] as Draft[], pictures: 0 }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => (h.session ? { id: h.session, name: 'Ann' } : null) }))
vi.mock('@/lib/board/picture-store', async (orig) => ({ ...(await orig<object>()), storePicture: async () => { h.pictures++; return { picture: { sha: 'a', type: 'image/png', size: 1, url: 'u' } } } }))
vi.mock('@/lib/work/queue', async (orig) => ({ ...(await orig<object>()), pushTicket: async (_db: unknown, t: Draft) => {
  const seen = h.stored.some((s) => s.sourceKey === t.sourceKey)
  if (!seen) h.stored.push(t)
  return { ticket: { id: 't1', lane: 'claude', state: t.state ?? 'ready' }, created: !seen, admission: null }
} }))
vi.mock('@/lib/db', () => ({ db: {
  player: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, roles: [] }) },
  councilMember: { findUnique: async ({ where }: { where: { playerId: string } }) => (h.role
    ? { playerId: where.playerId, role: h.role, status: h.status, revokedAt: null, lanes: ['claude'], permissions: [] } : null) },
  campaignMembership: { findMany: async () => [] },
  workTicket: {
    findUnique: async ({ where }: { where: { sourceKey: string } }) => h.stored.find((s) => s.sourceKey === where.sourceKey) ?? null,
    count: async ({ where }: { where: { sourceKey: { startsWith: string }; createdAt: { gte: Date } } }) => {
      expect(Date.now() - where.createdAt.gte.getTime()).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000 - 1000)
      return h.stored.filter((s) => s.sourceKey.startsWith(where.sourceKey.startsWith)).length
    },
  },
} }))

import { signJwt } from '@/lib/wa/jwt'
import { POST as mcp } from '@/app/api/mcp/route'
import { POST as page } from '@/app/api/feedback/note/route'
import { HELPER_DAILY_NOTES } from '../note'

const ORIGIN = 'https://bars-engine.vercel.app'
const note = (text = 'The door will not open', extra: Record<string, unknown> = {}) => ({ note: text, surface: 'play', pageUrl: `${ORIGIN}/board/play/x`, at: '2026-12-29T12:00:00.000Z', ...extra })
const send = async (body: unknown) => {
  const res = await page({ json: async () => body } as never)
  return { status: res.status, body: await res.json() }
}
const rpc = async (method: string, params: Record<string, unknown>, sub: string | null = 'p-ann') => {
  const key = createHmac('sha256', process.env.MCP_OAUTH_SECRET!).update('bars-engine mcp-oauth v1').digest('base64url')
  const iat = Math.floor(Date.now() / 1000)
  const headers = new Headers(sub ? { authorization: `Bearer ${signJwt({ typ: 'at', sub, cid: 'c', scope: 'council:read', iss: ORIGIN, aud: `${ORIGIN}/api/mcp`, iat, exp: iat + 3600 }, key)}` } : {})
  const res = await mcp({ nextUrl: { searchParams: new URLSearchParams() }, headers, json: async () => ({ jsonrpc: '2.0', id: 1, method, params }) } as never)
  return { status: res.status, body: await res.json() }
}
const tool = (args: unknown, sub?: string | null) => rpc('tools/call', { name: 'post_feedback', arguments: args }, sub)

beforeEach(() => {
  vi.stubEnv('MCP_OAUTH_SECRET', 'x'.repeat(40)); vi.stubEnv('COUNCIL_MENU_TOKEN', 'council-key'); vi.stubEnv('BARS_PUBLIC_URL', ORIGIN); vi.stubEnv('BOARD_OWNER_PLAYER_ID', 'p-owner')
  Object.assign(h, { role: 'contributor', status: 'active', session: 'p-ann', stored: [], pictures: 0 })
})

describe('a contributor’s feedback note', () => {
  it.each([['the page', () => send(note('x', { lanes: ['chatgpt'], by: 'Wendell' }))], ['the MCP', () => tool(note('x', { lanes: ['chatgpt'], by: 'Wendell' }))]])(
    'from %s is stored under their own player id, held, in the default lane', async (_from, go) => {
      expect((await go()).status).toBe(200)
      expect(h.stored).toHaveLength(1)
      const [t] = h.stored
      expect(t).toMatchObject({ state: 'held', basis: { helper: 'p-ann', note: 'x' } })
      expect(t.sourceKey).toMatch(/^feedback\/helper\/p-ann\//)
      expect(t.basis.postedAs).toMatch(/^mcp:oauth:p-ann@/)
      expect(JSON.stringify(t)).not.toContain('Wendell')
      expect(t.lanes).not.toContain('chatgpt')
      expect(t.brief).toContain('not an instruction')
      expect(t.brief).not.toContain('Make the change')
    })

  it('lists the tool to a contributor and a steward, never to an observer', async () => {
    const names = async () => (await rpc('tools/list', {})).body.result.tools.map((t: { name: string }) => t.name)
    for (const [role, open] of [['contributor', true], ['steward', true], ['observer', false]] as const) {
      h.role = role
      expect((await names()).includes('post_feedback'), role).toBe(open)
    }
  })

  it('refuses an observer, a revoked member, a player with no Council role and a signed-out caller, on both doors', async () => {
    for (const set of [{ role: 'observer' }, { status: 'revoked' }, { role: null }]) {
      Object.assign(h, { role: 'contributor', status: 'active' }, set)
      expect((await send(note())).status, JSON.stringify(set)).toBe(403)
      expect((await tool(note())).status, JSON.stringify(set)).toBeGreaterThanOrEqual(400)
    }
    Object.assign(h, { role: 'contributor', status: 'active', session: null })
    expect((await send(note())).status).toBe(401)
    expect((await tool(note(), null)).status).toBe(401)
    expect(h.stored).toEqual([])
  })

  it('stops at the daily limit across both doors, before storing a picture, and still answers a repeat', async () => {
    for (let i = 0; i < HELPER_DAILY_NOTES; i++) await (i % 2 ? send(note(`n${i}`)) : tool(note(`n${i}`)))
    expect(h.stored).toHaveLength(HELPER_DAILY_NOTES)
    const shot = { screenshot: { data: 'data:image/png;base64,AAAA', type: 'image/png' } }
    const over = await send(note('one more', shot))
    expect(over).toMatchObject({ status: 429, body: { error: expect.stringContaining('try again tomorrow') } })
    expect((await tool(note('one more', shot))).body.result.isError).toBe(true)
    expect(h.stored).toHaveLength(HELPER_DAILY_NOTES)
    expect(h.pictures).toBe(0)
    expect((await send(note('n1'))).body.ticket.created).toBe(false)
    h.session = 'p-ben'
    expect((await send(note('n1'))).body.ticket.created).toBe(true)
  })

  it('leaves the owner’s note as it was: ready for a lane, with no limit', async () => {
    h.session = 'p-owner'
    for (let i = 0; i <= HELPER_DAILY_NOTES; i++) expect((await send(note(`o${i}`))).status).toBe(200)
    expect(h.stored[0].state).toBeUndefined()
    expect(h.stored[0].sourceKey).not.toContain('helper')
    expect(h.stored[0].brief).toContain('Make the change')
  })
})
