import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({
  book: { findMany: vi.fn(), findFirst: vi.fn() },
  customBar: { groupBy: vi.fn(), count: vi.fn(), findMany: vi.fn() },
}))
vi.mock('@/lib/db', () => ({ db: dbm }))
vi.mock('@/lib/board/store', () => ({ latestDoc: vi.fn() }))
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
const result = async (res: Response) => {
  const body = await res.json()
  const t = body.result.content[0].text as string
  return { isError: body.result.isError as boolean, text: t, data: body.result.isError ? null : JSON.parse(t) }
}

const helper = { id: 'b1', title: 'The Skilled Helper', author: 'Gerard Egan', slug: 'the-skilled-helper', status: 'analyzed' }
const ilp = { id: 'b2', title: 'Integral Life Practice', author: 'Ken Wilber', slug: 'integral-life-practice', status: 'analyzed' }

describe('board MCP list_books and book_quests', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.COUNCIL_MENU_TOKEN = 'menu'
  })

  it('whoami lists both tools, and a wrong token is refused', async () => {
    expect((await call('list_books', {}, null)).status).toBe(401)
    const { data } = await result(await call('whoami', {}))
    expect(data.tools).toEqual(expect.arrayContaining(['list_books', 'book_quests']))
  })

  it('list_books counts each book\'s quests by status, matched on the bookId marker', async () => {
    dbm.book.findMany.mockResolvedValue([helper, ilp])
    dbm.customBar.groupBy.mockImplementation(async ({ where }: { where: { completionEffects: { contains: string } } }) =>
      where.completionEffects.contains === '"bookId":"b2"'
        ? [{ status: 'active', _count: { _all: 4 } }, { status: 'draft', _count: { _all: 9 } }]
        : [])
    const { isError, data } = await result(await call('list_books', {}))
    expect(isError).toBe(false)
    expect(data.books).toEqual([
      { ...helper, quests: { draft: 0, active: 0, archived: 0, other: 0 } },
      { ...ilp, quests: { draft: 9, active: 4, archived: 0, other: 0 } },
    ])
  })

  it('book_quests finds a book by part of its title and returns its approved quests by default', async () => {
    dbm.book.findFirst.mockResolvedValue(null)
    dbm.book.findMany.mockResolvedValue([helper])
    dbm.customBar.count.mockResolvedValue(1)
    dbm.customBar.findMany.mockResolvedValue([{ id: 'q1', title: 'Listen first', description: 'x'.repeat(400), status: 'active' }])
    const { isError, data } = await result(await call('book_quests', { book: 'skilled helper' }))
    expect(isError).toBe(false)
    expect(data.book.id).toBe('b1')
    expect(data.status).toBe('active')
    expect(data.total).toBe(1)
    expect(data.quests[0].description.length).toBe(281)
    const where = dbm.customBar.findMany.mock.calls[0][0].where
    expect(where).toEqual({ completionEffects: { contains: '"bookId":"b1"' }, status: 'active' })
  })

  it('book_quests with status all drops the status filter', async () => {
    dbm.book.findFirst.mockResolvedValue(ilp)
    dbm.customBar.count.mockResolvedValue(0)
    dbm.customBar.findMany.mockResolvedValue([])
    await call('book_quests', { book: 'integral-life-practice', status: 'all' })
    expect(dbm.customBar.findMany.mock.calls[0][0].where).toEqual({ completionEffects: { contains: '"bookId":"b2"' } })
  })

  it('book_quests names what is wrong: no book, an unclear title, a bad status', async () => {
    expect((await result(await call('book_quests', {}))).isError).toBe(true)

    expect((await result(await call('book_quests', { book: 'b1', status: 'approved' }))).text).toMatch(/draft, active, archived or all/)

    dbm.book.findFirst.mockResolvedValue(null)
    dbm.book.findMany.mockResolvedValueOnce([])
    expect((await result(await call('book_quests', { book: 'nothing' }))).text).toMatch(/no book matches/)

    dbm.book.findMany.mockResolvedValueOnce([helper, ilp])
    const many = await result(await call('book_quests', { book: 'e' }))
    expect(many.isError).toBe(true)
    expect(many.text).toMatch(/more than one book/)
    expect(many.text).toContain('b2')
  })
})
