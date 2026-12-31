/** An invited member reads only their own campaigns' rows, from every tool on the member list (cmy8uf9i0011ylcgi930lci04). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const SHA = { mine: 'a'.repeat(64), his: 'b'.repeat(64), path: 'c'.repeat(64) }
const EDGES = [
  { fromNode: 'row:q-mine', toNode: 'goal:courage' }, { fromNode: 'row:b-mine', toNode: 'record:courage' },
  // The link was taken out of this row, but its stored edge lives on.
  { fromNode: 'row:q-moved', toNode: 'goal:courage' }, { fromNode: 'row:q-private', toNode: 'goal:courage' },
]
const memberships = vi.hoisted(() => ({ rows: [] as { status: string; id: string; slug: string }[] }))
const q = (text: string, extra: Record<string, unknown> = {}) => ({ kind: 'questions', q: text, look: true, options: [{ v: 'A', label: 'Yes' }], ...extra })
const ROWS: Record<string, Record<string, unknown>> = {
  'q-mine': q('Which mask?', { goal: 'courage', still: `https://bars-engine.vercel.app/board/stills/sha/${SHA.mine}.png`, more: 'council/callsheets/stills/r1/x.png' }),
  'q-his': q('SECRET about a named person', { still: `https://bars-engine.vercel.app/board/stills/sha/${SHA.his}.png` }),
  'q-moved': q('SECRET moved out'),
  'q-private': q('SECRET private', { goal: 'courage', visibility: 'private' }),
  'b-mine': { kind: 'battles', name: 'Scene', links: [{ to: 'record:courage', kind: 'serves' }], rounds: [{ n: 1, questions: ['q-mine', 'q-his'] }] },
  'b-his': { kind: 'battles', name: 'SECRET battle', rounds: [{ n: 1, questions: ['q-mine', 'q-his'] }] },
}
const ticket = (id: string, goal: string) => ({ id, sourceKey: id, title: id === 't-mine' ? 'Mine' : 'SECRET ticket', brief: 'b', basis: { contract: { goal } },
  lane: 'claude', lanes: ['claude'], state: 'ready', claimedBy: null, attempts: 0, result: null, doneAt: null, leaseUntil: null, createdAt: new Date('2026-12-01') })
const TICKETS = [ticket('t-mine', 'courage'), ticket('t-his', 'other')]
type TicketSql = { strings: readonly string[]; values: unknown[] }
const ticketQueries = vi.hoisted(() => [] as TicketSql[])
let ticketPageRows = TICKETS

vi.mock('@/lib/db', () => ({ db: {
  player: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, roles: where.id === 'p-admin' ? [{ role: { key: 'admin' } }] : [] }) },
  councilMember: { findUnique: async () => ({ playerId: 'p-member', role: 'contributor', status: 'active', revokedAt: null, lanes: ['claude'], permissions: [] }) },
  campaign: { findMany: async ({ where }: { where: { status: { in: string[] } } }) =>
    memberships.rows.filter((m) => where.status.in.includes(m.status)).map(({ id, slug }) => ({ id, slug })) },
  boardEdge: { findMany: async ({ where }: { where: { kind?: string; toNode?: { in: string[] } } }) =>
    (where.kind === 'serves' && where.toNode?.in ? EDGES.filter((e) => where.toNode!.in.includes(e.toNode)) : []) },
  workTicket: { findMany: async () => TICKETS, findUnique: async ({ where }: { where: { id: string } }) => TICKETS.find((t) => t.id === where.id) ?? null },
  $queryRaw: async (query: TemplateStringsArray | TicketSql) => {
    if ('strings' in query) {
      ticketQueries.push(query)
      // Scope filters in listOpen, not the fixture: return both campaigns' tickets.
      const sql = query.strings.join('?')
      const includeBasis = sql.includes('lanes, basis')
      const hasCursor = sql.includes('(created_at, id) >')
      const afterTime = hasCursor ? (query.values.at(-3) as Date).getTime() : -Infinity
      const afterId = hasCursor ? String(query.values.at(-2)) : ''
      const limit = Number(query.values.at(-1))
      return [...ticketPageRows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .filter(t => t.createdAt.getTime() > afterTime || (t.createdAt.getTime() === afterTime && t.id > afterId))
        .slice(0, limit)
        .map(({ id, sourceKey, title, brief, lane, lanes, createdAt, basis }) => ({ id, sourceKey, title, brief, lane, lanes, createdAt, ...(includeBasis ? { basis } : {}) }))
    }
    return query.join('').includes("collection = 'records'") ? []
      : Object.entries(ROWS).map(([doc_id, d]) => ({ collection: 'rows', doc_id, kind: d.kind, q: d.q ?? null, name: d.name ?? null, look: 'true', rounds: d.rounds ?? null, received_at: new Date('2026-12-01') }))
  },
} }))
vi.mock('@/lib/board/store', () => ({
  latestDoc: async (_b: string, c: string, id: string) => (c === 'rows' ? ROWS[id] ?? null : null),
  latestDocs: async () => ({ rows: ROWS }), latestSource: async () => null, latestSavedAt: async () => '2026-12-01T00:00:00.000Z',
  findDocs: async () => [{ docId: 'q-his', title: 'SECRET near miss' }], findDocsPage: async () => ({ hits: [] }), headsAudit: async () => ({}),
}))
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: vi.fn() }))
vi.mock('@/lib/board/picture-store', async (orig) => {
  const { shaFromUrl } = await orig<typeof import('@/lib/board/picture-store')>()
  const pic = (sha: string, path?: string) => ({ sha, type: 'image/png', size: 3, url: `https://bars-engine.vercel.app/board/stills/${path ?? `sha/${sha}.png`}`, ...(path ? { path } : {}) })
  return { shaFromUrl, liftInlinePictures: vi.fn(), storePicture: vi.fn(), MAX_PICTURE_BYTES: 3_000_000, sha256Of: () => 'x',
    listPictures: async () => [pic('a'.repeat(64)), pic('b'.repeat(64)), pic('c'.repeat(64), 'council/callsheets/stills/r1/x.png')],
    readPictureBytes: async () => ({ bytes: new Uint8Array([1, 2, 3]), type: 'image/png' }) }
})

import { createHmac } from 'node:crypto'
import { signJwt } from '@/lib/wa/jwt'
import { MEMBER_READ_TOOLS } from '@/lib/mcp-oauth'
import { POST } from '../route'

const ORIGIN = 'https://bars-engine.vercel.app'
const token = (sub: string) => {
  const key = createHmac('sha256', process.env.MCP_OAUTH_SECRET!).update('bars-engine mcp-oauth v1').digest('base64url')
  const iat = Math.floor(Date.now() / 1000)
  return signJwt({ typ: 'at', sub, cid: 'c', scope: 'council:read', iss: ORIGIN, aud: `${ORIGIN}/api/mcp`, iat, exp: iat + 3600 }, key)
}
const call = async (name: string, args: Record<string, unknown> = {}, sub = 'p-member') => {
  const res = await POST({ nextUrl: { searchParams: new URLSearchParams() }, headers: new Headers({ authorization: `Bearer ${token(sub)}` }),
    json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) } as never)
  const body = await res.json()
  const raw = String(body.result?.content?.[0]?.text ?? '')
  let data: any = raw
  try { data = JSON.parse(raw) } catch { /* words */ }
  return { all: JSON.stringify(body), isError: !!(body.error || body.result?.isError), data, content: body.result?.content }
}
const LIVE = { status: 'LIVE', id: 'camp-1', slug: 'courage' }

