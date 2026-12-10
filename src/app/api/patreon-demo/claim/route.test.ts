import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ player: vi.fn(), save: vi.fn(), find: vi.fn(), create: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: m.player }))
vi.mock('@/lib/db', () => ({ db: { patreonDemoSave: { findUnique: m.save }, customBar: { findUnique: m.find, create: m.create } } }))
import { POST } from './route'

const req = (b: unknown) => new Request('http://x/api/patreon-demo/claim', { method: 'POST', body: JSON.stringify(b) })
const LINE = 'Recipe BAR: Moon soup | stirred: x | goal: 100 Hours of Cultivation'

describe('POST /api/patreon-demo/claim', () => {
  beforeEach(() => { Object.values(m).forEach(f => f.mockReset()) })
  it('needs a signed-in player', async () => {
    m.player.mockResolvedValue(null)
    expect((await POST(req({ guest: 'k3m9x2p7qa4c' }))).status).toBe(401)
  })
  it('creates one patreon BAR with the chosen goal, and not twice', async () => {
    m.player.mockResolvedValue({ id: 'p1' })
    m.save.mockResolvedValue({ data: { name: 'Ana', rbar: LINE } })
    m.find.mockResolvedValueOnce(null)
    const r = await (await POST(req({ guest: 'k3m9x2p7qa4c' }))).json()
    expect(r.claimed).toBe(true)
    const d = m.create.mock.calls[0][0].data
    expect(d).toMatchObject({ creatorId: 'p1', campaignRef: 'patreon', campaignGoal: '100 Hours of Cultivation' })
    m.find.mockResolvedValueOnce({ id: r.barId, creatorId: 'p1' })
    await POST(req({ guest: 'k3m9x2p7qa4c' }))
    expect(m.create).toHaveBeenCalledTimes(1)
  })
  it('refuses a code another player claimed', async () => {
    m.player.mockResolvedValue({ id: 'p2' })
    m.save.mockResolvedValue({ data: { name: 'Ana', rbar: LINE } })
    m.find.mockResolvedValue({ id: 'x', creatorId: 'p1' })
    expect((await POST(req({ guest: 'k3m9x2p7qa4c' }))).status).toBe(409)
  })
})
