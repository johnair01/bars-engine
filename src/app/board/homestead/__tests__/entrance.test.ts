import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  player: { id: 'real-owner' } as { id: string } | null,
  firstEntry: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => state.player }))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/between/farm-store', () => ({ initializeOwnerHomestead: state.firstEntry }))
import { POST } from '../enter/route'

const url = 'https://example.test/board/homestead/enter'
const submit = (fields: Record<string, string> = {}, origin: string | null = 'https://example.test') =>
  POST(new Request(url, {
    method: 'POST',
    headers: origin === null ? {} : { origin },
    body: new URLSearchParams(fields),
  }))

describe('canonical Homestead explicit entrance form', () => {
  beforeEach(() => {
    state.player = { id: 'real-owner' }
    state.firstEntry.mockReset().mockResolvedValue({ status: 'ready', homeId: 'home' })
  })
  it('refuses a cross-site or missing origin before any owner mutation', async () => {
    expect((await submit({}, 'https://foreign.test')).status).toBe(403)
    expect((await submit({}, 'null')).status).toBe(403)
    expect((await submit({}, null)).status).toBe(403)
    expect(state.firstEntry).not.toHaveBeenCalled()
  })
  it('refuses anonymous access', async () => {
    state.player = null
    expect((await submit()).status).toBe(401)
    expect(state.firstEntry).not.toHaveBeenCalled()
  })
  it('refuses caller-chosen owner, home, slot or placement inputs', async () => {
    for (const [name, value] of [['playerId','other'], ['homeId','other-home'], ['slot','4'], ['act','plant']]) {
      expect((await submit({ [name]: value })).status).toBe(400)
    }
    expect(state.firstEntry).not.toHaveBeenCalled()
  })
  it('registers only the authenticated actor and returns to canonical Home', async () => {
    const barId = 'c' + 'a'.repeat(24)
    const answer = await submit({ barId })
    expect(answer.status).toBe(303)
    expect(answer.headers.get('location')).toBe('https://example.test/board/homestead?barId=' + barId)
    expect(answer.headers.get('cache-control')).toBe('private, no-store')
    expect(state.firstEntry).toHaveBeenCalledTimes(1)
    expect(state.firstEntry).toHaveBeenCalledWith({}, 'real-owner')
  })
  it('reports a blocked entrance without redirecting to a foreign or legacy farm', async () => {
    state.firstEntry.mockResolvedValue({ status: 'blocked' })
    expect((await submit()).headers.get('location')).toBe('https://example.test/board/homestead?entrance=blocked')
  })
  it('surfaces a retry after a transient store failure, not a fake success', async () => {
    state.firstEntry.mockRejectedValue(new Error('unavailable'))
    expect((await submit()).headers.get('location')).toBe('https://example.test/board/homestead?entrance=retry')
  })
})
