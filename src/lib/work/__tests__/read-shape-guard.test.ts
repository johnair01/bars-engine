import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { countWide, wideReads, wideWhy } from '../read-shape'
import ratchet from '../read-shape-ratchet.json'

const ROOT = process.cwd()
const walk = (d: string): string[] => readdirSync(d).flatMap(f => {
  const p = join(d, f)
  if (f === 'node_modules' || f === '__tests__') return []
  return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : []
})

describe('read shape rules', () => {
  it('2026-12-30: whats_next read every open ticket whole basis, capped at 2000, and failed at 7.06 MB', () => {
    expect(wideWhy('workTicket', `{ where: { state: { in: ['ready', 'held'] }, lane: { not: EXECUTION_LANE } },
      select: { id: true, title: true, state: true, lane: true, result: true, basis: true }, orderBy: { createdAt: 'asc' }, take: MAX_READ }`))
      .toBe('whole basis, a take over 100 or not a literal')
  })
  it('a state list is not a bound, an id list is', () => {
    expect(wideWhy('workTicket', `{ where: { state: { in: ['ready'] } }, select: { id: true, basis: true } }`)).toBe('whole basis, no take')
    expect(wideWhy('workTicket', `{ where: { id: { in: ids } }, select: { id: true, basis: true } }`)).toBeNull()
  })
  it('one key, a small take or a narrow select is fine', () => {
    expect(wideWhy('boardSave', `{ where: { board, collection, docId }, orderBy: { receivedAt: 'desc' } }`)).toBeNull()
    expect(wideWhy('customBar', `{ where: { status: 'active' }, take: 50 }`)).toBeNull()
    expect(wideWhy('workTicket', `{ where: { state: 'ready' }, select: { id: true, title: true } }`)).toBeNull()
    expect(wideWhy('customBar', `{ where: { status: 'active' }, orderBy: { createdAt: 'desc' } }`)).toBe('whole rows, no take')
  })
  it('a select key named id is not a where key', () => {
    expect(wideWhy('workTicket', `{ where: { lane: 'claude' }, select: { id: true, basis: true } }`)).toBe('whole basis, no take')
  })
  it('a marked read is left to its reason', () => {
    const src = `// read-shape: bounded by the claim's own moves\nconst a = await db.workTicket.findMany({ where: { lane }, select: { basis: true } })`
    expect(wideReads('x.ts', src)).toEqual([])
  })
})

/**
 * The contract: no pull request adds a read of a growing table that loads whole rows or history without a bound.
 * The reads already there are counted per file in read-shape-ratchet.json, and that list may only shrink.
 * To fix one, read through src/lib/work/ticket-read.ts (or a reader like it) and lower its count here.
 */
describe('wide reads of growing tables', () => {
  const reads = walk(join(ROOT, 'src')).flatMap(f => wideReads(relative(ROOT, f), readFileSync(f, 'utf8')))
  const now = countWide(reads)
  const kept = ratchet as Record<string, number>

  it('adds no new wide read', () => {
    const added = Object.entries(now).filter(([k, n]) => n > (kept[k] ?? 0))
      .flatMap(([k]) => reads.filter(r => `${r.file}#${r.model}` === k).map(r => `${r.file}:${r.line} ${r.model}: ${r.why}`))
    expect(added, 'Read only the fields you need, bound the rows (an id list, one key, take <= 100, or pages through src/lib/work/ticket-read.ts), or mark the read with // read-shape: bounded by <reason>').toEqual([])
  })

  it('lowers the list when a wide read is fixed', () => {
    const fixed = Object.entries(kept).filter(([k, n]) => (now[k] ?? 0) < n).map(([k, n]) => `${k}: ${n} -> ${now[k] ?? 0}`)
    expect(fixed, 'Lower these counts in src/lib/work/read-shape-ratchet.json').toEqual([])
  })
})
