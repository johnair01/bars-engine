import { describe, expect, it, vi, beforeEach } from 'vitest'
vi.mock('server-only', () => ({}))
const rows = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('../store', () => ({ latestDoc: async (_b: string, _c: string, id: string) => rows.get(id) ?? null }))
vi.mock('../content-store', () => ({ readRefObject: vi.fn(), storeRefObject: vi.fn() }))
vi.mock('../session-write', () => ({ canonical: JSON.stringify, sessionWrite: vi.fn() }))
vi.mock('sharp', () => ({ default: vi.fn() }))
import { resolveSourceRecord } from '../foundry-images'

const path = 'council/callsheets/x.md'
beforeEach(() => {
  rows.clear()
  rows.set('sheet', { kind: 'callsheet', path, body: '# Bible' })
  rows.set('study', { kind: 'research', path: 'council/research/s.md', body: '# s' })
  rows.set('ref', { kind: 'research', recordType: 'visual-reference', path, body: 'x' })
  rows.set('file', { kind: 'research', recordType: 'foundry-file', path, body: 'x' })
  rows.set('pass', { kind: 'pass', path: 'council/passes/p.md', body: 'x' })
})

describe('source record resolution', () => {
  it('accepts a stored callsheet and names its kind', async () => {
    expect(await resolveSourceRecord('sheet')).toMatchObject({ sourceKind: 'callsheet' })
  })
  it('accepts a research record and names its kind', async () => {
    expect(await resolveSourceRecord('study')).toMatchObject({ sourceKind: 'research' })
  })
  it.each(['missing', 'ref', 'file', 'pass'])('refuses %s', async id => {
    await expect(resolveSourceRecord(id)).rejects.toThrow('existing Council research or callsheet record')
  })
})
