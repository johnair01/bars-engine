import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/board/store', () => ({ latestDoc: vi.fn(), findDocs: vi.fn(), findDocsPage: vi.fn(), headsAudit: vi.fn(), latestSource: vi.fn().mockResolvedValue(null), latestSavedAt: vi.fn().mockResolvedValue('2026-12-09T12:00:00.000Z') }))
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: vi.fn() }))
vi.mock('@/lib/board/picture-store', () => ({ listPictures: vi.fn(), liftInlinePictures: vi.fn(), readPictureBytes: vi.fn(), shaFromUrl: vi.fn(), storePicture: vi.fn() }))
const m = vi.hoisted(() => ({ owner: false, rows: [] as Record<string, unknown>[], laneRows: [] as Record<string, unknown>[] }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => m.owner, boardOwnerId: () => null }))
vi.mock('@/lib/db', () => ({
  db: { workTicket: {
    findMany: async () => m.rows,
    findUnique: async ({ where }: { where: { id: string } }) => m.rows.find((t) => t.id === where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const t = m.rows.find((x) => x.id === where.id)!; Object.assign(t, data); return t },
  }, workLane: { findMany: async () => m.laneRows }, boardEdge: { findMany: async () => [] } },
}))
import { POST } from '../route'
import { POST as mcpPOST } from '../../../../mcp/route'

const mcpCall = (name: string, args: Record<string, unknown>) => mcpPOST({
  nextUrl: { searchParams: new URLSearchParams() },
  headers: new Headers({ authorization: 'Bearer key' }),
  json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
} as never)
const mcpPayload = async (res: Response) => {
  const body = await res.json()
  const raw = body.result.content[0].text as string
  let data: any = raw
  try { data = JSON.parse(raw) } catch { /* error text is not JSON */ }
  return { isError: body.result.isError, data }
}

const call = (headers: Record<string, string>, body: unknown) => POST(
  new NextRequest('http://localhost/api/work/t1/steer', { method: 'POST', headers, body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: 't1' }) })

