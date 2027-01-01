import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { CreationDb } from '@/lib/live/player-creations'

const session = vi.hoisted(() => ({ playerId: null as string | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.playerId ? { id: session.playerId } : null }))

describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('One die through the workbenches on disposable PostgreSQL', () => {
  it('stays one die, leaves a BAR at each bench, and tells only its owner', async () => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL ?? '').hostname)) throw new Error('Local database required')
    const { db } = await import('@/lib/db')
    const { awardCommonsSeed } = await import('@/lib/live/commons-first-adventure-seed')
    const { changeCreation, keepAtBench } = await import('@/lib/live/player-creations')
    const { draftWhere } = await import('@/lib/vault-queries')
    const all = await import('@/app/api/creations/route'), one = await import('@/app/api/creations/[id]/route')
    const store = db as unknown as CreationDb, base = 'https://local.invalid/api/creations'
    const id = randomUUID(), a = id + '-a', b = id + '-b'
    const recipe = (material: string) => ({ version: 2, shape: 'd12', material })
    const send = (method: string, body: unknown) => new Request(base, { method, headers: { origin: 'https://local.invalid', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const at = (die: string) => ({ params: Promise.resolve({ id: die }) })
    try {
      await db.invite.create({ data: { id, token: id } })
      await db.player.createMany({ data: [a, b].map(p => ({ id: p, name: 'Local test principal', contactType: 'email', contactValue: p + '@example.invalid', inviteId: id })) })
      const given = await awardCommonsSeed(db as never, a, 'Ask someone how they are')
      if (!given.ok) throw new Error(given.error)
      // The garden plants the seed by changing this same BAR (native-bar.ts); its own test plays that through.
      await db.customBar.update({ where: { id: given.seed.id }, data: { type: 'bar', status: 'active', gardenId: 'personal:' + a } })

      session.playerId = a
      const making = { barId: given.seed.id, label: 'My die', recipe: recipe('jade') }
      const made = await all.POST(send('POST', making))
      expect(made.status).toBe(201)
      const die: string = (await made.json()).creation.id
      const set = { kind: 'keep', eventId: 'set-1', bench: 'worldsmith', decided: 'Anyone who stops here', changed: 'Set down in the Commons' }
      // Everything at once, and the same requests again: a slow phone retries.
      await Promise.all([
        ...Array.from({ length: 6 }, (_, i) => changeCreation(store, a, die, { kind: 'act', eventId: 'roll-' + i })),
        ...Array.from({ length: 3 }, () => one.PATCH(send('PATCH', set), at(die))),
        ...Array.from({ length: 2 }, () => all.POST(send('POST', making))),
      ])
      expect((await one.PATCH(send('PATCH', { kind: 'keep', eventId: 'recast', bench: 'sigil-foundry', decided: 'It should be warmer', changed: 'Recast in bronze', recipe: recipe('bronze') }), at(die))).status).toBe(200)

      const mine = await (await one.GET(new Request(base), at(die))).json()
      expect(mine).toMatchObject({ ok: true, creation: { id: die, recipe: recipe('bronze') } })
      const events = mine.creation.events.map((e: { id: string }) => e.id)
      expect([...events].sort()).toEqual(['made', 'recast', 'roll-0', 'roll-1', 'roll-2', 'roll-3', 'roll-4', 'roll-5', 'set-1'])
      expect(mine.line.map((x: { bench: string; changed: string }) => [x.bench, x.changed])).toEqual([
        ['garden-of-ideas', 'Planted in the Garden of Ideas'], ['sigil-foundry', 'Made a die in jade'],
        ['worldsmith', 'Set down in the Commons'], ['sigil-foundry', 'Recast in bronze']])
      expect((await (await all.GET(new Request(base))).json()).creations).toHaveLength(1)
      const rows = await db.customBar.findMany({ where: { rootId: given.seed.id, questSource: 'commons-workbench' }, orderBy: { createdAt: 'asc' } })
      expect(rows.map(r => r.parentId)).toEqual([given.seed.id, rows[0].id, rows[1].id])
      expect(rows.every(r => r.visibility === 'private' && r.reward === 0 && r.type === 'bar')).toBe(true)
      expect(await db.vibulon.count({ where: { ownerId: a } })).toBe(0)
      // Making things never uses up the drafts a player may hold; only the seed is counted, as before.
      expect(await db.customBar.count({ where: draftWhere(a) })).toBe(1)

      session.playerId = b
      expect((await one.GET(new Request(base), at(die))).status).toBe(404)
      expect((await one.PATCH(send('PATCH', { ...set, eventId: 'theirs' }), at(die))).status).toBe(404)
      expect(await keepAtBench(store, b, die, { ...set, bench: 'worldsmith', eventId: 'theirs' })).toMatchObject({ ok: false, status: 404 })
    } finally { session.playerId = null; await db.$disconnect() }
  }, 30_000)
})
