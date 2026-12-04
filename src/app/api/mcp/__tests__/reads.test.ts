import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({ $queryRaw: vi.fn(), workTicket: { findMany: vi.fn() } }))
const store = vi.hoisted(() => ({ latestDoc: vi.fn(), findDocs: vi.fn(), findResearch: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: dbm }))
vi.mock('@/lib/board/store', () => store)
vi.mock('@/lib/board/session-write', () => ({ sessionWrite: vi.fn() }))
vi.mock('@/lib/board/picture-store', () => ({
  listPictures: vi.fn(), liftInlinePictures: vi.fn(), readPictureBytes: vi.fn(), shaFromUrl: vi.fn(), storePicture: vi.fn(),
}))

import { POST } from '../route'

const call = (name: string, args: Record<string, unknown>, auth: string | null = 'Bearer menu') => POST({
  nextUrl: { searchParams: new URLSearchParams() },
  headers: new Headers(auth ? { authorization: auth } : {}),
  json: async () => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
} as never)
const payload = async (res: Response) => {
  const body = await res.json()
  return { isError: body.result.isError, data: JSON.parse(body.result.content[0].text) }
}

const row = { kind: 'questions', q: 'Ship it?', options: [{ v: 'A', label: 'A. Yes (recommended)' }, { v: 'B', label: 'B. No' }] }

describe('board MCP read_answers and list_open', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.COUNCIL_MENU_TOKEN = 'menu'
  })

  it('lists both tools and refuses a wrong token', async () => {
    expect((await call('whoami', {}, null)).status).toBe(401)
    const { data } = await payload(await call('whoami', {}))
    expect(data.tools).toEqual(expect.arrayContaining(['read_answers', 'list_open']))
  })

  it('read_answers gives his choice, label, steer and time, and names open and unknown ids', async () => {
    store.latestDoc.mockImplementation(async (_b: string, collection: string, id: string) => {
      if (collection === 'questions' && id === 'q-done') return { choice: 'A', steer: ' go ', savedAt: '2026-11-13T20:00:00Z' }
      if (collection === 'rows' && (id === 'q-done' || id === 'q-open')) return row
      if (collection === 'resolved' && id === 'questions--q-old') return { decision: 'B', label: 'No', saved_at: '2026-10-01T00:00:00Z' }
      return null
    })
    const { data } = await payload(await call('read_answers', { ids: ['q-done', 'q-open', 'q-old', 'q-none'] }))
    const by = Object.fromEntries(data.answers.map((a: { id: string }) => [a.id, a]))
    expect(by['q-done']).toEqual({ id: 'q-done', state: 'answered', choice: 'A', label: 'Yes', steer: 'go', savedAt: '2026-11-13T20:00:00Z' })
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
    const found = await payload(await call('find_records', { query: 'foundry inheritance sit stand', status: 'draft' }))
    expect(store.findDocs).toHaveBeenCalledWith('council', 'records',
      { query: 'foundry inheritance sit stand', kind: undefined, status: 'draft', limit: undefined })
    expect(found.data).toMatchObject({ collection: 'records', count: 1, hits: [hit] })

    store.latestDoc.mockResolvedValue(null)
    const miss = await payload(await call('read_rows', { ids: ['foundry-inheritance-001'], collection: 'records' }))
    expect(miss.data.docs).toEqual({ 'foundry-inheritance-001': null })
    expect(miss.data.didYouMean).toEqual({ 'foundry-inheritance-001': [hit] })
  })

  it('read_rows answers no suggestions when the id is found or nothing is near', async () => {
    store.latestDoc.mockResolvedValue({ kind: 'research' })
    expect((await payload(await call('read_rows', { ids: ['a'] }))).data).not.toHaveProperty('didYouMean')
    store.latestDoc.mockResolvedValue(null)
    store.findDocs.mockResolvedValue([])
    expect((await payload(await call('read_rows', { ids: ['zzz'] }))).data).not.toHaveProperty('didYouMean')
  })

  it('find_records answers an error result, not a crash, when the search fails', async () => {
    store.findDocs.mockRejectedValue(new Error('function left(text, bigint) does not exist'))
    const body = await (await call('find_records', { query: 'sit stand' })).json()
    expect(body.result.isError).toBe(true)
    expect(body.result.content[0].text).toContain('find_records could not search records')
  })
})

