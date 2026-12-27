import type { PrismaClient } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { MAX_READ } from '../doctor'
import { readSteps } from '../whats-next-db'

vi.mock('server-only', () => ({}))

type Head = { collection: string; docId: string; saveId: string }
type Where = { collection: string | { in: string[] }; docId?: { startsWith: string } }

/** A stand-in store that answers in primary-key order and honours `take`, as Postgres did on 2026-12-27. */
function store(heads: Head[], data: Record<string, unknown>) {
  const sorted = [...heads].sort((a, b) => `${a.collection}/${a.docId}`.localeCompare(`${b.collection}/${b.docId}`))
  return {
    boardDocHead: { findMany: async ({ where, take }: { where: Where; take: number }) => sorted.filter(h =>
      (typeof where.collection === 'string' ? h.collection === where.collection : where.collection.in.includes(h.collection))
      && (!where.docId || h.docId.startsWith(where.docId.startsWith))).slice(0, take) },
    boardSave: { findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map(id => ({ docId: id, data: data[id] })) },
  } as unknown as PrismaClient
}

describe('readSteps', () => {
  it('2026-12-27: still finds the open steps when settled questions alone pass the read cap', async () => {
    const questions = Array.from({ length: MAX_READ + 1 }, (_, i) => ({ collection: 'resolved', docId: `questions--q-${i}`, saveId: `q-${i}` }))
    const step = (docId: string) => ({ collection: 'steps', docId, saveId: docId })
    const db = store([...questions, step('open'), step('settled'), step('done'), step('retired'), { collection: 'resolved', docId: 'steps--settled', saveId: 'r' }], {
      open: { do: 'Make a token', due: '2026-12-28', done: false }, settled: { do: 'Old one' }, done: { do: 'Finished', done: true },
      retired: { do: 'Run the iPhone pass', done: false, retired: 'Composted on 2026-12-18' },
    })
    expect(await readSteps(db)).toEqual([{ id: 'open', do: 'Make a token', due: '2026-12-28' }])
  })
})
