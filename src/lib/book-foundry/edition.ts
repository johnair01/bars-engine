/**
 * Book Foundry: the edition a book's text came from, and bounded reads of that text in order.
 *
 * Admin Books keeps a book's extracted text in Book.extractedText and its notes in Book.metadataJson. Before this
 * module nothing recorded which file the text came from, so two uploads of different editions looked alike. When the
 * text is extracted, `buildEdition` now records under metadataJson.edition the SHA-256 and size of the source bytes,
 * the page count, the SHA-256 of the stored text and the character offset where each PDF page starts.
 *
 * Reads name the edition by its text hash and get one window of text at a time, never more than MAX_READ_CHARS. Each
 * answer says where it stopped and where the next read starts, so a reader walking from offset 0 to the end covers
 * every character once, with no gaps and no overlap. Offsets count UTF-16 code units, the way JavaScript strings do.
 *
 * Pure functions only: no database and no file access. src/lib/mcp/book-read.ts loads the book.
 * Spec: .specify/specs/book-foundry-mcp/spec.md
 */
import { createHash } from 'node:crypto'

export const EDITION_VERSION = 1
export const DEFAULT_READ_CHARS = 12_000
export const MAX_READ_CHARS = 40_000
/** A window may stop at a line break this far before its hard end, so reads seldom split a line. */
const SOFT_BREAK_FRACTION = 0.1
/** An edition named by a hash prefix must give at least this many hex characters. */
export const MIN_HASH_PREFIX = 16

export type BookEdition = {
  version: number
  /** SHA-256 of the source file's bytes, as uploaded. */
  sourceSha256: string
  sourceBytes: number
  pageCount: number
  /** SHA-256 of Book.extractedText (UTF-8). */
  textSha256: string
  textChars: number
  /** pageStarts[i] is the offset in the text where PDF page i + 1 begins; empty when the extractor gave no pages. */
  pageStarts: number[]
  extractor: string
  extractedAt: string
}

export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')

/**
 * Join per-page text the way pdf-parse does (each page preceded by a blank line) and note where each page starts.
 * Null bytes are dropped first, because PostgreSQL refuses them; offsets are taken after that.
 */
export function joinPages(pages: string[]): { text: string; pageStarts: number[] } {
  let text = ''
  const pageStarts: number[] = []
  for (const page of pages) {
    text += '\n\n'
    pageStarts.push(text.length)
    text += page.replace(/\0/g, '')
  }
  return { text, pageStarts }
}

export function buildEdition(input: {
  sourceBytes: Uint8Array
  text: string
  pageStarts: number[]
  pageCount: number
  extractor: string
  extractedAt?: string
}): BookEdition {
  return {
    version: EDITION_VERSION,
    sourceSha256: sha256(input.sourceBytes),
    sourceBytes: input.sourceBytes.byteLength,
    pageCount: input.pageCount,
    textSha256: sha256(input.text),
    textChars: input.text.length,
    pageStarts: input.pageStarts,
    extractor: input.extractor,
    extractedAt: input.extractedAt ?? new Date().toISOString(),
  }
}

const HEX64 = /^[0-9a-f]{64}$/

/** The edition block from a book's metadataJson, or null when the book was extracted before editions were recorded. */
export function editionFromMetadata(metadataJson: string | null | undefined): BookEdition | null {
  if (!metadataJson) return null
  let meta: unknown
  try {
    meta = JSON.parse(metadataJson)
  } catch {
    return null
  }
  const e = (meta as { edition?: Partial<BookEdition> } | null)?.edition
  if (!e || typeof e !== 'object') return null
  if (typeof e.sourceSha256 !== 'string' || !HEX64.test(e.sourceSha256)) return null
  if (typeof e.textSha256 !== 'string' || !HEX64.test(e.textSha256)) return null
  if (typeof e.textChars !== 'number' || typeof e.pageCount !== 'number') return null
  const starts = Array.isArray(e.pageStarts) && e.pageStarts.every((n) => Number.isInteger(n) && n >= 0) ? e.pageStarts : []
  return {
    version: typeof e.version === 'number' ? e.version : EDITION_VERSION,
    sourceSha256: e.sourceSha256,
    sourceBytes: typeof e.sourceBytes === 'number' ? e.sourceBytes : 0,
    pageCount: e.pageCount,
    textSha256: e.textSha256,
    textChars: e.textChars,
    pageStarts: starts,
    extractor: typeof e.extractor === 'string' ? e.extractor : 'unknown',
    extractedAt: typeof e.extractedAt === 'string' ? e.extractedAt : '',
  }
}

/**
 * New metadataJson after a fresh extraction: keeps every key a steward set (praxis, fork notes and the like), replaces
 * the extraction's own keys, and drops the table of contents and the analysis record, whose offsets and chunk indices
 * belonged to the old text.
 */
