import { describe, expect, it, vi } from 'vitest'
import { closingRow } from '../closing-read'
import { recordErrors } from '../records'

const written: { collection: string; docId: string; data: Record<string, unknown> }[] = []
vi.mock('../store', () => ({ latestDoc: async () => closingRow('t1', 'Count', 'Built it.') }))
vi.mock('../session-write-governed', () => ({ sessionWriteGoverned: async (_db: unknown, docs: typeof written) => { written.push(...docs); return { written: [], refused: [] } } }))
vi.mock('../edges-write', () => ({ edgesAfterWrite: async () => [] }))

describe('recording a closing read', () => {
  it('keeps his answer as a record the board accepts, with the award it would take', async () => {
    const { recordClosingRead } = await import('../closing-read-db')
    await recordClosingRead({} as never, 'closing-read-t1-1', { choice: 'A' })
    expect(written[0].docId).toBe('closeread-closing-read-t1-1')
    expect(recordErrors(written[0].data)).toEqual([])
    expect(written[0].data.body).toContain('award_vibeulon target ticket:t1, emotion Triumph, delta 3')
  })
})
