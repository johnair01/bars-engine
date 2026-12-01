import { describe, expect, it, vi } from 'vitest'
import { claimTicket } from '../queue'

describe('claimTicket takes only a ready ticket (spec FR-006)', () => {
  it('selects with state = ready, so a held, claimed, failed or done ticket cannot be claimed by id', async () => {
    const queryRaw = vi.fn(async () => [])
    const db = { workTicket: { updateMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0), findMany: vi.fn(async () => []) }, $queryRaw: queryRaw } as never
    expect(await claimTicket(db, 'claude', 'worker', new Date('2026-12-01T00:00:00Z'), 'held-one')).toBeNull()
    const sql = (queryRaw.mock.calls[0] as unknown as [TemplateStringsArray])[0].join('?')
    expect(sql).toMatch(/"state" = 'ready'/)
    expect(sql).toMatch(/"id" = \(\s*SELECT "id" FROM "work_tickets" WHERE "lane" = \?\s+AND "state" = 'ready'/)
  })
})