beforeEach(() => {
  process.env.COUNCIL_MENU_TOKEN = 'menu'
  process.env.MCP_OAUTH_SECRET = 'test-oauth-secret-16-chars'
  process.env.BARS_PUBLIC_URL = ORIGIN
  memberships.rows = []
  ticketQueries.length = 0
  ticketPageRows = TICKETS
})

/** Every member tool that takes a board id or lists board things, asked for the owner's rows in each way it allows. */
const ASKS: [string, Record<string, unknown>][] = [
  ['list_open', {}], ['read_rows', { ids: ['q-his', 'b-his', 'q-moved', 'q-private', 'none'] }], ['show_look', {}], ['show_look', { id: 'q-his' }],
  ['show_look', { id: 'q-private' }], ['check_visible', { ids: ['q-his'] }], ['list_pictures', {}], ['list_tickets', {}], ['read_ticket', { id: 't-his' }],
  ['ticket_check', { id: 't-his' }], ['read_picture', { sha: SHA.his }], ['read_picture', { id: SHA.his }], ['read_picture', { docId: 'q-his', field: 'still' }],
  ['read_picture', { docId: 'q-mine', field: 'still', sha: SHA.his }], ['read_picture', { docId: 'q-mine', field: 'still', id: SHA.his }],
  ['read_picture', { sha: SHA.mine, id: SHA.his }], ['read_picture', { docId: 'x', field: 'still', collection: 'records' }],
  ['resolve_reference', { id: SHA.his }], ['resolve_reference', { id: 'uaf:anything' }],
]

