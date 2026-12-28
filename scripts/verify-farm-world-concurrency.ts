// Real PostgreSQL qualification. Never run against an application database.
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import { agentChange, loadWorld, agentRevert } from '../src/lib/between/farm-world-store'

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.equal(process.env.FARM_WORLD_DISPOSABLE_DB, '1')
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.pathname, '/farm_world_qualification')
  const db = new PrismaClient()
  const garden = 'qualification-world'
  const player = 'qualification-player-a'
  const t = '2026-12-15T20:00:00Z'
  const input = { kind: 'object', object: 'lantern', slot: 9, captureId: 'fixture-creation', text: 'First Light' }
  try {
    await db.betweenGarden.create({ data: { id: garden, startedById: player, inviteToken: garden, data: {} } })
    const results = await Promise.all([agentChange(db, garden, player, input, t), agentChange(db, garden, player, input, t)])
    assert(results.every(r => r.ok && r.change))
    assert.equal(results[0].ok && results[0].change?.id, results[1].ok && results[1].change?.id)
    assert.equal((await loadWorld(db, garden, player)).changes.length, 1)
    console.log('PASS concurrent identical first placement: one row, one change ID')
    await Promise.all([agentChange(db, garden, player, { ...input, slot: 10 }, t), agentChange(db, garden, player, { ...input, slot: 11 }, t)])
    const world = await loadWorld(db, garden, player)
    assert.deepEqual(world.changes.map(c => c.slot).sort((a,b) => a-b), [9,10,11])
    console.log('PASS concurrent distinct placements survive')
    assert.equal((await loadWorld(db, garden, 'qualification-player-b')).changes.length, 0)
    console.log('PASS separate player document')
    const first = world.changes.find(c => c.slot === 9)!
    await agentRevert(db, garden, player, first.id, 'fixture', t)
    await agentChange(db, garden, player, input, t)
    const fresh = await loadWorld(db, garden, player)
    assert.equal(fresh.changes.filter(c => c.slot === 9 && c.status === 'applied').length, 1)
    assert.equal(fresh.changes.filter(c => c.slot === 9 && c.status === 'reverted').length, 1)
    console.log('PASS re-placement after revert')
  } finally {
    await db.$disconnect()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
