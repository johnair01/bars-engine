import { describe, expect, it } from 'vitest'
import { readOpenChargeBars, type LedgerDb } from '../move-log'

const charged = (to: string, emotion: string, dissatisfaction: number) => ({ links: [{ to, kind: 'cites' }],
  provenance: { charge: { vector: 'anger:dissatisfied->anger:satisfied', emotion, source: 'reported', reporter: { kind: 'human', id: 'p' },
    at: '2026-12-26T00:00:00.000Z', shift: { delta: { dissatisfaction } } } } })

/** Newest first, as the store answers. `cited` are the records the graph links to the ticket. */
const store = (docs: Record<string, object>, cited: string[]) => ({
  boardEdge: { findMany: async () => cited.map(id => ({ fromNode: `record:${id}` })) },
  boardDocHead: { findMany: async ({ where }: { where: { docId?: { in?: string[] } } }) =>
    Object.keys(docs).filter(id => !where.docId?.in || where.docId.in.includes(id)).map(id => ({ docId: id, saveId: id })) },
  boardSave: { findMany: async () => Object.entries(docs).map(([id, data]) => ({ id, data })) },
}) as unknown as LedgerDb

describe('the charges next_move deals from', () => {
  const docs = { theirs: charged('ticket:t2', 'Anxiety', -5), late: charged('ticket:t1', 'Apathy', -3), early: charged('record:move-t1-growup-2026-12-26-ab', 'Frustration', -4) }

  it('lends a ticket nothing when no record cites it', async () => {
    expect(await readOpenChargeBars(store(docs, []), 't1')).toEqual([])
  })

  it('puts the strongest of its own first, whichever was saved last', async () => {
    expect((await readOpenChargeBars(store(docs, ['late', 'early']), 't1')).map(c => c.id)).toEqual(['early', 'late'])
  })
})
