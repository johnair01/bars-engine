import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  workTicket: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  boardEdge: { findMany: vi.fn().mockResolvedValue([]) },
  workLane: { findMany: vi.fn() },
  player: { findUnique: vi.fn() },
  councilMember: { findUnique: vi.fn() },
}))
const store = vi.hoisted(() => ({ latestDoc: vi.fn(), findDocs: vi.fn(), findDocsPage: vi.fn(), headsAudit: vi.fn(), latestSource: vi.fn().mockResolvedValue(null), latestSavedAt: vi.fn().mockResolvedValue('2026-12-09T12:00:00.000Z') }))
vi.mock('@/lib/db', () => ({ db: dbm }))
vi.mock('@/lib/board/store', () => store)
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: vi.fn() }))
vi.mock('@/lib/board/picture-store', () => ({
  listPictures: vi.fn(), liftInlinePictures: vi.fn(), readPictureBytes: vi.fn(), shaFromUrl: vi.fn(), storePicture: vi.fn(),
}))

import { createHmac } from 'node:crypto'
import { signJwt } from '@/lib/wa/jwt'
import { POST } from '../route'

const ORIGIN = 'https://bars-engine.vercel.app'
function memberToken(playerId = 'p-member', scope = 'council:read'): string {
  const base = process.env.MCP_OAUTH_SECRET || process.env.COUNCIL_MENU_TOKEN || ''
  const key = createHmac('sha256', base).update('bars-engine mcp-oauth v1').digest('base64url')
  const iat = Math.floor(Date.now() / 1000)
  return signJwt({ typ: 'at', sub: playerId, cid: 'test-client', scope, iss: ORIGIN, aud: `${ORIGIN}/api/mcp`, iat, exp: iat + 3600 }, key)
}

const call = (name: string, args: Record<string, unknown>, auth: string | null = 'Bearer menu') => POST({
  nextUrl: { searchParams: new URLSearchParams() },
  headers: new Headers(auth ? { authorization: auth } : {}),
  json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
} as never)
const payload = async (res: Response) => {
  const body = await res.json()
  const raw = body.result.content[0].text as string
  let data: any = raw
  try { data = JSON.parse(raw) } catch { /* error text is not JSON */ }
  return { isError: body.result.isError, data }
}

const row = { kind: 'questions', q: 'Ship it?', options: [{ v: 'A', label: 'A. Yes (recommended)' }, { v: 'B', label: 'B. No' }] }

