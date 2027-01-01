import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { CreationDb } from '@/lib/live/player-creations'

describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('A creation keeps itself on disposable PostgreSQL', () => {
  it('stays one creation through a change and forgets none of the acts that arrive together', async () => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL ?? '').hostname)) throw new Error('Local database required')
    const { db } = await import('@/lib/db')
    const { changeCreation, keepCreation, myCreations, readCreation, reviseCreation } = await import('@/lib/live/player-creations')
    const store = db as unknown as CreationDb
    const id = randomUUID(), a = id + '-a', b = id + '-b', barId = id + '-seed'
    const recipe = (material: string) => ({ version: 2, shape: 'd12', material })
    try {
      await db.invite.create({ data: { id, token: id } })
      await db.player.createMany({ data: [a, b].map(p => ({ id: p, name: 'Local test principal', contactType: 'email', contactValue: p + '@example.invalid', inviteId: id })) })
      await db.customBar.create({ data: { id: barId, creatorId: a, title: 'Seed', description: 'Seed', visibility: 'private', rootId: barId } })
      const made = await keepCreation(store, a, { barId, label: 'My die', recipe: recipe('jade') })
      if (!made.ok) throw new Error(made.error)
      const die = made.creation.id
      await Promise.all([
        ...Array.from({ length: 8 }, (_, i) => changeCreation(store, a, die, { kind: 'act', eventId: 'roll-' + i })),
        reviseCreation(store, a, die, recipe('bronze')),
      ])
      const back = await readCreation(store, a, die)
      expect(back).toMatchObject({ ok: true, creation: { id: die, barId, recipe: recipe('bronze') } })
      expect(back.ok && back.creation.events).toHaveLength(8)
      expect((await myCreations(store, a)).creations).toHaveLength(1)
      expect(await reviseCreation(store, b, die, recipe('gold'))).toMatchObject({ ok: false, status: 404 })
    } finally { await db.$disconnect() }
  }, 30_000)
})