describe('a member of no campaign', () => {
  it('reads zero questions, battle turns, rows, pictures and tickets', async () => {
    const open = (await call('list_open')).data
    expect(open).toMatchObject({ totalQuestions: 0, questions: [], battleTurns: [], readyTickets: {} })
    expect((await call('read_rows', { ids: ['q-mine'] })).data.docs).toEqual({ 'q-mine': null })
    expect((await call('list_pictures')).data.pictures).toEqual([])
    expect((await call('list_tickets')).data.tickets).toEqual([])
    for (const [t, a] of [['show_look', { id: 'q-mine' }], ['read_picture', { sha: SHA.mine }], ['resolve_reference', { id: SHA.mine }], ['read_ticket', { id: 't-mine' }]] as const)
      expect((await call(t, a)).isError, t).toBe(true)
  })

  it('gains nothing from a membership in a campaign no admin has reviewed (the quiz lets a player write one)', async () => {
    memberships.rows = [{ ...LIVE, status: 'DRAFT' }]
    expect((await call('list_open')).data.totalQuestions).toBe(0)
    expect((await call('read_rows', { ids: ['q-mine'] })).data.docs).toEqual({ 'q-mine': null })
  })
})

describe('a member of one campaign', () => {
  beforeEach(() => { memberships.rows = [LIVE] })

  it('reads that campaign\'s questions, battle turns, rows, pictures and tickets', async () => {
    const open = (await call('list_open')).data
    expect(open.questions.map((x: { id: string }) => x.id)).toEqual(['q-mine'])
    expect(open.totalQuestions).toBe(1)
    expect(open.battleTurns).toEqual([{ battle: 'b-mine', name: 'Scene', round: 1, open: ['q-mine'] }])
    expect(open.readyTickets.claude.tickets.map((t: { title: string }) => t.title)).toEqual(['Mine'])
    expect(open.readyTickets.claude.count).toBe(1)
    expect(open.failed).toBeUndefined()
    expect(ticketQueries).toHaveLength(1)
    const sql = ticketQueries[0].strings.join('?')
    expect(sql).toContain('lanes, basis')
    expect(sql).toContain("FROM work_tickets WHERE (lane <> 'box-execution' AND state = 'ready')")
    expect(sql).toContain('ORDER BY created_at, id LIMIT ?')
    expect(ticketQueries[0].values.at(-1)).toBe(32)
    expect((await call('read_rows', { ids: ['q-mine'] })).data.docs['q-mine'].q).toBe('Which mask?')
    expect((await call('list_pictures')).data.pictures.map((p: { sha: string }) => p.sha)).toEqual([SHA.mine, SHA.path])
    expect((await call('list_tickets')).data.tickets.map((t: { id: string }) => t.id)).toEqual(['t-mine'])
    expect((await call('check_visible', { ids: ['q-mine'] })).data.rows[0]).toMatchObject({ id: 'q-mine', visible: true })
    for (const a of [{ sha: SHA.mine }, { sha: SHA.path }, { docId: 'q-mine', field: 'still' }])
      expect((await call('read_picture', a)).isError, JSON.stringify(a)).toBe(false)
  })

  it('draws the look card without the owner\'s other open looks as fold targets', async () => {
    const look = await call('show_look', { id: 'q-mine' })
    expect(look.isError).toBe(false)
    expect(look.all).toContain('Which mask?')
    expect(look.all).not.toContain('SECRET')
  })

  it('walks past a full page of foreign tickets without counting or showing them', async () => {
    const foreign = Array.from({ length: 32 }, (_, i) => ticket(`t-foreign-${String(i).padStart(2, '0')}`, 'other'))
    ticketPageRows = [...foreign, TICKETS[0]]
    const open = await call('list_open')
    expect(open.isError).toBe(false)
    expect(open.data.failed).toBeUndefined()
    expect(open.data.readyTickets.claude.count).toBe(1)
    expect(open.data.readyTickets.claude.tickets.map((t: { title: string }) => t.title)).toEqual(['Mine'])
    expect(open.all).not.toContain('SECRET')
    expect(ticketQueries).toHaveLength(2)
    expect(ticketQueries[1].strings.join('?')).toContain('AND (created_at, id) > (?, ?)')
    expect(ticketQueries[1].values.slice(-3)).toEqual([foreign[31].createdAt, foreign[31].id, 32])
  })

  it.each(ASKS)('%s %j answers nothing of the owner\'s', async (tool, args) => {
    const r = await call(tool, args)
    expect(r.all).not.toContain('SECRET')
    if (tool === 'read_picture') expect(r.content.some((c: { type: string }) => c.type === 'image')).toBe(false)
    if (tool.startsWith('read_picture') || tool === 'resolve_reference' || tool === 'ticket_check') expect(r.isError).toBe(true)
  })
})

