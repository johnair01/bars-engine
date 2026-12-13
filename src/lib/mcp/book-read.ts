/**
 * Book Foundry reads for the board's MCP server: one book's edition manifest, and its text one bounded window at a time.
 *
 * Both read Admin Books' own record (Book.extractedText and Book.metadataJson) and nothing else: no file path, no
 * source URL, no other table's text. A book is named exactly, by id or slug, never by part of a title, and a read names
 * the edition by its text hash, so a reader can never mix two editions or keep going after the text changed.
 *
 * The MCP endpoint admits only the council token and OAuth grants that an admin approved
 * (src/app/api/mcp/oauth/authorize/route.ts), so only admins and the council's agents reach these.
 * Spec: .specify/specs/book-foundry-mcp/spec.md
 */
import { db } from '@/lib/db'
import {
  DEFAULT_READ_CHARS,
  MAX_READ_CHARS,
  MIN_HASH_PREFIX,
  editionFromMetadata,
  editionMatches,
  pageAt,
  readWindow,
  sha256,
  type BookEdition,
} from '@/lib/book-foundry/edition'

const HEX64 = /^[0-9a-f]{64}$/
const MAX_TOC_ENTRIES = 400
const MAX_SECTIONS = 400

type BookRow = {
  id: string
  title: string
  author: string | null
  slug: string
  status: string
  bookOrigin: string
  extractedText: string | null
  metadataJson: string | null
}

async function findExact(key: unknown): Promise<BookRow | { error: string }> {
  const k = typeof key === 'string' ? key.trim() : ''
  if (!k) return { error: 'name the book by its exact id or slug (list_books gives both)' }
  const book = await db.book.findFirst({
    where: { OR: [{ id: k }, { slug: k }] },
    select: {
      id: true, title: true, author: true, slug: true, status: true, bookOrigin: true, extractedText: true, metadataJson: true,
    },
  })
  return book ?? { error: `no book has the id or slug "${k}"; reads need an exact id or slug, not part of a title` }
}

type TocEntry = { title?: unknown; level?: unknown; charStart?: unknown; charEnd?: unknown }

function tocOf(metadataJson: string | null): { method: string; entries: TocEntry[] } | null {
  if (!metadataJson) return null
  try {
    const toc = JSON.parse(metadataJson)?.toc
    if (!toc || !Array.isArray(toc.entries)) return null
    return { method: typeof toc.method === 'string' ? toc.method : 'unknown', entries: toc.entries as TocEntry[] }
  } catch {
    return null
  }
}

/** The state of one book's text: what edition it is, whether that record still matches the stored text. */
function editionState(book: BookRow) {
  const text = book.extractedText ?? ''
  const edition = editionFromMetadata(book.metadataJson)
  const liveSha = text ? sha256(text) : null
  const drift = edition !== null && liveSha !== null && (edition.textSha256 !== liveSha || edition.textChars !== text.length)
  return { text, edition, liveSha, drift }
}

export type ManifestArgs = { book?: unknown; expect_source_sha256?: unknown }

