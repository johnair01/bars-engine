import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { failCause, holdCause, linkBlockers, resolveWaits, WAITS_SOURCE } from '../waits-on'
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
