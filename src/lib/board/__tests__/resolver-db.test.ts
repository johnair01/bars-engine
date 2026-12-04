import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { nextMove, snapshotDigest, loadSnapshot, type ReadDb } from '../resolver-db'

const AS_OF = '2026-12-01T12:00:00.000Z'
const when = new Date('2026-11-30T00:00:00Z')
const E = (fromNode: string, toNode: string, kind = 'blocks', source = 'session') => ({ fromNode, toNode, kind, source, createdAt: when, retiredAt: null })

/** A database that can only read: any other method on it throws, so a write would fail the test. */
function readOnlyDb() {
  const calls: string[] = []
  const edges = [E('record:cs', 'ticket:t1'), E('ticket:t1', 'goal:g'), E('ticket:t1', 'row:q1', 'answers')]
  const guard = (table: string, rows: (args: any) => unknown[]) => new Proxy({}, { get: (_t, m: string) => {
    if (m !== 'findMany') return () => { throw new Error(`write attempted: ${table}.${m}`) }
    return async (args: any) => { calls.push(`${table}.findMany`); return rows(args) }
  } })
  const db = {
    boardEdge: guard('boardEdge', (a) => edges.filter(e => (a.where.kind ? e.kind === a.where.kind : true) && a.where.toNode.in.includes(e.toNode))),
    workTicket: guard('workTicket', () => [{ id: 't1', state: 'ready', lane: 'claude' }]),
  } as unknown as ReadDb
  return { db, calls }
}
const answers = vi.fn(async (ids: string[]) => ids.map(id => ({ id, state: 'open' }))) as never

describe('the resolver tool', () => {
  it('walks the blocks edges, finds the existing ticket, and writes nothing', async () => {
    const { db, calls } = readOnlyDb()
    const r = await nextMove('goal:g', AS_OF, db, answers)
    expect(r.actions.map(a => [a.node, a.move])).toEqual([['record:cs', 'write-record']])
    expect(calls.every(c => c.endsWith('.findMany'))).toBe(true)
  })
  it('gives the same digest and answer to two fresh clients', async () => {
    const a = await nextMove('goal:g', AS_OF, readOnlyDb().db, answers)
    const b = await nextMove('goal:g', AS_OF, readOnlyDb().db, answers)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(a.snapshot).toMatch(/^[0-9a-f]{16}$/)
  })
  it('changes the digest when the snapshot changes', async () => {
    const s = await loadSnapshot('goal:g', AS_OF, undefined, readOnlyDb().db, answers)
    expect(snapshotDigest(s)).not.toBe(snapshotDigest({ ...s, edges: s.edges.slice(1) }))
  })
  it('attaches the existing ticket to the row it answers so nobody posts a duplicate', async () => {
    const { db } = readOnlyDb()
    const s = await loadSnapshot('row:q1', AS_OF, undefined, db, answers)
    expect(s.tickets).toEqual([{ id: 't1', state: 'ready', lane: 'claude', node: 'row:q1' }])
  })
})
