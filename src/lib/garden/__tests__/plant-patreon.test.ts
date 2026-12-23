import { describe, it, expect, vi, beforeEach } from 'vitest'

const update = vi.fn()
vi.mock('@/lib/db', () => ({
  db: {
    customBar: { findUnique: vi.fn().mockResolvedValue({ seedMetabolization: null }), update: (a: unknown) => update(a) },
    handSlot: { updateMany: vi.fn() },
  },
}))
vi.mock('@/lib/lenses/ensure', () => ({ personalGardenId: (id: string) => `g-${id}` }))
vi.mock('@/lib/bar-seed-metabolization/parse', () => ({ mergeSeedMetabolization: () => ({}) }))

import { writePlantTriadToBar } from '../plant'

const triad = { experienceIntent: 'x', dissatisfaction: ['a'], satisfaction: ['b'] }

describe('writePlantTriadToBar patreon tag', () => {
  beforeEach(() => update.mockClear())
  it('tags a known goal by title', async () => {
    await writePlantTriadToBar('p1', 'b1', triad, 'Book Tour')
    expect(update.mock.calls[0][0].data).toMatchObject({ campaignRef: 'patreon', campaignGoal: 'tour' })
  })
  it('tags a known goal by key', async () => {
    await writePlantTriadToBar('p1', 'b1', triad, 'hours')
    expect(update.mock.calls[0][0].data).toMatchObject({ campaignRef: 'patreon', campaignGoal: 'hours' })
  })
  it('leaves untagged when goal is missing or unknown', async () => {
    await writePlantTriadToBar('p1', 'b1', triad)
    await writePlantTriadToBar('p1', 'b1', triad, 'nonsense')
    for (const c of update.mock.calls) expect(c[0].data).not.toHaveProperty('campaignRef')
  })
})
