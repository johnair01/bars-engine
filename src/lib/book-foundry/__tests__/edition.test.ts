import { describe, expect, it } from 'vitest'
import {
  MAX_READ_CHARS,
  buildEdition,
  editionFromMetadata,
  editionMatches,
  joinPages,
  mergeExtractionMetadata,
  pageAt,
  readWindow,
  sha256,
} from '../edition'

const pages = [
  'Front matter\nA Note Before You Start',
  'Chapter 1\nThe Forest Walk begins here.\nA second line.',
  '',
  'Appendix B\nEight solo quests 🌲 and four campaigns.\nThe last line of the book.',
]

/** Walk a text from 0 with the given window size and return every window. */
function walk(text: string, starts: number[], max: number, from: Record<string, unknown> = {}) {
  const windows = []
  let req: Record<string, unknown> = { ...from, max_chars: max }
  for (let guard = 0; guard < 100_000; guard++) {
    const w = readWindow(text, starts, req)
    if ('error' in w) throw new Error(w.error)
    windows.push(w)
    if (!w.next) break
    req = { ...from, offset: w.next.offset, until: w.next.until, max_chars: max }
  }
  return windows
}

describe('book foundry edition', () => {
  it('joins pages the way pdf-parse does and maps each page start', () => {
    const { text, pageStarts } = joinPages(pages)
    expect(text).toBe(pages.map((p) => `\n\n${p}`).join(''))
    expect(pageStarts).toHaveLength(4)
    pageStarts.forEach((s, i) => expect(text.slice(s, s + pages[i].length)).toBe(pages[i]))
    expect(pageAt(pageStarts, 0)).toBe(1)
    expect(pageAt(pageStarts, pageStarts[1])).toBe(2)
    expect(pageAt(pageStarts, pageStarts[3] - 1)).toBe(3)
    expect(pageAt(pageStarts, text.length - 1)).toBe(4)
    expect(pageAt([], 5)).toBeNull()
  })

  it('records the source and text hashes, and reads them back from metadata', () => {
    const { text, pageStarts } = joinPages(pages)
    const bytes = new TextEncoder().encode('%PDF-1.7 fixture bytes')
    const e = buildEdition({ sourceBytes: bytes, text, pageStarts, pageCount: 4, extractor: 'test', extractedAt: 'now' })
    expect(e.sourceSha256).toBe(sha256(bytes))
    expect(e.sourceBytes).toBe(bytes.byteLength)
    expect(e.textSha256).toBe(sha256(text))
    expect(e.textChars).toBe(text.length)
    expect(editionFromMetadata(JSON.stringify({ pageCount: 4, edition: e }))).toEqual(e)
    expect(editionFromMetadata(JSON.stringify({ pageCount: 4 }))).toBeNull()
    expect(editionFromMetadata(JSON.stringify({ edition: { ...e, sourceSha256: 'short' } }))).toBeNull()
    expect(editionFromMetadata('not json')).toBeNull()
    expect(editionFromMetadata(null)).toBeNull()
  })

  it('keeps a steward\'s metadata on re-extraction and drops the stale toc and analysis', () => {
    const { text, pageStarts } = joinPages(pages)
    const edition = buildEdition({ sourceBytes: new Uint8Array([1]), text, pageStarts, pageCount: 4, extractor: 't' })
    const prev = JSON.stringify({ praxis: { pillar: 'antifragile' }, toc: { entries: [] }, analysis: { analyzedChunkIndices: [1] }, pageCount: 2 })
    const next = JSON.parse(mergeExtractionMetadata(prev, { pageCount: 4, wordCount: 20, extractedAt: 'now', edition }))
    expect(next.praxis).toEqual({ pillar: 'antifragile' })
    expect(next.toc).toBeUndefined()
    expect(next.analysis).toBeUndefined()
    expect(next.pageCount).toBe(4)
    expect(next.edition.textSha256).toBe(edition.textSha256)
    expect(JSON.parse(mergeExtractionMetadata('broken', { pageCount: 1, wordCount: 1, extractedAt: 'x', edition })).pageCount).toBe(1)
  })

  it('names an edition by its whole hash or a prefix of 16 or more, nothing shorter', () => {
    const h = sha256('text')
    expect(editionMatches(h, h)).toBe(true)
    expect(editionMatches(h.slice(0, 16).toUpperCase(), h)).toBe(true)
    expect(editionMatches(h.slice(0, 15), h)).toBe(false)
    expect(editionMatches(sha256('other'), h)).toBe(false)
  })

  it.each([1, 7, 13, 64, 1000])('walks the whole text with windows of %i, no gap, no overlap, through the tail', (max) => {
    const { text, pageStarts } = joinPages(pages)
    const windows = walk(text, pageStarts, max)
    expect(windows[0].start).toBe(0)
    for (let i = 1; i < windows.length; i++) expect(windows[i].start).toBe(windows[i - 1].end)
    expect(windows.map((w) => w.text).join('')).toBe(text)
    const last = windows[windows.length - 1]
    expect(last.end).toBe(text.length)
    expect(last.reachedEndOfBook).toBe(true)
    expect(last.truncated).toBe(false)
    expect(text.slice(last.start)).toBe(last.text)
    expect(windows.map((w) => w.text).join('').endsWith('The last line of the book.')).toBe(true)
    expect(windows.slice(0, -1).every((w) => w.truncated && w.text.length <= max)).toBe(true)
    windows.forEach((w) => expect(w.chunkSha256).toBe(sha256(w.text)))
  })

  it('never splits a surrogate pair', () => {
    const text = 'ab🌲🌲🌲cd'
    for (const max of [1, 2, 3, 4]) {
      const windows = walk(text, [], max)
      expect(windows.map((w) => w.text).join('')).toBe(text)
      for (const w of windows) {
        const last = w.text.charCodeAt(w.text.length - 1)
        if (w.truncated && w.text.length > 1) expect(last >= 0xd800 && last <= 0xdbff).toBe(false)
      }
    }
  })

  it('reads a page range exactly, and continues inside it', () => {
    const { text, pageStarts } = joinPages(pages)
    const one = readWindow(text, pageStarts, { pages: { from: 2, to: 2 } })
    if ('error' in one) throw new Error(one.error)
    expect(one.text).toBe(text.slice(pageStarts[1], pageStarts[2]))
    expect(one.pages).toEqual({ from: 2, to: 2 })
    expect(one.reachedEndOfBook).toBe(false)

    const tail = walk(text, pageStarts, 10, { pages: { from: 3, to: 4 } })
    expect(tail.map((w) => w.text).join('')).toBe(text.slice(pageStarts[2]))
    expect(tail[tail.length - 1].reachedEndOfBook).toBe(true)
  })

  it('refuses bad requests with a reason', () => {
    const { text, pageStarts } = joinPages(pages)
    expect(readWindow(text, pageStarts, { pages: { from: 0 } })).toHaveProperty('error')
    expect(readWindow(text, pageStarts, { pages: { from: 3, to: 2 } })).toHaveProperty('error')
    expect(readWindow(text, pageStarts, { pages: { from: 5 } })).toHaveProperty('error')
    expect(readWindow(text, [], { pages: { from: 1 } })).toHaveProperty('error')
    expect(readWindow(text, pageStarts, { offset: -1 })).toHaveProperty('error')
    expect(readWindow(text, pageStarts, { offset: text.length + 1 })).toHaveProperty('error')
    expect(readWindow(text, pageStarts, { offset: 10, until: 5 })).toHaveProperty('error')
    expect(readWindow(text, pageStarts, { max_chars: 0 })).toHaveProperty('error')
    expect(readWindow(text, pageStarts, { pages: { from: 2, to: 2 }, offset: 0 })).toHaveProperty('error')
  })

  it('caps a window at the maximum whatever is asked', () => {
    const text = 'x'.repeat(MAX_READ_CHARS * 2 + 5)
    const w = readWindow(text, [], { max_chars: 10 ** 9 })
    if ('error' in w) throw new Error(w.error)
    expect(w.text.length).toBe(MAX_READ_CHARS)
    expect(w.next).toEqual({ offset: MAX_READ_CHARS, until: text.length })
  })
})
