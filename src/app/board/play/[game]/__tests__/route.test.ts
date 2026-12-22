import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// The durable page's route: the player's own board session, the same playReadStored/playSayStored engine and digest guard.
const auth = vi.hoisted(() => ({ player: { id: 'player-a' } as { id: string } | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => auth.player }))
const db = vi.hoisted(() => ({ marker: 'db' }))
vi.mock('@/lib/db', () => ({ db }))
const store = vi.hoisted(() => ({ read: vi.fn(), say: vi.fn() }))
vi.mock('@/lib/cultivation/chat/store', () => ({ playReadStored: store.read, playSayStored: store.say }))
vi.mock('server-only', () => ({}))

import { GET, POST } from '../route'

const ctx = (game = 'dinner') => ({ params: Promise.resolve({ game }) })
const req = (body?: unknown) => new NextRequest('https://bars-engine.vercel.app/board/play/dinner', {
  method: body === undefined ? 'GET' : 'POST',
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
} as never)

const answer = {
  game: 'dinner', phase: 'seed' as const, digest: 'a'.repeat(64),
  moves: [{ n: 1, id: 'plant', line: 'Plant this BAR', needs: 'none' as const }],
  text: 'BAR "dinner": not planted yet.\nWhat\'s next:\n1. Plant this BAR',
}

describe('the durable BAR play page', () => {
  beforeEach(() => { auth.player = { id: 'player-a' }; store.read.mockReset(); store.say.mockReset() })

  it('sends a visitor with no sign-in to /login and back', async () => {
    auth.player = null
    const res = await GET(req(), ctx())
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toContain('/login?returnTo=')
  })

  it('refuses a bad BAR name and draws the card for a signed-in player', async () => {
    const bad = await GET(req(), ctx('../etc'))
    expect(bad.status).toBe(400)
    expect(await bad.text()).toContain('Not a BAR name')
    store.read.mockResolvedValue(answer)
    const res = await GET(req(), ctx())
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('Plant this BAR')
    expect(html).toContain('dinner')
    expect(store.read).toHaveBeenCalledWith(db, 'player-a', 'dinner')
  })

  it('posts a pick through playSayStored and refuses a stale digest with the refreshed card', async () => {
    store.say.mockResolvedValue({
      ...answer, refused: 'This BAR changed since you last saw it (state aaaaaaaaaaaa). Here is where it stands now.',
    })
    const res = await POST(req({ say: '1', digest: 'old-digest' }), ctx())
    expect(res.status).toBe(200)
    expect(store.say).toHaveBeenCalledWith(db, 'player-a', 'dinner', '1', 'old-digest', { by: 'board-play-page' })
    const body = await res.json()
    expect(body.isError).toBe(true)
    expect(body.view.refused).toContain('This BAR changed since you last saw it')
    expect(body.view.moves[0].id).toBe('plant')
  })

  it('refuses missing say or digest and a visitor with no sign-in', async () => {
    expect((await POST(req({ digest: 'd' }), ctx())).status).toBe(400)
    expect((await POST(req({ say: '1' }), ctx())).status).toBe(400)
    auth.player = null
    expect((await POST(req({ say: '1', digest: 'd' }), ctx())).status).toBe(401)
    expect(store.say).not.toHaveBeenCalled()
  })
})