/** One book's identity, edition, coverage plan and named parts; never its text. */
export async function bookManifest(args: ManifestArgs) {
  const found = await findExact(args.book)
  if ('error' in found) return found
  const book = found
  const { text, edition, liveSha, drift } = editionState(book)

  const expect = typeof args.expect_source_sha256 === 'string' ? args.expect_source_sha256.trim().toLowerCase() : ''
  if (expect && !HEX64.test(expect)) return { error: 'expect_source_sha256 must be a full 64-character SHA-256 in hex' }

  const notes: string[] = []
  if (!text) notes.push('No extracted text is stored, so nothing can be read. An admin runs Extract Text in Admin Books.')
  if (text && !edition) {
    notes.push('This text was extracted before editions were recorded: there is no source-file hash and no page map. ' +
      'It can be read by its text hash, but which edition it came from is unproven.')
  }
  if (drift) notes.push('The stored text no longer matches its recorded edition. Reads are refused until an admin extracts again.')
  if (edition && edition.pageStarts.length === 0) notes.push('The extractor could not map pages for this edition; read by offset.')

  const readable = Boolean(text) && !drift
  const toc = tocOf(book.metadataJson)
  const sections = await db.bookSection.findMany({
    where: { bookId: book.id },
    select: { id: true, title: true, slug: true, orderIndex: true, sectionType: true, status: true, parentSectionId: true },
    orderBy: { orderIndex: 'asc' },
    take: MAX_SECTIONS,
  })
  const pageStarts = edition && !drift ? edition.pageStarts : []

  return {
    book: { id: book.id, title: book.title, author: book.author, slug: book.slug, status: book.status, origin: book.bookOrigin },
    edition: edition
      ? {
          recorded: true,
          sourceSha256: edition.sourceSha256,
          sourceBytes: edition.sourceBytes,
          pageCount: edition.pageCount,
          pageMap: edition.pageStarts.length > 0,
          textSha256: edition.textSha256,
          textChars: edition.textChars,
          extractor: edition.extractor,
          extractedAt: edition.extractedAt,
          ...(expect ? { sourceMatchesExpected: edition.sourceSha256 === expect } : {}),
        }
      : { recorded: false, ...(expect ? { sourceMatchesExpected: false } : {}) },
    text: { present: Boolean(text), chars: text.length, sha256: liveSha, matchesEdition: edition ? !drift : null },
    readable,
    read: readable
      ? {
          tool: 'book_read',
          edition: liveSha,
          defaultChars: DEFAULT_READ_CHARS,
          maxChars: MAX_READ_CHARS,
          readsAtMax: Math.ceil(text.length / MAX_READ_CHARS),
          pages: pageStarts.length,
          how: 'Start at offset 0 and pass back next.offset each time until next is null and reachedEndOfBook is true.',
        }
      : null,
    toc: toc
      ? {
          method: toc.method,
          note: 'Found by heuristic in the first pages; offsets are into the stored text.',
          entries: toc.entries.slice(0, MAX_TOC_ENTRIES).map((e) => {
            const start = typeof e.charStart === 'number' ? e.charStart : null
            const end = typeof e.charEnd === 'number' ? e.charEnd : null
            return {
              title: typeof e.title === 'string' ? e.title : '',
              level: typeof e.level === 'string' ? e.level : 'section',
              charStart: start,
              charEnd: end,
              page: start !== null ? pageAt(pageStarts, start) : null,
            }
          }),
        }
      : null,
    sections: sections.length
      ? { note: 'Book OS authoring sections (the governed spine), separate from the source text.', items: sections }
      : null,
    notes,
  }
}

export type ReadArgs = {
  book?: unknown
  edition?: unknown
  offset?: unknown
  until?: unknown
  pages?: unknown
  max_chars?: unknown
}

/** One window of a book's stored text, named by edition, with where the next read starts. */
export async function bookRead(args: ReadArgs) {
  const given = typeof args.edition === 'string' ? args.edition.trim().toLowerCase() : ''
  if (!given) return { error: `book_read needs edition: the text hash book_manifest gives (all 64 characters, or the first ${MIN_HASH_PREFIX} or more)` }
  const found = await findExact(args.book)
  if ('error' in found) return found
  const book = found
  const { text, edition, liveSha, drift } = editionState(book)
  if (!text || !liveSha) return { error: `"${book.title}" has no extracted text to read` }
  if (drift) return { error: `"${book.title}" changed after its edition was recorded; an admin must extract it again before it is read` }
  if (!editionMatches(given, liveSha)) {
    return { error: `edition ${given.slice(0, 16)}… is not this book's text; its current text hash is ${liveSha}. Start again from book_manifest.` }
  }
  const pageStarts = edition?.pageStarts ?? []
  const w = readWindow(text, pageStarts, { offset: args.offset, until: args.until, pages: args.pages, max_chars: args.max_chars })
  if ('error' in w) return w
  return {
    book: { id: book.id, slug: book.slug, title: book.title },
    edition: { textSha256: liveSha, sourceSha256: (edition as BookEdition | null)?.sourceSha256 ?? null, recorded: edition !== null },
    range: { start: w.start, end: w.end, until: w.until },
    pages: w.pages,
    truncated: w.truncated,
    next: w.next,
    reachedEndOfBook: w.reachedEndOfBook,
    coverage: { throughChar: w.end, totalChars: text.length, percent: Math.round((w.end / text.length) * 10_000) / 100 },
    chunkSha256: w.chunkSha256,
    text: w.text,
  }
}
