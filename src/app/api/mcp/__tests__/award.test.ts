import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))

// The store holds one record to award against; the award itself is not in it yet.
const heads = vi.hoisted(() => ({ records: new Set<string>(['aesthetic-bar-ontology-001']) }))
vi.mock('@/lib/db', () => ({
  db: {
    boardDocHead: {
      findFirst: async ({ where }: { where: { collection: string; docId: string } }) =>
        where.collection === 'records' && heads.records.has(where.docId) ? { docId: where.docId } : null,
      findMany: async () => [],
    },
    workTicket: { findUnique: async ({ where }: { where: { id: string } }) => (where.id === 'cmx1' ? { id: 'cmx1', lane: 'chatgpt' } : null) },
    // The record was first posted by a Claude worker; its later saves don't change who made it.
    boardSave: { findFirst: async () => ({ source: 'mcp:council-token by ux-worker' }) },
    boardEdge: { upsert: async () => ({}), findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  },
}))
const writes = vi.hoisted(() => ({ calls: [] as unknown[][] }))
vi.mock('@/lib/board/session-write', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/session-write')>()),
  sessionWrite: async (_db: unknown, w: { collection: string; docId: string }[]) => {
    writes.calls.push(w)
    return { written: w.map((d) => `${d.collection}/${d.docId}`), same: 0, refused: [] }
  },
}))
// Two OAuth sign-ins: the board owner's and another player's.
vi.mock('@/lib/council/access', () => ({ resolveCouncilAccess: async () => ({ kind: 'admin' }) }))
vi.mock('@/lib/mcp-oauth', async (orig) => ({
  ...(await orig<typeof import('@/lib/mcp-oauth')>()),
  oauthConfigured: () => true,
  verifyAccessToken: (t: string) =>
    t === 'owner-token' ? { playerId: 'owner-1', clientId: 'claude.ai', scope: 'council' }
      : t === 'other-token' ? { playerId: 'player-2', clientId: 'claude.ai', scope: 'council' } : null,
}))

import { POST } from '../route'

const KEY = 'test-council-key'
async function call(token: string, args: Record<string, unknown>) {
  const req = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'award_vibeulon', arguments: args } }),
  })
  const r = (await (await POST(req)).json()) as { result?: { content?: { text?: string }[]; isError?: boolean } }
  const text = r.result?.content?.[0]?.text ?? ''
  const isError = !!r.result?.isError
  return { isError, body: (isError ? {} : JSON.parse(text || '{}')) as Record<string, unknown>, text }
}
const SHIFT = { target: 'record:aesthetic-bar-ontology-001', dissatisfaction: [7, 3], channel: 'fear', note: 'It read clean.' }

describe('award_vibeulon', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    process.env.BOARD_OWNER_PLAYER_ID = 'owner-1'
    writes.calls = []
  })

  it('is dry by default, and the agent that made the record holds the vibeulon', async () => {
    const r = await call(KEY, SHIFT)
    expect(r.isError).toBe(false)
    expect(r.body.dry).toBe(true)
    expect(r.body.mints).toBe(true)
    expect(r.body.targetFound).toBe(true)
    expect(r.body.holder).toBe('person:agent:ux-worker')
    expect(r.body.agentFrom).toBe('first save')
    expect(writes.calls).toEqual([])
  })

  it('a ticket\'s vibeulon goes to the lane that worked it, and a given agent wins', async () => {
    const t = await call(KEY, { ...SHIFT, target: 'ticket:cmx1' })
    expect(t.body.holder).toBe('person:agent:chatgpt')
    expect(t.body.agentFrom).toBe('ticket lane')
    const g = await call(KEY, { ...SHIFT, agent: 'claude-team' })
    expect(g.body.holder).toBe('person:agent:claude-team')
  })

  it('an agent token asking for a live write gets the dry run and a refusal', async () => {
    const r = await call(KEY, { ...SHIFT, dry: false })
    expect(r.body.dry).toBe(true)
    expect(String(r.body.refused)).toMatch(/owner/)
    expect(writes.calls).toEqual([])
  })

  it('another player asking for a live write gets the dry run', async () => {
    const r = await call('other-token', { ...SHIFT, dry: false })
    expect(r.body.dry).toBe(true)
    expect(r.body.refused).toBeTruthy()
    expect(writes.calls).toEqual([])
  })

  it('the owner\'s own sign-in writes the award record', async () => {
    const r = await call('owner-token', { ...SHIFT, dry: false })
    expect(r.body.dry).toBe(false)
    expect(writes.calls).toHaveLength(1)
    const [doc] = writes.calls[0] as { collection: string; docId: string; data: Record<string, unknown> }[]
    expect(doc.collection).toBe('records')
    expect(doc.docId).toBe(r.body.docId)
    expect((doc.data.provenance as { vibeulons: { holder: string }[] }).vibeulons[0].holder).toBe('agent:ux-worker')
    expect((doc.data.provenance as { charge: { reporter: { id: string } } }).charge.reporter.id).toBe('owner-1')
  })

  it('will not cite work that is not in the store', async () => {
    const r = await call('owner-token', { ...SHIFT, target: 'record:no-such-record', dry: false })
    expect(r.isError).toBe(true)
    expect(writes.calls).toEqual([])
  })

  it('says what is missing', async () => {
    const r = await call(KEY, { target: 'record:aesthetic-bar-ontology-001' })
    expect(r.isError).toBe(true)
    expect(r.text).toMatch(/dissatisfaction or satisfaction/)
  })
})
