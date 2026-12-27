import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { alignmentCheck } from '../bar-alignment'
import { closingRow } from '../closing-read'

const written: { data: Record<string, unknown> }[] = []
let refused: string[] = []
vi.mock('../store', () => ({ latestDoc: async () => closingRow('t1', 'Accept a card', 'done') }))
vi.mock('../edges-write', () => ({ edgesAfterWrite: async () => {} }))
vi.mock('../session-write-governed', () => ({ sessionWriteGoverned: async (_db: unknown, docs: typeof written) => { written.push(...docs); return { written: [], refused } } }))

import { recordClosingRead } from '../closing-read-db'

const save = () => recordClosingRead({} as PrismaClient, 'closing-read-t1-1', { steer: 'Triumph 3, Peace 2.' })

describe('the record kept from a charge', () => {
  it('passes the alignment rule a new bar record meets', async () => {
    await save()
    expect((await alignmentCheck('closeread-closing-read-t1-1', written[0].data, async () => null)).ok).toBe(true)
  })
  it('says so when the board refuses it', async () => {
    refused = ['no']
    await expect(save()).rejects.toThrow('no')
  })
})
