import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'

vi.mock('../edges-db', () => ({ neighbours: vi.fn(async () => [{ node: 'row:look-1', kind: 'cites', direction: 'in', source: 's' }]) }))
import { barTrace } from '../bar-trace'

const fake = (bar: unknown) => ({
  customBar: { findUnique: vi.fn(async () => bar) },
  threadQuest: { findMany: vi.fn(async () => [{ position: 2, thread: { id: 't1', title: 'Road', status: 'active', bookId: null } }]) },
}) as unknown as PrismaClient

describe('barTrace', () => {
  it('returns null for an unknown BAR', async () => {
    expect(await barTrace('nope', fake(null))).toBeNull()
  })
  it('joins the BAR to its threads, board links and mechanic', async () => {
    const t = await barTrace('b1', fake({ id: 'b1', title: 'X', moveType: 'wake_up', gmFace: 'shaman', mythId: null }))
    expect(t?.threads).toEqual([{ id: 't1', title: 'Road', status: 'active', bookId: null, position: 2 }])
    expect(t?.onBoard).toEqual([{ node: 'row:look-1', kind: 'cites', direction: 'in' }])
    expect(t?.mechanic.gmFace).toBe('shaman')
    expect(t?.mechanic.canon).toContain('wake_up')
  })
})