describe('POST /api/work/:id/steer', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'key'
    m.owner = false
    m.laneRows = []
    m.rows = [{ id: 't1', state: 'ready', lane: 'claude', lanes: ['claude'], attempts: 0, result: null, leaseUntil: null, basis: {} }]
  })
  it('turns away a caller with neither the council key nor the owner sign-in, with a typed boundary', async () => {
    const r = await call({}, { lane: 'freebuff' })
    expect(r.status).toBe(401)
    expect(await r.json()).toMatchObject({ cause: 'unauthorized', boundary: { cause: 'unauthorized', continuation: expect.any(String) } })
    expect(m.rows[0].lane).toBe('claude')
  })
  it('writes the store at once for the council key', async () => {
    const r = await call({ authorization: 'Bearer key' }, { lane: 'freebuff' })
    expect(r.status).toBe(200)
    expect(m.rows[0]).toMatchObject({ lane: 'freebuff', state: 'ready' })
  })
  it("writes the store at once for the board owner's page, and holds on request", async () => {
    m.owner = true
    expect((await call({}, { lane: 'hold' })).status).toBe(200)
    expect(m.rows[0].state).toBe('held')
  })
  it('answers a Hero Block beside a handoff on both doors, none on a hold, and never undoes the steer over it', async () => {
    const r = await (await call({ authorization: 'Bearer key' }, { lane: 'freebuff' })).json()
    expect(r.followup).toMatchObject({ practice: 'hero-block-practice-001', parentTicketId: 't1', unresolved: expect.any(Array) })
    const back = await mcpPayload(await mcpCall('steer_ticket', { id: 't1', lane: 'claude' }))
    expect(back.data.followup).toMatchObject({ practice: 'hero-block-practice-001', parentTicketId: 't1' })
    expect((await (await call({ authorization: 'Bearer key' }, { lane: 'hold' })).json()).followup).toBeUndefined()
  })
  it('steers to calrunian as its only lane', async () => {
    m.rows[0].lanes = ['claude', 'freebuff']
    expect((await call({ authorization: 'Bearer key' }, { lane: 'calrunian' })).status).toBe(200)
    expect(m.rows[0]).toMatchObject({ lane: 'calrunian', lanes: ['calrunian'] })
  })
  it('answers 409 for a claimed ticket and 400 for a bad lane', async () => {
    m.owner = true
    expect((await call({}, { lane: 'mars' })).status).toBe(400)
    m.rows[0].state = 'claimed'
    expect((await call({}, { lane: 'freebuff' })).status).toBe(409)
  })
  it('refuses an active claim and an expired claim with distinct typed boundaries and no state change', async () => {
    m.owner = true
    m.rows[0] = { ...m.rows[0], state: 'claimed', attempts: 1, leaseUntil: new Date(Date.now() + 3600_000) }
    const active = await call({}, { lane: 'freebuff' })
    expect(active.status).toBe(409)
    expect(await active.json()).toMatchObject({ cause: 'active-claim', boundary: { cause: 'active-claim', remediation: expect.arrayContaining([
      expect.objectContaining({ action: 'release', permitted: true })]) } })
    expect(m.rows[0]).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })

    m.rows[0].leaseUntil = new Date(Date.now() - 1000)
    const expired = await call({}, { lane: 'freebuff' })
    expect(expired.status).toBe(409)
    expect(await expired.json()).toMatchObject({ cause: 'expired-claim', boundary: { cause: 'expired-claim' } })
    expect(m.rows[0]).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })
  })
  // Freebuff is an attended lane and always open (#1521), so the dark lane here is an automated one.
  it('refuses a steer into a dark lane with a typed boundary and leaves the ticket held', async () => {
    m.laneRows = [{ lane: 'deepai', dry: true, dryUntil: null }]
    m.rows[0] = { id: 't1', state: 'held', lane: 'claude', lanes: ['claude', 'deepai'], attempts: 3,
      result: 'auto-held: claimed 3 or more times and never closed. Lift the hold or steer it from the board.', basis: {} }
    const r = await call({ authorization: 'Bearer key' }, { lane: 'deepai' })
    expect(r.status).toBe(409)
    expect(await r.json()).toMatchObject({ cause: 'dark-lane', boundary: { cause: 'dark-lane', authority: expect.arrayContaining(['council', 'owner']),
      remediation: expect.arrayContaining([expect.objectContaining({ permitted: true })]), continuation: expect.any(String) } })
    expect(m.rows[0]).toMatchObject({ state: 'held', lane: 'claude', attempts: 3 })
  })
  it('recovers an auto-held ticket to a lit lane, clears attempts and keeps the prior hold and attempts', async () => {
    m.rows[0] = { id: 't1', state: 'held', lane: 'claude', lanes: ['claude', 'freebuff'], attempts: 3,
      result: 'auto-held: claimed 3 or more times and never closed. Lift the hold or steer it from the board.',
      basis: { rows: ['r1'], laneSession: { claimId: 'old', checkpoints: [{ n: 1, summary: 'keep' }] }, hold: { reason: 'auto-held', by: 'x', at: new Date().toISOString() } } }
    const r = await call({ authorization: 'Bearer key' }, { lane: 'freebuff' })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ recovered: true, ticket: { id: 't1', state: 'ready', lane: 'freebuff', attempts: 0 },
      recovery: { action: 'steer', cause: 'circuit-breaker', attemptsBefore: 3, attemptsAfter: 0, by: 'council' },
      boundary: { cause: 'ready', evidence: { attempts: 0, recoveries: 1 } } })
    expect(m.rows[0]).toMatchObject({ state: 'ready', lane: 'freebuff', attempts: 0, result: null })
    const basis = m.rows[0].basis as Record<string, unknown>
    expect(basis.rows).toEqual(['r1'])
    expect(basis.laneSession).toMatchObject({ claimId: 'old' })
    expect((basis.recoveries as Record<string, unknown>[])[0]).toMatchObject({ attemptsBefore: 3, action: 'steer' })
  })
})

