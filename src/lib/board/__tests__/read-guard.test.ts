import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ACCELERATE_CAP_BYTES, capByBytes, capRows, decodeCursor, encodeCursor, noteReadBytes } from '../read-guard'

describe('capByBytes', () => {
  it('cuts a seeded 10 MB collection at the budget and says so', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ id: i, body: 'x'.repeat(100_000) })) // ~10 MB
    const r = capByBytes(rows, 2_000_000)
    expect(r.truncated).toBe(true)
    expect(r.bytes).toBeLessThanOrEqual(2_000_000)
    expect(r.rows.length).toBeGreaterThan(0)
    expect(r.rows.length).toBeLessThan(100)
  })
  it('keeps one oversized row and does not truncate a small set', () => {
    expect(capByBytes([{ b: 'x'.repeat(50) }], 10).rows).toHaveLength(1)
    expect(capByBytes([1, 2, 3]).truncated).toBe(false)
  })
})

describe('capRows, cursor and size note', () => {
  it('clamps row counts', () => { expect(capRows(0)).toBe(1); expect(capRows(9999)).toBe(100); expect(capRows(undefined)).toBe(20) })
  it('round-trips a cursor and rejects junk', () => {
    const c = { at: '2026-12-07T00:00:00.000Z', id: 'abc' }
    expect(decodeCursor(encodeCursor(c))).toEqual(c)
    expect(decodeCursor('not-a-cursor')).toBeNull()
    expect(decodeCursor(undefined)).toBeNull()
  })
  it('flags a read past half the cap', () => {
    const log = vi.fn()
    expect(noteReadBytes('x', ACCELERATE_CAP_BYTES * 0.4, log)).toBe(false)
    expect(noteReadBytes('x', ACCELERATE_CAP_BYTES * 0.6, log)).toBe(true)
    expect(log).toHaveBeenCalledTimes(1)
  })
})

/** Fails on a new unbounded read of board_saves: every boardSave.findMany must be cut by `take` or an id list, and the
 * raw reads that select whole `data` are the known ones below. Add to the list only with a bound in the query. */
describe('unbounded board_saves reads', () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
    const p = join(d, f)
    if (f === 'node_modules' || f === '__tests__') return []
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []
  })
  const files = walk(join(process.cwd(), 'src'))
  it('every boardSave.findMany has take or an id list', () => {
    const bad: string[] = []
    for (const f of files) {
      const s = readFileSync(f, 'utf8')
      // The call's own arguments: from `findMany(` to the next `findMany(` or 700 characters, whichever is first.
      for (const m of s.matchAll(/boardSave\.findMany\(/g)) {
        const rest = s.slice(m.index! + m[0].length, m.index! + 700).split('boardSave.')[0]
        if (!/\btake:|\bid:\s*\{\s*in:|docId:\s*\{\s*in:/.test(rest)) bad.push(f + ':' + s.slice(0, m.index).split('\n').length)
      }
    }
    expect(bad).toEqual([])
  })
})
