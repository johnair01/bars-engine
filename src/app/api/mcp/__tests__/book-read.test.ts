import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildEdition, joinPages, sha256 } from '@/lib/book-foundry/edition'
import { READ_ONLY_TOOLS, SCOPE_READ, toolAllowedFor } from '@/lib/mcp-oauth'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({
  book: { findMany: vi.fn(), findFirst: vi.fn() },
  bookSection: { findMany: vi.fn() },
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

// A small authorized fixture: four pages, the last one the book's tail.
const pages = Array.from({ length: 4 }, (_, i) =>
  Array.from({ length: 40 }, (_, j) => `Page ${i + 1} line ${j + 1}: practice, capture, campaign.`).join('\n'))
pages[3] += '\nTHE LAST LINE OF THE BOOK.'
const { text, pageStarts } = joinPages(pages)
const sourceBytes = new TextEncoder().encode('%PDF fixture: the published edition')
const edition = buildEdition({ sourceBytes, text, pageStarts, pageCount: 4, extractor: 'pdf-parse-new', extractedAt: '2026-12-02T00:00:00Z' })

type FixtureBook = { id: string; title: string; author: string | null; slug: string; status: string; bookOrigin: string; extractedText: string; metadataJson: string }
const published: FixtureBook = {
  id: 'pub1', title: 'Fixture Book', author: 'A. Author', slug: 'fixture-book', status: 'extracted', bookOrigin: 'library_ingested',
  extractedText: text,
  metadataJson: JSON.stringify({ pageCount: 4, praxis: { kept: true }, edition }),
}
const legacy: FixtureBook = {
  id: 'old1', title: 'Fixture Book (old draft)', author: null, slug: 'fixture-old', status: 'analyzed', bookOrigin: 'library_ingested',
  extractedText: 'An earlier draft.\nShort.',
  metadataJson: JSON.stringify({ pageCount: 1, toc: { method: 'heuristic', entries: [{ title: 'Intro', level: 'section', charStart: 0, charEnd: 17 }] } }),
}

function serve(...books: FixtureBook[]) {
  dbm.book.findFirst.mockImplementation(async ({ where }: { where: { OR: Array<{ id?: string; slug?: string }> } }) =>
    books.find((b) => where.OR.some((w) => w.id === b.id || w.slug === b.slug)) ?? null)
  dbm.bookSection.findMany.mockResolvedValue([])
}

describe('board MCP book_manifest and book_read', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.COUNCIL_MENU_TOKEN = 'menu'
  })

  it('refuses a caller without the token, and lists both tools for one with it', async () => {
    expect((await call('book_read', { book: 'pub1', edition: edition.textSha256 }, null)).status).toBe(401)
    expect((await call('book_manifest', { book: 'pub1' }, 'Bearer wrong')).status).toBe(401)
    const { data } = await result(await call('whoami', {}))
    expect(data.tools).toEqual(expect.arrayContaining(['book_manifest', 'book_read']))
  })

  it('is open to a read-only grant, which only an admin can approve', () => {
    expect(READ_ONLY_TOOLS).toEqual(expect.arrayContaining(['book_manifest', 'book_read']))
    expect(toolAllowedFor(SCOPE_READ, 'book_read')).toBe(true)
  })

  it('manifest names the edition and plan, never the text', async () => {
    serve(published, legacy)
    const { isError, data, text: raw } = await result(await call('book_manifest', { book: 'fixture-book', expect_source_sha256: sha256(sourceBytes) }))
    expect(isError).toBe(false)
    expect(data.book).toMatchObject({ id: 'pub1', slug: 'fixture-book' })
    expect(data.edition).toMatchObject({
      recorded: true, sourceSha256: sha256(sourceBytes), pageCount: 4, pageMap: true, textSha256: sha256(text), sourceMatchesExpected: true,
    })
    expect(data.text).toEqual({ present: true, chars: text.length, sha256: sha256(text), matchesEdition: true })
    expect(data.readable).toBe(true)
    expect(data.read).toMatchObject({ tool: 'book_read', edition: sha256(text), pages: 4 })
    expect(raw).not.toContain('practice, capture, campaign')

    const wrong = await result(await call('book_manifest', { book: 'pub1', expect_source_sha256: sha256('another file') }))
    expect(wrong.data.edition.sourceMatchesExpected).toBe(false)
  })

  it('manifest marks a legacy book as unproven and changes nothing', async () => {
    serve(published, legacy)
    const { data } = await result(await call('book_manifest', { book: 'old1' }))
    expect(data.edition).toEqual({ recorded: false })
    expect(data.readable).toBe(true)
    expect(data.notes.join(' ')).toMatch(/before editions were recorded/)
    expect(data.toc.entries[0]).toMatchObject({ title: 'Intro', charStart: 0, page: null })
    expect(Object.keys(dbm.book)).toEqual(['findMany', 'findFirst'])
  })

  it('needs an exact id or slug, not part of a title', async () => {
    serve(published)
    const r = await result(await call('book_manifest', { book: 'Fixture' }))
    expect(r.isError).toBe(true)
    expect(r.text).toMatch(/exact id or slug/)
  })

  it('reads the whole book in order through the tail, and the pieces rebuild the text', async () => {
    serve(published)
    const got: string[] = []
    let offset = 0
    let last: Record<string, unknown> = {}
    for (let i = 0; i < 100; i++) {
      const { isError, data, text: raw } = await result(await call('book_read', { book: 'pub1', edition: edition.textSha256, offset, max_chars: 1000 }))
      expect(isError, raw).toBe(false)
      expect(data.range.start).toBe(offset)
      expect(data.chunkSha256).toBe(sha256(data.text))
      got.push(data.text)
      last = data
      if (!data.next) break
      offset = data.next.offset
    }
    expect(got.join('')).toBe(text)
    expect(last).toMatchObject({ reachedEndOfBook: true, truncated: false, next: null, pages: { to: 4 } })
    expect(last.coverage).toEqual({ throughChar: text.length, totalChars: text.length, percent: 100 })
    expect(String(last.text).endsWith('THE LAST LINE OF THE BOOK.')).toBe(true)
  })

  it('reads whole pages by number', async () => {
    serve(published)
    const { data } = await result(await call('book_read', { book: 'pub1', edition: edition.textSha256.slice(0, 16), pages: { from: 4, to: 4 }, max_chars: 40000 }))
    expect(data.text).toBe(text.slice(pageStarts[3]))
    expect(data.pages).toEqual({ from: 4, to: 4 })
    expect(data.reachedEndOfBook).toBe(true)
  })

  it('refuses a read without an edition, of another edition, or of text that changed after its edition was recorded', async () => {
    serve(published, legacy)
    expect((await result(await call('book_read', { book: 'pub1' }))).text).toMatch(/needs edition/)
    const other = await result(await call('book_read', { book: 'pub1', edition: sha256('another edition') }))
    expect(other.isError).toBe(true)
    expect(other.text).toContain(sha256(text))
    const crossed = await result(await call('book_read', { book: 'old1', edition: edition.textSha256 }))
    expect(crossed.isError).toBe(true)

    serve({ ...published, extractedText: text + ' edited' })
    const drift = await result(await call('book_read', { book: 'pub1', edition: edition.textSha256 }))
    expect(drift.isError).toBe(true)
    expect(drift.text).toMatch(/changed after its edition was recorded/)
    const m = await result(await call('book_manifest', { book: 'pub1' }))
    expect(m.data).toMatchObject({ readable: false, read: null, text: { matchesEdition: false } })
  })

  it('reads a legacy book by its live text hash', async () => {
    serve(legacy)
    const { data } = await result(await call('book_read', { book: 'fixture-old', edition: sha256(legacy.extractedText) }))
    expect(data.text).toBe(legacy.extractedText)
    expect(data.edition).toEqual({ textSha256: sha256(legacy.extractedText), sourceSha256: null, recorded: false })
    expect(data.pages).toBeNull()
  })
})