export function mergeExtractionMetadata(
  previous: string | null | undefined,
  extraction: { pageCount: number; wordCount: number; extractedAt: string; edition: BookEdition },
): string {
  let prev: Record<string, unknown> = {}
  if (previous) {
    try {
      const p = JSON.parse(previous)
      if (p && typeof p === 'object' && !Array.isArray(p)) prev = p as Record<string, unknown>
    } catch {
      prev = {}
    }
  }
  const { toc: _staleToc, analysis: _staleAnalysis, ...kept } = prev
  return JSON.stringify({ ...kept, ...extraction })
}

/** The PDF page (1-based) that holds this offset, or null when the edition has no page map. */
export function pageAt(pageStarts: number[], offset: number): number | null {
  if (pageStarts.length === 0) return null
  let lo = 0
  let hi = pageStarts.length - 1
  if (offset < pageStarts[0]) return 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (pageStarts[mid] <= offset) lo = mid
    else hi = mid - 1
  }
  return lo + 1
}

/** True when the given edition string names this text hash: the whole hash, or a prefix of MIN_HASH_PREFIX or more. */
export function editionMatches(given: string, textSha256: string): boolean {
  const g = given.trim().toLowerCase()
  if (g.length < MIN_HASH_PREFIX || !/^[0-9a-f]+$/.test(g)) return false
  return textSha256.startsWith(g)
}

export type ReadRequest = {
  offset?: unknown
  until?: unknown
  pages?: unknown
  max_chars?: unknown
}

export type ReadWindow = {
  start: number
  end: number
  until: number
  text: string
  truncated: boolean
  next: { offset: number; until: number } | null
  pages: { from: number; to: number } | null
  reachedEndOfBook: boolean
  chunkSha256: string
}

const intOf = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
  return typeof n === 'number' && Number.isInteger(n) ? n : null
}

/**
 * Resolve a read request to one window of the text. `pages: {from, to}` (1-based, inclusive) sets offset and until
 * from the page map; otherwise offset (default 0) and until (default the end). The window holds at most max_chars;
 * when the range is longer, `next` names where the following read starts and `truncated` is true.
 */
export function readWindow(text: string, pageStarts: number[], req: ReadRequest): ReadWindow | { error: string } {
  const total = text.length
  const maxRaw = req.max_chars === undefined ? DEFAULT_READ_CHARS : intOf(req.max_chars)
  if (maxRaw === null || maxRaw < 1) return { error: 'max_chars must be a whole number of 1 or more' }
  const max = Math.min(maxRaw, MAX_READ_CHARS)

  let start: number
  let until: number
  if (req.pages !== undefined) {
    if (pageStarts.length === 0) return { error: 'this edition has no page map; read by offset instead' }
    const p = req.pages as { from?: unknown; to?: unknown } | null
    const from = intOf(p?.from)
    const to = p?.to === undefined ? from : intOf(p?.to)
    const n = pageStarts.length
    if (from === null || to === null || from < 1 || to < from || to > n) {
      return { error: `pages needs from and to between 1 and ${n}, with from no later than to` }
    }
    start = pageStarts[from - 1]
    until = to === n ? total : pageStarts[to]
    if (req.offset !== undefined) {
      // A continuation inside a page range: the caller passes back next.offset with the same pages.
      const o = intOf(req.offset)
      if (o === null || o < start || o > until) return { error: `offset must lie inside pages ${from}-${to} (${start}-${until})` }
      start = o
    }
  } else {
    const o = req.offset === undefined ? 0 : intOf(req.offset)
    if (o === null || o < 0 || o > total) return { error: `offset must be a whole number from 0 to ${total}` }
    const u = req.until === undefined ? total : intOf(req.until)
    if (u === null || u < o || u > total) return { error: `until must be a whole number from offset to ${total}` }
    start = o
    until = u
  }

  let end = Math.min(until, start + max)
  if (end < until) {
    // Prefer to stop just after a line break near the end of the window.
    const soft = text.lastIndexOf('\n', end - 1)
    if (soft >= start && soft + 1 > end - Math.floor(max * SOFT_BREAK_FRACTION)) end = soft + 1
    // Never split a surrogate pair.
    const code = text.charCodeAt(end - 1)
    if (end - 1 > start && code >= 0xd800 && code <= 0xdbff) end -= 1
  }
  const slice = text.slice(start, end)
  const truncated = end < until
  const firstPage = pageAt(pageStarts, start)
  const lastPage = pageAt(pageStarts, Math.max(start, end - 1))
  return {
    start,
    end,
    until,
    text: slice,
    truncated,
    next: truncated ? { offset: end, until } : null,
    pages: firstPage !== null && lastPage !== null ? { from: firstPage, to: lastPage } : null,
    reachedEndOfBook: end === total,
    chunkSha256: sha256(slice),
  }
}
