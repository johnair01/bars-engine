import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const auth = vi.hoisted(() => ({ getCurrentPlayer: vi.fn() }))
vi.mock('@/lib/auth', () => auth)
import { GET } from '../route'

const get = (q: string) => ({ nextUrl: { searchParams: new URLSearchParams(q) } }) as never

describe('GET /api/worldsmith/session', () => {
  beforeEach(() => auth.getCurrentPlayer.mockReset())
  it('answers visitor with no session', async () => {
    auth.getCurrentPlayer.mockResolvedValue(null)
    const r = await GET(get('env=steven-portal')); const j = await r.json()
    expect(r.status).toBe(200); expect(j.state).toBe('visitor')
  })
  it('ignores a client-claimed admin in the URL', async () => {
    auth.getCurrentPlayer.mockResolvedValue({ id: 'p1', name: 'A', roles: [] })
    const j = await (await GET(get('env=steven-portal&admin=1&state=admin'))).json()
    expect(j.state).toBe('signed-in-no-character'); expect(j.grants.publish).toBe(false)
  })
  it('400s on a bad environment', async () => {
    auth.getCurrentPlayer.mockResolvedValue(null)
    expect((await GET(get('env=key'))).status).toBe(400)
  })
})
