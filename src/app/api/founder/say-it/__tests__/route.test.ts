import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const currentPlayer = vi.fn()
const saySeedDone = vi.fn()
vi.mock('@/lib/between/store', () => ({ currentPlayer: (...a: unknown[]) => currentPlayer(...a) }))
vi.mock('@/lib/founder-gate/say-it-server', () => ({ saySeedDone: (...a: unknown[]) => saySeedDone(...a) }))

import { POST } from '../route'
const req = (body: unknown) => new Request('http://x/api/founder/say-it', { method: 'POST', body: JSON.stringify(body) }) as never

describe('POST /api/founder/say-it', () => {
  beforeEach(() => { currentPlayer.mockReset(); saySeedDone.mockReset() })
  it('wants a signed-in player', async () => {
    currentPlayer.mockResolvedValue(null)
    expect((await POST(req({ seed: 'a', line: 'b' }))).status).toBe(401)
  })
  it('wants a seed and a line', async () => {
    currentPlayer.mockResolvedValue({ id: 'p1' })
    expect((await POST(req({ seed: 3 }))).status).toBe(400)
  })
  it('passes the player id from the cookie, not the body', async () => {
    currentPlayer.mockResolvedValue({ id: 'p1' })
    saySeedDone.mockResolvedValue({ ok: true })
    const res = await POST(req({ seed: 'Raise Awareness', line: 'told her', playerId: 'evil' }))
    expect(res.status).toBe(200)
    expect(saySeedDone).toHaveBeenCalledWith({ playerId: 'p1', domain: 'Raise Awareness', line: 'told her' })
  })
  it('answers 422 with the reason when refused', async () => {
    currentPlayer.mockResolvedValue({ id: 'p1' })
    saySeedDone.mockResolvedValue({ ok: false, why: 'no' })
    expect((await POST(req({ seed: 'x', line: 'y' }))).status).toBe(422)
  })
})
