import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import { claimTicket, pushTicket, steerTicket, unholdTicket } from './queue'
import { releaseDependents } from './concept-art'

// Real SQL for the claim guards (concept-art.ts): run against a disposable local Postgres only.
test('claim refuses an image ticket in claude and a build with no pictures, on PostgreSQL', async () => {
  const url = process.env.BOX_TEST_DATABASE_URL
  assert.ok(url, 'disposable test database required')
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(url).hostname))
  const db = new PrismaClient({ datasources: { db: { url } } })
  const tag = `ca-${Date.now()}`
  const draft = (k: string, title: string, lanes: string[]) => ({ sourceKey: `${tag}/${k}`, title, brief: 'x', lanes: lanes as never,
    basis: { rows: [], answer: '', label: '', steer: '', savedAt: '' } })
  try {
    // 1. A drawing posted to claude is placed in chatgpt, so the claude lane's deck does not hold it.
    const c = (await pushTicket(db, { ...draft('c', `Concept: ${tag} vibe frames`, ['claude']), explicitLanes: true })).ticket
    assert.equal(c.lane, 'chatgpt')
    // 2. Forced into claude by hand, with the tag, the claim SQL still skips it.
    await db.workTicket.update({ where: { id: c.id }, data: { lane: 'claude', lanes: ['claude'], state: 'ready' } })
    const tagged = await claimTicket(db, 'claude', 'w', new Date(), c.id)
    assert.equal(tagged, null, 'claude must not claim a ticket tagged needs image')
    assert.equal((await db.workTicket.findUnique({ where: { id: c.id } }))!.lane, 'chatgpt', 'the sweep moved it to the image lane')
    // 3. The image lane claims it.
    const got = await claimTicket(db, 'chatgpt', 'chatgpt:test', new Date(), c.id)
    assert.equal(got?.id, c.id)
    // 4. A build split behind a concept cannot be claimed or unheld until pictures exist.
    const b = (await pushTicket(db, { ...draft('b', `Build ${tag} village`, ['claude']), state: 'held' })).ticket
    const s = await steerTicket(db, b.id, 'split', 'test')
    assert.ok(s.ok)
    await db.workTicket.update({ where: { id: b.id }, data: { state: 'ready' } }) // even forced ready, the SQL refuses
    assert.equal(await claimTicket(db, 'claude', 'w', new Date(), b.id), null)
    await db.workTicket.update({ where: { id: b.id }, data: { state: 'held' } })
    assert.equal((await unholdTicket(db, b.id)).ok, false)
    const conceptId = (s as { split: { concept: { id: string } } }).split.concept.id
    await releaseDependents(db, conceptId, ['d'.repeat(64)], 'drawn')
    assert.equal((await unholdTicket(db, b.id)).ok, true)
    assert.equal((await claimTicket(db, 'claude', 'w', new Date(), b.id))?.id, b.id)
  } finally {
    await db.workTicket.deleteMany({ where: { sourceKey: { startsWith: tag } } })
    await db.workTicket.deleteMany({ where: { sourceKey: { startsWith: 'concept/' }, title: { contains: tag } } })
    await db.$disconnect()
  }
})
