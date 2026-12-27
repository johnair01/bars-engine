import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ boardSave: { aggregate: vi.fn() } }))
const store = vi.hoisted(() => ({ latestDocs: vi.fn() }))
vi.mock('@/lib/db', () => ({ db }))
vi.mock('../store', () => store)

import { boardData } from '../data'

const docs = { rows: { r1: { kind: 'questions', id: 'r1', q: 'Does it load?', order: 1 } } }

beforeEach(() => { db.boardSave.aggregate.mockReset(); store.latestDocs.mockReset(); store.latestDocs.mockResolvedValue(docs) })

describe('boardData', () => {
  it('reads only the resolved records and the lists, and reuses the result until a newer save lands', async () => {
    db.boardSave.aggregate.mockResolvedValue({ _max: { seq: BigInt(41) } })
    await boardData('council', 'https://x')
    await boardData('council', 'https://x')
    expect(store.latestDocs).toHaveBeenCalledTimes(1)
    expect(store.latestDocs).toHaveBeenCalledWith('council', { recordKinds: ['resolved', 'board-list'] })
    db.boardSave.aggregate.mockResolvedValue({ _max: { seq: BigInt(42) } })
    await boardData('council', 'https://x')
    expect(store.latestDocs).toHaveBeenCalledTimes(2)
  })

  it('never reuses a result when the newest save number cannot be read', async () => {
    db.boardSave.aggregate.mockRejectedValue(new Error('down'))
    await boardData('council', 'https://y')
    await boardData('council', 'https://y')
    expect(store.latestDocs).toHaveBeenCalledTimes(2)
  })
})
