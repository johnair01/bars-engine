import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => true }))
vi.mock('@/lib/marks/chalk', () => ({ withChalk: (html: string) => html }))
vi.mock('@/lib/board/data', () => ({ boardData: async () => null }))
vi.mock('@/lib/studio/live', async (real) => ({
  ...(await real<typeof import('@/lib/studio/live')>()),
  readLive: async () => { throw new Error('store down') },
}))

const get = async (query: string) => {
  const { GET } = await import('../route')
  return GET(new NextRequest('http://localhost/board/studio' + query))
}

describe('the Studio with the store down', () => {
  it('shows the cold state on the boat and the Stores, and names no GitHub ledger', async () => {
    for (const q of ['', '?stores=1']) {
      const r = await get(q), text = await r.text()
      expect(r.status).toBe(503)
      expect(text).toBe('The board store could not be read. Try again in a minute.')
    }
  })
  it('holds the Hearth cold in the Shaman loop', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://localhost:1/none')
    const r = await get('?shaman=1')
    expect(r.status).toBe(200)
    expect(await r.text()).toContain('"id":"store-cold"')
    vi.unstubAllEnvs()
  })
})