describe('board MCP read_answers and list_open', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    dbm.workLane.findMany.mockResolvedValue([])
    dbm.boardEdge.findMany.mockResolvedValue([])
    process.env.COUNCIL_MENU_TOKEN = 'menu'
    process.env.MCP_OAUTH_SECRET = 'test-oauth-secret-16-chars'
    process.env.BARS_PUBLIC_URL = ORIGIN // the token names this audience; a local run sets NEXT_PUBLIC_APP_URL to localhost
    dbm.player.findUnique.mockResolvedValue({ id: 'p-member', roles: [] })
    dbm.councilMember.findUnique.mockResolvedValue({
      playerId: 'p-member', role: 'contributor', status: 'active', revokedAt: null, lanes: ['claude'], permissions: [],
    })
  })

  it('lists both tools and refuses a wrong token', async () => {
    expect((await call('whoami', {}, null)).status).toBe(401)
    const { data } = await payload(await call('whoami', {}))
    expect(data.tools).toEqual(expect.arrayContaining(['read_answers', 'list_open']))
  })

  it('read_answers gives his choice, label, steer, source and time, and names open and unknown ids', async () => {
    store.latestDoc.mockImplementation(async (_b: string, collection: string, id: string) => {
      if (collection === 'questions' && id === 'q-done') return { choice: 'A', steer: ' go ', savedAt: '2026-11-13T20:00:00Z', via: 'chat:test' }
      if (collection === 'rows' && (id === 'q-done' || id === 'q-open')) return row
      if (collection === 'resolved' && id === 'questions--q-old') return { decision: 'B', label: 'No', saved_at: '2026-10-01T00:00:00Z' }
      return null
    })
    const { data } = await payload(await call('read_answers', { ids: ['q-done', 'q-open', 'q-old', 'q-none'] }))
    const by = Object.fromEntries(data.answers.map((a: { id: string }) => [a.id, a]))
    expect(by['q-done']).toEqual({ id: 'q-done', state: 'answered', choice: 'A', label: 'Yes', steer: 'go', via: 'chat:test', savedAt: '2026-11-13T20:00:00Z' })
    expect(by['q-open']).toEqual({ id: 'q-open', state: 'open' })
    expect(by['q-old']).toMatchObject({ state: 'answered', choice: 'B', savedAt: '2026-10-01T00:00:00Z' })
    expect(by['q-none']).toEqual({ id: 'q-none', state: 'unknown id' })
  })

  it('read_answers needs ids', async () => {
    const body = await (await call('read_answers', {})).json()
    expect(body.result.isError).toBe(true)
  })

  it('list_open lists unanswered questions, open battle turns and ready tickets per lane with brief and owner', async () => {
    const h = (o: Record<string, unknown>) => ({ kind: null, q: null, name: null, choice: null, choices: null, steer: null,
      deferred: null, rounds: null, saved_at: null, received_at: new Date('2026-11-13T10:00:00Z'), ...o })
    dbm.$queryRaw.mockResolvedValue([
      h({ collection: 'rows', doc_id: 'q-done', kind: 'questions', q: 'a' }),
      h({ collection: 'questions', doc_id: 'q-done', choice: 'A' }),
      h({ collection: 'rows', doc_id: 'q-open', kind: 'questions', q: 'Which look?' }),
      h({ collection: 'rows', doc_id: 'b1', kind: 'battles', name: 'Scene', rounds: [
        { n: 1, questions: ['q-done'] }, { n: 2, questions: ['q-open', 'q-done'] }] }),
    ])
    dbm.workTicket.findMany.mockResolvedValue([
      { sourceKey: 'k1', title: 'T1', brief: 'x'.repeat(700), lane: 'claude', lanes: ['claude', 'freebuff'], createdAt: new Date('2026-11-13T09:00:00Z') },
      { sourceKey: 'k2', title: 'T2', brief: 'short', lane: 'freebuff', lanes: ['freebuff'], createdAt: new Date('2026-11-13T09:30:00Z') },
    ])
    const { data } = await payload(await call('list_open', {}))
    expect(data.questions.map((q: { id: string }) => q.id)).toEqual(['q-open'])
    expect(data.battleTurns).toEqual([{ battle: 'b1', name: 'Scene', round: 2, open: ['q-open'] }])
    expect(data.readyTickets.claude.tickets[0]).toMatchObject({ owner: 'claude', title: 'T1' })
    expect(data.readyTickets.claude.tickets[0].brief.length).toBeLessThan(700)
    expect(data.readyTickets.freebuff.count).toBe(1)
    expect(dbm.workTicket.findMany.mock.calls[0][0].where).toEqual({ lane: { not: 'box-execution' }, state: 'ready' })
  })

  it('find_records searches the records collection by default and read_rows offers near ids on a miss', async () => {
    const hit = { docId: 'foundry-inheritance-001-sit-stand', title: 'Foundry Inheritance 001 — Sit / Stand', kind: 'research',
      status: 'draft', path: 'council/research/foundry-inheritance-001-sit-stand.md', snippet: '# Foundry', score: 12 }
    store.findDocs.mockResolvedValue([hit])
    store.findDocsPage.mockResolvedValue({ hits: [hit], truncated: false, next: null, servedFrom: 'board_doc_heads' })
    const found = await payload(await call('find_records', { query: 'foundry inheritance sit stand', status: 'draft' }))
    expect(store.findDocsPage).toHaveBeenCalledWith('council', 'records',
      { query: 'foundry inheritance sit stand', kind: undefined, status: 'draft', limit: undefined })
    expect(found.data).toMatchObject({ collection: 'records', count: 1, servedFrom: 'board_doc_heads', hits: [hit] })
    expect(found.data.headsAudit).toBeUndefined()
    store.headsAudit.mockResolvedValue({ board: 'council', headRows: 5, distinctDocsInSaves: 5, missingHeads: 0, orphanHeads: 0 })
    const audited = await payload(await call('find_records', { audit: true, limit: 1 }))
    expect(audited.data.headsAudit).toMatchObject({ headRows: 5, missingHeads: 0 })

    store.latestDoc.mockResolvedValue(null)
    const miss = await payload(await call('read_rows', { ids: ['foundry-inheritance-001'], collection: 'records' }))
    expect(miss.data.docs).toEqual({ 'foundry-inheritance-001': null })
    expect(miss.data.didYouMean).toEqual({ 'foundry-inheritance-001': [hit] })
  })

  it('read_rows answers no suggestions when the id is found or nothing is near', async () => {
    store.latestDoc.mockResolvedValue({ kind: 'research' })
    store.latestSavedAt.mockResolvedValue('2026-12-09T12:00:00.000Z')
    const read = (await payload(await call('read_rows', { ids: ['a'] }))).data
    expect(read).not.toHaveProperty('didYouMean')
    expect(read.savedAt).toEqual({ a: '2026-12-09T12:00:00.000Z' })
    store.latestDoc.mockResolvedValue(null)
    store.findDocs.mockResolvedValue([])
    expect((await payload(await call('read_rows', { ids: ['zzz'] }))).data).not.toHaveProperty('didYouMean')
  })

  it('find_records answers an error result, not a crash, when the search fails', async () => {
    store.findDocsPage.mockRejectedValue(new Error('function left(text, bigint) does not exist'))
    const body = await (await call('find_records', { query: 'sit stand' })).json()
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('find_records could not search records')
  })

  it('keeps public tool names unique, with no new steer or recovery tool', async () => {
    const res = await POST({ nextUrl: { searchParams: new URLSearchParams() }, headers: new Headers({ authorization: 'Bearer menu' }),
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
    dbm.workLane.findMany.mockResolvedValue([])
    dbm.workTicket.findUnique.mockResolvedValue(held)
    dbm.workTicket.findMany.mockResolvedValue([held])
    dbm.workTicket.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(held, data); return held })
    const read = await payload(await call('read_ticket', { id: 'h1' }))
    expect(read.data.boundary).toMatchObject({ cause: 'circuit-breaker', evidence: { attempts: 3, maxAttempts: 3, recoveries: 0 } })
    expect(read.data.boundary.remediation.length).toBeGreaterThan(0)
    expect(read.data.boundary.verification.length).toBeGreaterThan(0)
    expect(String(read.data.boundary.continuation)).toMatch(/claim/i)
    const listed = await payload(await call('list_tickets', {}))
    expect(listed.data.tickets[0].boundary.cause).toBe('circuit-breaker')

    const moved = await payload(await call('steer_ticket', { id: 'h1', lane: 'claude' }))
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
    dbm.workLane.findMany.mockResolvedValue([])
    dbm.workTicket.findUnique.mockResolvedValue(activeRow)
    const active = await payload(await call('steer_ticket', { id: 'c1', lane: 'freebuff' }))
    expect(active.isError).toBe(true)
    expect(active.data.cause).toBe('active-claim')
    expect(active.data.boundary.remediation.some((r: { action: string; permitted: boolean }) => r.action === 'release' && r.permitted)).toBe(true)
    expect(activeRow).toMatchObject({ state: 'claimed', lane: 'claude', attempts: 1 })

    const darkRow = { id: 'd1', state: 'ready', lane: 'claude', lanes: ['claude', 'freebuff'], attempts: 0, basis: {} }
    dbm.workTicket.findUnique.mockResolvedValue(darkRow)
    dbm.workLane.findMany.mockResolvedValue([{ lane: 'freebuff', dry: true, dryUntil: null }])
    const dark = await payload(await call('steer_ticket', { id: 'd1', lane: 'freebuff' }))
    expect(dark.isError).toBe(true)
    expect(dark.data.cause).toBe('dark-lane')
    expect(dark.data.boundary.authority).toEqual(expect.arrayContaining(['council', 'owner']))
    expect(dark.data.boundary.remediation.some((r: { permitted: boolean }) => r.permitted)).toBe(true)
    expect(darkRow).toMatchObject({ state: 'ready', lane: 'claude' })
  })
})

