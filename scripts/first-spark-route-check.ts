/**
 * First Spark real local HTTP/DB regression. No production targets.
 * Start a disposable workspace with scripts/local/dev.sh dev (no DEV_PLAYER_ID).
 * Run scripts/local/dev.sh run -- npx tsx scripts/first-spark-route-check.ts
 * Requires the local seed, Next server and Prisma. Leaves synthetic fixture rows
 * in the disposable database for inspection. Browser rendering is separate.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dbBase as db } from '../src/lib/db'

async function main() {
  assert.equal(process.env.BARS_LOCAL, '1', 'Use scripts/local/dev.sh run')
  assert(!process.env.DEV_PLAYER_ID, 'Do not force a single player identity')
  assert(!process.env.BARS_KEEP_SECRETS || process.env.BARS_KEEP_SECRETS === '0', 'Disable outbound secrets')
  const local = (u: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
  assert(local(new URL(process.env.DATABASE_URL || '')), 'Local DB only')
  const origin = new URL(readFileSync('.local-dev/url', 'utf8').trim())
  assert(local(origin) && origin.protocol === 'http:', 'Local HTTP only')
  const seed = await db.player.findUniqueOrThrow({ where: { id: 'test-admin' }, select: { inviteId: true } })
  const run = randomUUID()
  async function player(label: string) {
    const id = 'spark-' + label + '-' + run
    return db.player.create({ data: { id, name: 'Fixture ' + label, contactType: 'email', contactValue: id + '@example.invalid', inviteId: seed.inviteId, onboardingComplete: true } })
  }
  const a = await player('a'), b = await player('b')
  const today = new Date().toISOString().slice(0, 10)
  async function request(path: string, playerId?: string, data?: object) {
    const url = new URL('/api/between/' + path, origin)
    const response = await fetch(url, {
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000),
      headers: { ...(playerId ? { cookie: 'bars_player_id=' + playerId } : {}), ...(data ? { 'content-type': 'application/json' } : {}) },
      ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
    })
    return { status: response.status, data: await response.json() }
  }
  const quest = (p?: string, data?: object) => request('quest-bar' + (data ? '' : '?all=1'), p, data)
  const farm = (p: string, data?: object) => request('farm' + (data ? '' : '?today=' + today), p, data ? { ...data, today } : undefined)
  const check = (name: string) => console.log('PASS ' + name)
  const sentence = 'Synthetic First Spark fixture ' + run
  const seal = [[[0.2, 0.3], [0.6, 0.7]]]
  const taken = await quest(a.id, { do: 'take', sentence, seal })
  assert.equal(taken.status, 200)
  const id = taken.data.barId
  assert.equal(typeof id, 'string')
  const saved = await db.customBar.findUniqueOrThrow({ where: { id } })
  assert.equal(saved.creatorId, a.id)
  assert.equal(saved.visibility, 'private')
  const hand = await db.handSlot.findMany({ where: { playerId: a.id, barId: id } })
  assert.equal(hand.length, 1)
  check('quest creates private BAR and actual Hand row')
  const reread = await quest(a.id)
  const card = reread.data.bars.find((x: {id:string}) => x.id === id)
  assert.equal(card.sentence, sentence)
  assert.deepEqual(card.seal, seal)
  assert.equal((await quest()).status, 401)
  assert(!(await quest(b.id)).data.bars.some((x: {id:string}) => x.id === id))
  check('same seal and identity; guest and second real fixture isolated')
  const initialA = await farm(a.id), initialB = await farm(b.id)
  assert.equal(initialA.status, 200)
  assert.equal(initialB.status, 200)
  const mana = initialA.data.farm.mana
  const failed = await farm(a.id, { act: 'plant', i: 17, barId: id, line: ' ' })
  assert.equal(failed.status, 422)
  assert.equal((await farm(a.id)).data.farm.mana, mana)
  const foreign = await farm(b.id, { act: 'plant', i: 17, barId: id, line: sentence })
  assert.equal(foreign.status, 422)
  const missing = await farm(b.id, { act: 'plant', i: 17, barId: 'missing-' + run, line: sentence })
  assert.equal(missing.status, 422)
  assert.deepEqual((await farm(b.id)).data.farm, initialB.data.farm)
  check('refused combined plant, missing and foreign BAR leave farm unchanged')
  const planted = await farm(a.id, { act: 'plant', i: 17, barId: id, line: sentence })
  assert.equal(planted.status, 200)
  assert.equal(planted.data.farm.mana, mana - 5)
  const duplicate = await farm(a.id, { act: 'plant', i: 18, barId: id, line: sentence })
  assert.equal(duplicate.status, 422)
  const reloaded = await farm(a.id)
  assert.equal(reloaded.data.farm.slots['17'].plant.barId, id)
  assert.equal(reloaded.data.farm.mana, mana - 5)
  check('same BAR planted once and retrieved in fresh HTTP request')
  assert.equal((await quest(b.id, { do: 'report', barId: id, ending: 'tried', whatHappened: 'fixture' })).status, 400)
  assert.equal((await quest(a.id, { do: 'report', barId: id, ending: 'tried', whatHappened: 'Synthetic action, not a real-life claim' })).status, 200)
  assert((await quest(a.id)).data.bars.find((x: {id:string}) => x.id === id).ended)
  check('quest report persisted; foreign report denied')
  const ripe = await farm(a.id, { act: 'ripen', i: 17, line: 'Synthetic fixture action' })
  assert.equal(ripe.status, 200)
  const picked = await farm(a.id, { act: 'pick', i: 17 })
  assert.equal(picked.status, 200)
  assert.equal(picked.data.harvest.fromBarId, id)
  assert.equal(picked.data.mint, 1)
  assert.equal((await farm(a.id, { act: 'pick', i: 17 })).status, 422)
  const final = await farm(a.id)
  assert.equal(final.data.farm.harvests.filter((x: {fromBarId:string}) => x.fromBarId === id).length, 1)
  check('harvest lineage, serial repeat refusal; not concurrent mint ledger proof')
  for (let i = 1; i < 6; i++) {
    const r = await quest(a.id, { do: 'take', sentence: 'Fixture fill ' + run + ' ' + i, seal })
    assert.equal(r.status, 200)
  }
  const full = await db.handSlot.findMany({ where: { playerId: a.id, barId: { not: null } } })
  assert.equal(full.length, 6)
  const overflow = await quest(a.id, { do: 'take', sentence: 'Fixture overflow ' + run, seal })
  assert.equal(overflow.status, 200)
  assert.equal(await db.handSlot.count({ where: { playerId: a.id, barId: overflow.data.barId } }), 0)
  const retained = await db.customBar.findUniqueOrThrow({ where: { id: overflow.data.barId } })
  assert.equal(retained.creatorId, a.id)
  assert.equal(retained.visibility, 'private')
  check('full Hand retains overflow BAR in database; Vault UI not tested')
  console.log(JSON.stringify({ run, accountA: a.id, accountB: b.id, barId: id, status: 'PASS local HTTP/DB; browser and concurrent reward ledger outstanding' }))
}
main().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => db.$disconnect())
