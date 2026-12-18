import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  owner: vi.fn(),
  move: vi.fn(),
  close: vi.fn(),
  retry: vi.fn(),
  unhold: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ db: { workTicket: {
  findFirst: m.findFirst, findUnique: m.findUnique, update: m.update,
} } }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: m.owner }))
vi.mock('@/lib/work/queue', () => ({
  moveTicket: m.move, closeTicket: m.close, retryTicket: m.retry, unholdTicket: m.unhold,
}))
import { POST } from '../route'

const call = (id: string, move: string) => POST(
  new NextRequest('http://localhost/api/work/' + id + '/' + move, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ result: 'attempt ordinary close' }),
  }),
  { params: Promise.resolve({ id, move }) },
)

describe('ordinary movement HTTP boundary', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    m.findFirst.mockResolvedValue(null)
    m.owner.mockResolvedValue(true)
  })

  it('returns indistinguishable not-found for private execution IDs before authentication or lifecycle dispatch', async () => {
    for (const move of ['heartbeat', 'done', 'failed', 'release', 'unhold', 'retry', 'close']) {
      const response = await call('private-job-id', move)
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: 'No such ticket' })
      expect(m.findFirst).toHaveBeenLastCalledWith({
        where: { id: 'private-job-id', lane: { not: 'box-execution' } },
        select: { lane: true, title: true, brief: true, basis: true },
      })
    }
    expect(m.findFirst).toHaveBeenCalledTimes(7)
    expect(m.findUnique).not.toHaveBeenCalled()
    expect(m.update).not.toHaveBeenCalled()
    expect(m.owner).not.toHaveBeenCalled()
    for (const op of [m.move, m.close, m.retry, m.unhold]) expect(op).not.toHaveBeenCalled()
  })

  it('does not allow an unrecognized ordinary ticket to bypass the common lookup', async () => {
    const response = await call('absent-job', 'close')
    expect(response.status).toBe(404)
    expect(m.owner).not.toHaveBeenCalled()
    expect(m.close).not.toHaveBeenCalled()
  })
})