it('every tool on the member list is either checked here or known to answer no board rows', () => {
  const noRows = ['whoami', 'worker_health', 'lane_availability', 'canon_lookup', 'ontology_profile', 'mechanic_eval', 'faces_lens', 'shaman_intake',
    'list_books', 'book_quests', 'book_manifest', 'book_read']
  expect([...new Set([...ASKS.map(([t]) => t), ...noRows])].sort()).toEqual([...MEMBER_READ_TOOLS].sort())
})

it('an admin still reads the whole board', async () => {
  const open = (await call('list_open', {}, 'p-admin')).data
  expect(open.questions.map((x: { id: string }) => x.id).sort()).toEqual(['q-his', 'q-mine', 'q-moved', 'q-private'])
  expect(open.battleTurns).toHaveLength(2)
  expect(open.readyTickets.claude.tickets.map((t: { title: string }) => t.title)).toEqual(['SECRET ticket', 'Mine'])
  expect(open.readyTickets.claude.count).toBe(2)
  expect(open.failed).toBeUndefined()
  expect(ticketQueries).toHaveLength(1)
  expect(ticketQueries[0].strings.join('?')).not.toContain('basis')
  expect(ticketQueries[0].values.at(-1)).toBe(500)
  expect((await call('read_rows', { ids: ['q-his'] }, 'p-admin')).data.docs['q-his'].q).toMatch(/SECRET/)
  expect((await call('list_pictures', {}, 'p-admin')).data.pictures).toHaveLength(3)
  expect((await call('read_picture', { sha: SHA.his }, 'p-admin')).isError).toBe(false)
})
