import type { PrismaClient } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { readSteps } from '../whats-next-db'

vi.mock('server-only', () => ({}))

const data: Record<string, unknown> = {
  open: { do: 'Make a token', due: '2026-12-28', done: false, deprecated: null },
  retired: { do: 'Run the iPhone pass', done: false, retired: 'Composted on 2026-12-18' },
  replaced: { do: 'Say Gmail is set', retired: { at: '2026-12-08', why: 'Replaced' } },
  deprecated: { do: 'Email the chair', deprecated: '2026-11-05' },
}
const db = {
  boardDocHead: { findMany: async ({ where }: { where: { collection: unknown } }) =>
    where.collection === 'resolved' ? [] : Object.keys(data).map(id => ({ collection: 'steps', docId: id, saveId: id })) },
  boardSave: { findMany: async () => Object.keys(data).map(id => ({ docId: id, data: data[id] })) },
} as unknown as PrismaClient

describe('readSteps', () => {
  it('leaves out retired and deprecated steps, which carry no done mark', async () => {
    expect(await readSteps(db)).toEqual([{ id: 'open', do: 'Make a token', due: '2026-12-28' }])
  })
})
