import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { readSteps } from '../whats-next-db'

interface Where { collection: string; docId?: { startsWith: string } }
type Head = { collection: string; docId: string }

const fake = (heads: Head[], data: Record<string, object>) => ({
  boardDocHead: { findMany: async ({ where, take }: { where: Where; take: number }) => heads
    .filter(h => h.collection === where.collection && h.docId.startsWith(where.docId?.startsWith ?? ''))
    .slice(0, take).map(h => ({ docId: h.docId, saveId: h.docId })) },
  boardSave: { findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map(id => ({ docId: id, data: data[id] })) },
}) as never

describe('readSteps', () => {
  it('2026-12-27: thousands of resolved records do not push his steps out', async () => {
    const noise = Array.from({ length: 3000 }, (_, i) => ({ collection: 'resolved', docId: `questions--${i}` }))
    const db = fake([...noise, { collection: 'steps', docId: 'keys' }, { collection: 'steps', docId: 'old' }, { collection: 'resolved', docId: 'steps--old' }],
      { keys: { do: 'Make new keys', due: '2026-12-28', done: false } })
    expect(await readSteps(db)).toEqual([{ id: 'keys', do: 'Make new keys', due: '2026-12-28' }])
  })

  it('says it could not read a cut list rather than answering from part of it', async () => {
    const many = Array.from({ length: 2000 }, (_, i) => ({ collection: 'steps', docId: `s${i}` }))
    await expect(readSteps(fake(many, {}))).rejects.toThrow('more than 2000')
  })
})
