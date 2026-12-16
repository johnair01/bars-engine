import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { playReadStored, playSayStored } from '../store'

// Explicit local-only qualification. Never connect this test to production or to a pooled remote URL.
describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('private play with migrated PostgreSQL', () => {
  it('enforces unique initial writes and atomic updates across independent DB clients', async () => {
    const url = new URL(process.env.DATABASE_URL ?? '')
    if (!['postgresql:', 'postgres:'].includes(url.protocol) || !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) {
      throw new Error('Requires an explicitly local disposable PostgreSQL database.')
    }
    const { PrismaClient } = await import('@prisma/client')
    const a = new PrismaClient(), b = new PrismaClient()
    const id = randomUUID()
    const ids = [id+'-a', id+'-b']
    try {
      await a.invite.create({data:{id, token:id}})
      await a.player.createMany({data:ids.map(playerId => ({
        id: playerId, name:'Synthetic private chat test', contactType:'email',
        contactValue:playerId+'@example.invalid', inviteId:id,
      }))})
      const game='synthetic'
      const seed=await playReadStored(a,ids[0],game)
      const plants=await Promise.all([a,b].map(db=>playSayStored(db,ids[0],game,'plant',seed.digest)))
      expect(plants.filter(p=>!p.refused)).toHaveLength(1)
      const current=await playReadStored(b,ids[0],game)
      const picks=await Promise.all([a,b].map((db,i)=>playSayStored(db,ids[0],game,'q1: synthetic '+i,current.digest)))
      expect(picks.filter(p=>!p.refused)).toHaveLength(1)
      const row=await a.privateChatPlay.findUniqueOrThrow({where:{playerId_game:{playerId:ids[0],game}}})
      expect(JSON.parse(row.state).events).toHaveLength(2)
      expect((await playReadStored(b,ids[1],game)).digest).toBe(seed.digest)
      expect(await a.privateChatPlay.count({where:{playerId:{in:ids}}})).toBe(1)
    } finally {
      await a.player.deleteMany({where:{id:{in:ids}}})
      await a.invite.deleteMany({where:{id}})
      await Promise.all([a.$disconnect(),b.$disconnect()])
    }
  })
})
