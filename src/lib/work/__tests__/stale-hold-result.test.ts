import { describe, expect, it, vi } from 'vitest'
import { NO_ELIGIBLE_LANE, claimTicket, steerTicket } from '../queue'

const now = new Date('2026-12-19T00:00:00Z')

function steerDb(result: string | null, state = 'held') {
  const update = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 't1', ...data }))
  const d = {
    workLane: { findMany: vi.fn(async () => []) },
    workTicket: {
      findUnique: vi.fn(async () => ({ id: 't1', state, lane: 'claude', lanes: ['claude'], basis: {}, result })),
      update,
    },
  } as never
  return { d, update }
}

describe('a stale admission-hold result', () => {
  it('is cleared when a held ticket is steered to a lit lane', async () => {
    const { d, update } = steerDb(NO_ELIGIBLE_LANE)
    await steerTicket(d, 't1', 'claude', 'test', now)
    const data = update.mock.calls[0][0].data
    expect(data.state).toBe('ready')
    expect(data.result).toBeNull()
  })
  it('leaves any other result alone on a steer', async () => {
    const { d, update } = steerDb('auto-held: claimed 3 times and never closed')
    await steerTicket(d, 't1', 'claude', 'test', now)
    expect(update.mock.calls[0][0].data).not.toHaveProperty('result')
  })
  it('changes no result on a steer to hold', async () => {
    const { d, update } = steerDb(NO_ELIGIBLE_LANE, 'ready')
    await steerTicket(d, 't1', 'hold', 'test', now)
    expect(update.mock.calls[0][0].data).not.toHaveProperty('result')
  })
  it('is cleared by the claim, and the claim keeps other results', async () => {
    const queryRaw = vi.fn(async (..._a: unknown[]) => [{ id: "t1" }])
    const d = { workTicket: { updateMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }, $queryRaw: queryRaw } as never
    await claimTicket(d, 'claude', 'tick worker', now)
    const text = (queryRaw.mock.calls[0][0] as unknown as string[]).join('?').replace(/\s+/g, ' ')
    expect(text).toContain(`"result" = CASE WHEN "result" LIKE 'admission-hold: no eligible lane;%' THEN NULL ELSE "result" END`)
    expect(NO_ELIGIBLE_LANE.startsWith('admission-hold: no eligible lane;')).toBe(true)
  })
})