describe('context foundry compact search', () => {
  beforeEach(() => { vi.resetAllMocks(); process.env.COUNCIL_MENU_TOKEN = 'menu' })
  it('keeps ranking, draft status and pagination, with explicit expansion', async () => {
    const first = { id: 'seat', title: 'Sit / Stand', status: 'draft', score: 0.9, excerpt: 'original evidence' }
    store.findResearch.mockResolvedValue([first, { ...first, id: 'other', score: 0.2 }])
    const legacy = await payload(await call('search_research', { query: 'seat', limit: 1 }))
    const compact = await payload(await call('search_research', { query: 'seat', limit: 1, resolution: 'compact' }))
    expect(legacy.data).toEqual({ records: [first], nextOffset: 1 })
    expect(compact.data).toEqual({ records: [{ id: 'seat', title: 'Sit / Stand', status: 'draft', score: 0.9 }], nextOffset: 1, expand: 'read_rows:records' })
    expect(store.findResearch).toHaveBeenCalledWith('seat', 2, 0)
    expect((await call('search_research', { resolution: 'compact' }, null)).status).toBe(401)
  })
})

describe('compact connection profile', () => {
  beforeEach(() => { vi.resetAllMocks(); process.env.COUNCIL_MENU_TOKEN = 'menu' })
  const compactRpc = (method: string, params: Record<string, unknown> = {}, auth: string | null = 'Bearer menu') => POST({
    nextUrl: { searchParams: new URLSearchParams('profile=compact') },
    headers: new Headers(auth ? { authorization: auth } : {}),
    json: async () => ({ jsonrpc: '2.0', id: 1, method, params }),
  } as never)
  it('exposes seven bounded read tools and denies hidden calls', async () => {
    const listed = await (await compactRpc('tools/list')).json()
    expect(listed.result.tools.map((t: { name: string }) => t.name).sort()).toEqual(['search_research','read_rows','ontology_profile','pipeline_status','pipeline_next','list_tickets','discover_instruments'].sort())
    const denied = await (await compactRpc('tools/call', { name: 'post_rows', arguments: {} })).json()
    expect(denied.error.code).toBe(-32602)
    expect((await compactRpc('tools/list', {}, null)).status).toBe(401)
  })
  it('defaults search to compact and three results; permits explicit expansion', async () => {
    const record = { id: 'seat', title: 'Seat', status: 'draft', score: 1, excerpt: 'evidence' }
    store.findResearch.mockResolvedValue([record])
    const params = { name: 'search_research', arguments: { query: 'seat' } }
    const result = await payload(await compactRpc('tools/call', params))
    expect(result.data.records[0]).not.toHaveProperty('excerpt')
    expect(store.findResearch).toHaveBeenCalledWith('seat', 4, 0)
    const full = await payload(await compactRpc('tools/call', { ...params, arguments: { query: 'seat', resolution: 'standard' } }))
    expect(full.data.records[0]).toEqual(record)
  })
})

describe('instrument catalog discovery', () => {
  beforeEach(() => { vi.resetAllMocks(); process.env.COUNCIL_MENU_TOKEN = 'menu' })
  it('finds canonical instruments without claiming execution authority', async () => {
    const { data } = await payload(await call('discover_instruments', { query: 'synthetic evidence' }))
    expect(data.source).toBe('tools/foundry/ops/registry.json')
    expect(data.operations).toHaveLength(1)
    expect(data.operations[0]).toMatchObject({ id: 'foundry/instrument-use@1', activation: 'pending trusted installer and worker integration', invocation: 'not exposed by this discovery tool' })
    expect(data.operations[0]).not.toHaveProperty('entry')
  })
})
