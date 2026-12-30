import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { failCause, holdCause, linkBlockers, replaceHoldBlockers, resolveWaits, WAITS_SOURCE } from '../waits-on'
import { frontier } from '@/lib/board/edges'

type Edge = { board: string; fromNode: string; toNode: string; kind: string; source: string }
function fake() {
  const edges: Edge[] = []
  const db = {
    workTicket: { findUnique: async ({ where }: { where: { id: string } }) => (['t1', 't2'].includes(where.id) ? { id: where.id } : null) },
    lensGoal: { findFirst: async () => ({ id: 'g1' }) },
    boardDocHead: { findFirst: async ({ where }: { where: { docId: string } }) => (where.docId === 'blocker-001' ? { docId: where.docId } : null) },
    boardEdge: { upsert: async ({ create }: { create: Edge }) => { edges.push(create) } },
  }
  return { db: db as never, edges }
}

describe('a ticket that waits says what it waits on', () => {
  it('refuses a dependency hold that names nothing, and says how to make the node', async () => {
    const r = await holdCause(fake().db, 't1', {})
    expect(r).toHaveProperty('error')
    expect((r as { error: string }).error).toMatch(/post_board_docs.*blocks/)
  })

  it('refuses a node that is not in the store, a bare id and itself', async () => {
    const { db } = fake()
    for (const waitsOn of ['record:nope-001', 'blocker-001', 'ticket:t1'])
      expect(await holdCause(db, 't1', { waitsOn })).toHaveProperty('error')
  })

  it('takes a hold that is not a dependency with a reason type, and no link', async () => {
    const { db, edges } = fake()
    expect(await holdCause(db, 't1', { holdReason: 'no-worker' })).toEqual({ nodes: [], reason: 'no-worker' })
    expect(await holdCause(db, 't1', { holdReason: 'because' })).toHaveProperty('error')
    expect(await holdCause(db, 't1', {}, 'owner-choice')).toEqual({ nodes: [], reason: 'owner-choice' })
    expect(edges).toHaveLength(0)
  })

  it('stores a blocks link that frontier ranks', async () => {
    const { db, edges } = fake()
    const r = await holdCause(db, 't1', { waitsOn: ['record:blocker-001'] })
    expect(r).toEqual({ nodes: ['record:blocker-001'], reason: null })
    await linkBlockers(db, 't1', (r as { nodes: string[] }).nodes)
    expect(edges).toMatchObject([{ fromNode: 'record:blocker-001', toNode: 'ticket:t1', kind: 'blocks', source: WAITS_SOURCE }])
    const blocks = edges.map(e => ({ from: e.fromNode, to: e.toNode, kind: 'blocks' as const }))
    const ranked = frontier(['ticket:t1'], blocks, () => true)
    expect(ranked.find(f => f.node === 'record:blocker-001')?.unblocks).toBeGreaterThanOrEqual(1)
  })

  it('makes a failed ticket name what it waits on, or say nothing', async () => {
    const { db } = fake()
    expect(await failCause(db, 't1', undefined)).toHaveProperty('error')
    expect(await failCause(db, 't1', 'nothing')).toEqual({ nodes: [] })
    expect(await failCause(db, 't1', 'ticket:t2')).toEqual({ nodes: ['ticket:t2'] })
  })

  it('reads no waitsOn as none', async () => {
    expect(await resolveWaits(fake().db, 't1', undefined)).toEqual({ nodes: [] })
  })
})

describe('explicit replacement of hold-owned blockers', () => {
  it('retires only superseded hold-origin links, keeps independent declarations, and revives by upsert', async () => {
    const old = 'record:old', current = 'ticket:new', independent = 'record:independent', shared = 'row:shared'
    const now = new Date('2026-12-28T18:41:16Z')
    type Stored = Edge & { id: string; retiredAt: Date | null }
    const edge = (id: string, fromNode: string, source = WAITS_SOURCE, toNode = 'ticket:t1'): Stored =>
      ({ id, board: 'council', fromNode, toNode, kind: 'blocks', source, retiredAt: null })
    const entries = [edge('old', old), edge('other-writer', independent, 'record-save'),
      edge('same-pair', shared), edge('other-target', old, WAITS_SOURCE, 'ticket:t2')]
    const db = {
      boardEdge: {
        upsert: async ({ create }: { create: Edge }) => {
          const old = entries.find(e => e.fromNode === create.fromNode && e.toNode === create.toNode && e.kind === create.kind)
          if (old) old.retiredAt = null
          else entries.push({ ...create, id: 'new', retiredAt: null })
        },
        findMany: async ({ where }: { where: { toNode: string; source: string; fromNode?: { notIn: string[] } } }) =>
          entries.filter(e => e.toNode === where.toNode && e.source === where.source && e.retiredAt === null
            && !where.fromNode?.notIn.includes(e.fromNode)),
        updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: { retiredAt: Date } }) => {
          for (const e of entries) if (where.id.in.includes(e.id)) e.retiredAt = data.retiredAt
        },
      },
      boardSave: { findFirst: async ({ where }: { where: { docId: string } }) =>
        where.docId === 'shared' ? { data: { links: [{ to: 'ticket:t1', kind: 'blocks' }] } } : null },
    }
    await replaceHoldBlockers(db as never, 't1', [current], now)
    expect(entries.find(e => e.id === 'old')?.retiredAt).toEqual(now)
    expect(entries.filter(e => e.toNode === 'ticket:t1' && e.retiredAt === null).map(e => e.fromNode).sort())
      .toEqual([current, independent, shared].sort())
    expect(entries.find(e => e.id === 'other-target')?.retiredAt).toBeNull()
    const count = entries.length
    await replaceHoldBlockers(db as never, 't1', [current], now)
    expect(entries).toHaveLength(count)
    await replaceHoldBlockers(db as never, 't1', [], now)
    expect(entries.find(e => e.fromNode === current)?.retiredAt).toEqual(now)
    expect(entries.find(e => e.id === 'same-pair')?.retiredAt).toBeNull()
    await replaceHoldBlockers(db as never, 't1', [old], now)
    expect(entries.find(e => e.id === 'old')?.retiredAt).toBeNull()
    expect(entries).toHaveLength(count)
  })
})
