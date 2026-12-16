import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ owner: vi.fn(), doc: vi.fn(), answers: vi.fn(), neighbours: vi.fn(), tickets: vi.fn() }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: m.owner }))
vi.mock('@/lib/board/store', () => ({ latestDoc: m.doc }))
vi.mock('@/lib/board/mcp-reads', () => ({ readAnswers: m.answers }))
vi.mock('@/lib/board/edges-db', () => ({ neighbours: m.neighbours }))
vi.mock('@/lib/db', () => ({ db: { workTicket: { findMany: m.tickets } } }))
import { GET } from '../route'
const req = (id: string) => ({ nextUrl: { searchParams: new URLSearchParams({ row: id }) } }) as never
describe('question trajectory projection', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    m.owner.mockResolvedValue(true)
    m.doc.mockImplementation(async (_board, collection, id) => collection === 'rows' ? { kind: 'questions', q: id } : { title: id })
    m.answers.mockImplementation(async ids => ids.map((id: string) => ({ id, state: id === 'original' ? 'answered' : 'open' })))
    m.neighbours.mockResolvedValue([])
    m.tickets.mockResolvedValue([])
  })
  it('does not read private graph data without the owner', async () => {
    m.owner.mockResolvedValue(false)
    expect((await GET(req('original'))).status).toBe(401)
    expect(m.doc).not.toHaveBeenCalled()
    expect(m.neighbours).not.toHaveBeenCalled()
  })
  it('rejects invalid identifiers', async () => {
    expect((await GET(req('../x'))).status).toBe(400)
    expect(m.doc).not.toHaveBeenCalled()
  })
  it('does not imply absence of work from missing edges', async () => {
    const response = await GET(req('original'))
    const data = await response.json()
    expect(data.tickets).toEqual([])
    expect(data.note).toContain('unknown, not no work')
  })
  it('recovers the original ticket and cited follow-up, without treating citations as production', async () => {
    const edge = (node: string, kind: string) => ({ node, kind, direction: 'in', source: 'test' })
    m.neighbours.mockImplementation(async (node, opts) => node === 'row:original'
      ? opts.kind === 'answers' ? [edge('ticket:one', 'answers')] : [edge('record:composition','cites'), edge('record:unrelated','cites')]
      : node === 'record:composition'
      ? [edge('ticket:one','cites'),edge('ticket:dependency','cites'),edge('row:follow-up','cites'),edge('record:artifact','cites')]
      : [edge('ticket:unrelated','cites')])
    m.tickets.mockResolvedValue([{ id: 'one', state: 'done', result: 'Earlier work recovered' }, { id: 'dependency', state: 'ready', result: null }])
    const data = await (await GET(req('original'))).json()
    expect(data.tickets.map((t: { relation: string }) => t.relation)).toEqual(['answers','cited'])
    expect(data.relatedQuestions).toEqual([{ id: 'follow-up', state: 'open' }])
    expect(data.records.some((r: { id: string }) => r.id === 'artifact')).toBe(true)
    expect(data.compositions).toHaveLength(1)
    expect(m.tickets.mock.calls[0][0].where).toEqual({ id: { in: ['one','dependency'] }, lane: { not: 'box-execution' } })
    expect(data.note).toContain('not outcome acceptance')
  })
})