describe('MCP recovery boundaries and steer_ticket', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'key'
    process.env.MCP_OAUTH_SECRET = 'test-oauth-secret-16-chars'
    process.env.BARS_PUBLIC_URL = 'https://bars-engine.vercel.app'
    m.laneRows = []
    m.rows = []
  })

  it('keeps public tool names unique, with no new steer or recovery tool', async () => {
    const res = await mcpPOST({ nextUrl: { searchParams: new URLSearchParams() }, headers: new Headers({ authorization: 'Bearer key' }),
      json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) } as never)
    const names = ((await res.json()).result.tools as { name: string }[]).map(t => t.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toEqual(expect.arrayContaining(['list_tickets', 'read_ticket', 'ticket_check', 'steer_ticket', 'amend_ticket', 'close_ticket']))
    expect(names.some(n => /recover|unhold|force_steer/i.test(n))).toBe(false)
  })

  it('reads typed boundaries and recovers an auto-held ticket through steer_ticket with preserved history', async () => {
    const held = { id: 'h1', title: 'auto-held', state: 'held', lane: 'chatgpt', lanes: ['chatgpt', 'claude'], claimedBy: null,
      attempts: 3, leaseUntil: null, result: 'auto-held: claimed 3 or more times and never closed. Lift the hold or steer it from the board.',
      basis: { rows: ['r1'], laneSession: { claimId: 'old', checkpoints: [{ n: 1, summary: 'keep' }] } }, createdAt: new Date(), updatedAt: new Date() }
    m.rows = [held]
    const read = await mcpPayload(await mcpCall('read_ticket', { id: 'h1' }))
    expect(read.data.boundary).toMatchObject({ cause: 'circuit-breaker', evidence: { attempts: 3, maxAttempts: 3, recoveries: 0 } })
    expect(read.data.boundary.remediation.length).toBeGreaterThan(0)
    expect(read.data.boundary.verification.length).toBeGreaterThan(0)
    expect(String(read.data.boundary.continuation)).toMatch(/claim/i)
    const listed = await mcpPayload(await mcpCall('list_tickets', {}))
    expect(listed.data.tickets[0].boundary.cause).toBe('circuit-breaker')

    const moved = await mcpPayload(await mcpCall('steer_ticket', { id: 'h1', lane: 'claude' }))
    expect(moved.isError).toBe(false)
    expect(moved.data).toMatchObject({ recovered: true, ticket: { id: 'h1', state: 'ready', lane: 'claude', attempts: 0 },
      recovery: { action: 'steer', cause: 'circuit-breaker', attemptsBefore: 3, attemptsAfter: 0, by: 'mcp' },
      boundary: { cause: 'ready', evidence: { attempts: 0, recoveries: 1 } } })
    expect(held).toMatchObject({ state: 'ready', lane: 'claude', attempts: 0, result: null })
    expect((held.basis as Record<string, unknown>).laneSession).toMatchObject({ claimId: 'old' })
    expect((held.basis as unknown as { recoveries: Record<string, unknown>[] }).recoveries[0]).toMatchObject({ attemptsBefore: 3, action: 'steer' })
  })

  it('returns typed actionable refusals from steer_ticket for active claims and dark lanes', async () => {
    const activeRow = { id: 'c1', state: 'claimed', lane: 'claude', lanes: ['claude'], attempts: 1, leaseUntil: new Date(Date.now() + 3600_000), basis: {} }
    m.rows = [activeRow]
    const active = await mcpPayload(await mcpCall('steer_ticket', { id: 'c1', lane: 'freebuff' }))
    expect(active.isError).toBe(true)
    expect(active.data.cause).toBe('active-claim')
    expect(active.data.boundary.remediation.some((r: { action: string; permitted: boolean }) => r.action === 'release' && r.permitted)).toBe(true)
    expect(activeRow).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })

    // An automated lane: Freebuff is attended and always open (#1521).
    const darkRow = { id: 'd1', state: 'ready', lane: 'claude', lanes: ['claude', 'deepai'], attempts: 0, basis: {} }
    m.rows = [darkRow]
    m.laneRows = [{ lane: 'deepai', dry: true, dryUntil: null }]
    const dark = await mcpPayload(await mcpCall('steer_ticket', { id: 'd1', lane: 'deepai' }))
    expect(dark.isError).toBe(true)
    expect(dark.data.cause).toBe('dark-lane')
    expect(dark.data.boundary.authority).toEqual(expect.arrayContaining(['council', 'owner']))
    expect(dark.data.boundary.remediation.some((r: { permitted: boolean }) => r.permitted)).toBe(true)
    expect(darkRow).toMatchObject({ state: 'ready', lane: 'claude' })
  })
})