describe('invited member private-reference and ticket scope', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    dbm.workLane.findMany.mockResolvedValue([])
    dbm.boardEdge.findMany.mockResolvedValue([])
    process.env.COUNCIL_MENU_TOKEN = 'menu'
    process.env.MCP_OAUTH_SECRET = 'test-oauth-secret-16-chars'
    process.env.BARS_PUBLIC_URL = ORIGIN // the token names this audience; a local run sets NEXT_PUBLIC_APP_URL to localhost
    dbm.player.findUnique.mockResolvedValue({ id: 'p-member', roles: [] })
    dbm.councilMember.findUnique.mockResolvedValue({
      playerId: 'p-member', role: 'contributor', status: 'active', revokedAt: null, lanes: ['claude'], permissions: [],
    })
  })

  it('refuses read_rows on records for an invited member, but allows board rows', async () => {
    const id = memberToken()
    const body = await (await call('read_rows', { ids: ['foundry-image-001'], collection: 'records' }, `Bearer ${id}`)).json()
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toMatch(/collection "rows"/)

    store.latestDoc.mockResolvedValue({ kind: 'positions' })
    store.latestSavedAt.mockResolvedValue('2026-12-18T12:00:00.000Z')
    const rows = await payload(await call('read_rows', { ids: ['row-1'] }, `Bearer ${id}`))
    expect(rows.isError).toBe(false)
    expect(rows.data.docs).toEqual({ 'row-1': { kind: 'positions' } })
  })

  it('filters private /refs/ pictures from list_pictures for an invited member', async () => {
    const ps = await import('@/lib/board/picture-store')
    ;(ps.listPictures as ReturnType<typeof vi.fn>).mockResolvedValue([
      { sha: 'a'.repeat(64), type: 'image/png', size: 10, url: 'https://bars-engine.vercel.app/board/stills/sha/' + 'a'.repeat(64) + '.png', round: 'round-1' },
      { sha: 'b'.repeat(64), type: 'image/png', size: 11, url: 'https://bars-engine.vercel.app/board/refs/council/callsheets/stills/round-1/refs/x.png', path: 'council/callsheets/stills/round-1/refs/x.png', round: 'round-1' },
      { sha: 'c'.repeat(64), type: 'image/png', size: 12, url: 'https://bars-engine.vercel.app/board/refs/sha/' + 'c'.repeat(64) + '.png', round: 'refs' },
    ])
    const res = await payload(await call('list_pictures', {}, `Bearer ${memberToken()}`))
    expect(res.isError).toBe(false)
    expect((res.data.pictures as { sha: string }[]).map((p) => p.sha)).toEqual(['a'.repeat(64)])
  })

  it('lists only tickets in the member granted lanes and hides personal tickets by default', async () => {
    dbm.workTicket.findMany.mockResolvedValue([
      { id: 't-claude', title: 'Scoped lane', brief: 'b', basis: {}, lane: 'claude', lanes: ['claude'], state: 'ready', claimedBy: null, attempts: 0, result: null, createdAt: new Date() },
      { id: 't-free', title: 'Other lane', brief: 'b', basis: {}, lane: 'freebuff', lanes: ['freebuff'], state: 'ready', claimedBy: null, attempts: 0, result: null, createdAt: new Date() },
      { id: 't-personal', title: 'Personal', brief: 'b', basis: { personal: true }, lane: 'claude', lanes: ['claude'], state: 'ready', claimedBy: null, attempts: 0, result: null, createdAt: new Date() },
    ])
    const res = await payload(await call('list_tickets', {}, `Bearer ${memberToken()}`))
    expect(res.isError).toBe(false)
    const ids = (res.data.tickets as { id: string }[]).map((t) => t.id)
    expect(ids).toEqual(['t-claude'])
    expect(JSON.stringify(dbm.workTicket.findMany.mock.calls[0][0].where)).toContain('hasSome')
  })

  it('keeps reading past filtered personal tickets so a small page does not end early', async () => {
    const ticket = (id: string, basis: Record<string, unknown>) => ({
      id, title: id, brief: 'b', basis, lane: 'claude', lanes: ['claude'], state: 'ready',
      claimedBy: null, attempts: 0, result: null, createdAt: new Date(),
    })
    dbm.workTicket.findMany
      .mockResolvedValueOnce([ticket('t-personal', { personal: true }), ticket('t-newer', {})])
      .mockResolvedValueOnce([ticket('t-older', {})])

    const res = await payload(await call('list_tickets', { limit: 1 }, `Bearer ${memberToken()}`))

    expect(res.isError).toBe(false)
    expect((res.data.tickets as { id: string }[]).map((t) => t.id)).toEqual(['t-newer'])
    expect(res.data.next).toBe('t-newer')
    expect(dbm.workTicket.findMany).toHaveBeenCalledTimes(2)
    expect(dbm.workTicket.findMany.mock.calls[1][0]).toMatchObject({ cursor: { id: 't-newer' }, skip: 1, take: 2 })
  })

  it('allows read_ticket and ticket_check in scope and refuses personal or out-of-scope tickets', async () => {
    const tickets: Record<string, Record<string, unknown>> = {
      't-claude': { id: 't-claude', title: 'Scoped', brief: 'b', basis: {}, lane: 'claude', lanes: ['claude'], state: 'ready', result: null, doneAt: null, claimedBy: null, attempts: 0, createdAt: new Date() },
      't-free': { id: 't-free', title: 'Other', brief: 'b', basis: {}, lane: 'freebuff', lanes: ['freebuff'], state: 'ready', result: null, doneAt: null, claimedBy: null, attempts: 0, createdAt: new Date() },
      't-personal': { id: 't-personal', title: 'Personal', brief: 'b', basis: { personal: true }, lane: 'claude', lanes: ['claude'], state: 'ready', result: null, doneAt: null, claimedBy: null, attempts: 0, createdAt: new Date() },
    }
    dbm.workTicket.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => tickets[where.id] ?? null)
    const token = `Bearer ${memberToken()}`

    const allowed = await payload(await call('read_ticket', { id: 't-claude' }, token))
    expect(allowed.isError).toBe(false)
    expect((allowed.data.ticket as { id: string }).id).toBe('t-claude')
    const checked = await payload(await call('ticket_check', { id: 't-claude' }, token))
    expect(checked.isError).toBe(false)

    const outOfScope = await payload(await call('read_ticket', { id: 't-free' }, token))
    expect(outOfScope.isError).toBe(true)
    const personal = await payload(await call('read_ticket', { id: 't-personal' }, token))
    expect(personal.isError).toBe(true)
    expect(JSON.stringify(personal.data ?? '')).toMatch(/personal/)
    const personalCheck = await payload(await call('ticket_check', { id: 't-personal' }, token))
    expect(personalCheck.isError).toBe(true)
  })

  it('allows a personal ticket when the membership grants personal_tickets', async () => {
    dbm.councilMember.findUnique.mockResolvedValue({
      playerId: 'p-member', role: 'contributor', status: 'active', revokedAt: null, lanes: ['claude'], permissions: ['personal_tickets'],
    })
    dbm.workTicket.findUnique.mockResolvedValue({
      id: 't-personal', title: 'Personal', brief: 'b', basis: { personal: true }, lane: 'claude', lanes: ['claude'], state: 'ready', result: null, doneAt: null, claimedBy: null, attempts: 0, createdAt: new Date(),
    })
    const res = await payload(await call('read_ticket', { id: 't-personal' }, `Bearer ${memberToken()}`))
    expect(res.isError).toBe(false)
  })
})
