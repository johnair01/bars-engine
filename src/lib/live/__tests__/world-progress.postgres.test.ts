import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const session = vi.hoisted(() => ({ player: null as { id: string; name: string } | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.player }))

// Local disposable database only, like the other private play tests.
describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('a gifted world keeps its owner\'s place on their account', () => {
  it('is taken through the link, saves, and the same link brings the owner back and nobody else', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Requires a local disposable PostgreSQL database.')
    vi.stubEnv('PLAYER_SESSION_SECRET', 'y'.repeat(40))
    const { db } = await import('@/lib/db')
    const { createInvite } = await import('../world-stewards')
    const claim = await import('@/app/steward/claim/[world]/route'), progress = await import('@/app/api/worlds/[world]/progress/route')
    const id = randomUUID(), world = 'w-' + id.slice(0, 8), owner = { id: id + '-owner', name: 'Owner' }, other = { id: id + '-other', name: 'Other' }
    const ctx = { params: Promise.resolve({ world }) }
    const call = async (body: unknown) => { const r = await progress.POST(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }), ctx); return { status: r.status, body: await r.json() } }
    try {
      await db.invite.create({ data: { id, token: id } })
      await db.player.createMany({ data: [owner, other].map(p => ({ ...p, contactType: 'test', contactValue: p.id, inviteId: id })) })
      const made = await createInvite({ world, owner: true }, 'player:' + other.id, async () => true)
      if (!made.ok) throw new Error(made.error)
      const here = `http://localhost/steward/claim/${world}?t=${made.token}`
      const open = async () => { const r = await claim.GET(new NextRequest(here), ctx); return { status: r.status, html: await r.text() } }

      session.player = owner
      const taken = await claim.POST(new NextRequest(here, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams({ t: made.token }) }), ctx)
      const key = /sv=([^&]+)/.exec((await taken.json()).landing)![1]
      expect(await call({ key })).toEqual({ status: 200, body: { found: false } })
      expect((await call({ key, run: 'run1', save: 'first place' })).body.saved).toBe(true)
      expect((await call({ key, run: 'run1', save: 'second place' })).body.saved).toBe(true)
      expect((await call({ key })).body).toMatchObject({ found: true, run: 'run1', save: 'second place' })

      // Starting over keeps the run it replaces.
      await call({ key, run: 'run2', save: 'fresh start' })
      const rows = await db.betweenPrivate.findMany({ where: { playerId: owner.id, key: 'world:' + world } })
      expect(rows).toHaveLength(1)
      expect(rows[0].data).toMatchObject({ save: 'fresh start', before: { run: 'run1', save: 'second place' } })

      // The spent link: back in for the owner, a sign-in for a signed-out visitor, closed to everyone else.
      const back = await open()
      expect(back.status).toBe(200)
      expect((await call({ key: /sv=([\w.-]+)/.exec(back.html)![1] })).body.save).toBe('fresh start')
      session.player = null
      expect((await open()).html).toContain('/login?returnTo=')
      session.player = other.id === owner.id ? null : { id: id + '-third', name: 'Third' }
      expect((await open()).status).toBe(410)

      expect((await call({ key: key.slice(0, -2) + 'AA' })).status).toBe(401)
      expect((await call({ key, run: 'run2', save: 'x'.repeat(210_000) })).status).toBe(413)
      const grant = await db.boardSave.findFirstOrThrow({ where: { collection: 'world-stewards', docId: world }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] })
      await db.boardSave.create({ data: { board: grant.board, collection: grant.collection, docId: world, source: 'test', recordedAt: new Date(), record: 'test', data: { world, stewards: [] } } })
      expect((await call({ key })).status).toBe(401)
    } finally {
      await db.boardSave.deleteMany({ where: { docId: world } })
      await db.betweenGarden.deleteMany({ where: { startedById: owner.id } })
      await db.player.deleteMany({ where: { id: { startsWith: id } } })
      await db.invite.deleteMany({ where: { id } })
    }
  })
})
