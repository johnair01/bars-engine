import { afterEach, describe, expect, it, vi } from 'vitest'
import { copyErrors, rowErrors } from '../rows'

const line = { line: 'Pull the one that fits', screen: 'tap-the-vein/ribbons', file: 'src/lib/tap-the-vein/paths.ts' }
const look = { kind: 'causes', ontology: 'mark', desc: 'a look' }

describe('a look row\'s copy lines (voice-desk FR-014)', () => {
  it('accepts one to twelve lines', () => {
    expect(rowErrors({ ...look, copy: [line] })).toEqual([])
    expect(rowErrors({ ...look, copy: Array(12).fill(line) })).toEqual([])
  })
  it('refuses none, thirteen, and a line with no screen or file', () => {
    expect(copyErrors([])).not.toEqual([])
    expect(copyErrors(Array(13).fill(line))).not.toEqual([])
    expect(copyErrors([{ line: 'x', file: 'f' }])).not.toEqual([])
    expect(copyErrors([{ line: ' ', screen: 's', file: 'f' }])).not.toEqual([])
    expect(copyErrors('Pull the one')).not.toEqual([])
  })
})

describe('a causes row names its ontology kind (retire Causes to name, 2026-12-13)', () => {
  afterEach(() => { vi.useRealTimers() })
  const after = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T00:00:00Z')) }
  it('lets a cause with no kind post during the grace week', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-15T00:00:00Z'))
    expect(rowErrors({ kind: 'causes', desc: 'something odd' })).toEqual([])
  })
  it('refuses a cause with no ontology kind or an unknown one', () => {
    after()
    expect(rowErrors({ kind: 'causes', desc: 'something odd' })).not.toEqual([])
    expect(rowErrors({ kind: 'causes', desc: 'x', ontology: 'misc' })).not.toEqual([])
  })
  it('accepts a named kind and a backfill', () => {
    expect(rowErrors({ kind: 'causes', desc: 'x', ontology: 'lesson' })).toEqual([])
    expect(rowErrors({ kind: 'causes', desc: 'x', backfill: true })).toEqual([])
  })
})
