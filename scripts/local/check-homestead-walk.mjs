// Offline contract test. No hosted scene, credentials, network, or author acceptance.
// Run with node --experimental-strip-types --test scripts/local/check-homestead-walk.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { commitLanding } from '../../src/lib/homestead/landing.ts'

const key = { instance: 'fixture-home', bed: 'fixture-plot', seed: 'original', milestone: 'plant', revision: 'soil:3' }
const session = { actor: 'owner', character: 'walker', sessionId: 'session:1' }
const sceneId = 'fixture-owned-scene'
const binding = { ...key, ...session, scene: sceneId, sourceRevision: 'seed:1' }
const stand = [2, 0, 0], contact = [3, 0, 0]
function fixture() {
  return {
    session: { ...session },
    route: { entry: 'commons', portal: 'homestead-portal', kind: 'owned', ...binding },
    // Actual adapters must derive traversability and adjacency from the registered scene.
    // In this tiny test graph, 0 -> 1 -> 2 is the only legal route to the adjacent stance.
    edges: ['0:1', '1:2'],
    samples: [{ tick: 1, node: 0 }, { tick: 2, node: 1 }, { tick: 3, node: 2 }],
    clip: { ...binding, action: 'plant', started: 4, interrupted: false },
    event: { ...binding, event: 'seed-landed', eventId: 'event:7', stand, contact,
      approachTick: 3, landingTick: 6, validThrough: 9, consumed: false },
    scene: { owner: session.actor, instance: key.instance, scene: sceneId, revision: key.revision,
      bed: { id: key.bed, owner: session.actor, instance: key.instance, state: 'tilled', stand, landing: contact, tolerance: 0.1 },
      source: { id: key.seed, revision: binding.sourceRevision, owner: session.actor, milestone: key.milestone, available: true } },
    satchel: [key.seed, 'unrelated'], history: [], tick: 7,
  }
}

// Model the server-owned evidence that the low-level landing transaction cannot infer.
// Never construct this from client coordinates, request claims or a picture.
function trustedWitness(s) {
  const { session: actor, route, samples, edges, clip, event } = s
  if (!actor || !event || !clip || route.entry !== 'commons' || route.kind !== 'owned' ||
      route.portal !== 'homestead-portal' || route.scene !== sceneId || !event.eventId?.trim() ||
      s.history.some(h => h.eventId === event.eventId)) return null
  if (!Object.keys(binding).every(k => route[k] === clip[k] && clip[k] === event[k]) ||
      !Object.keys(session).every(k => actor[k] === route[k])) return null
  if (samples.length < 2 || samples[0].node !== 0 || samples.at(-1).node !== 2 ||
      samples.at(-1).tick !== event.approachTick) return null
  for (const [index, sample] of samples.entries()) {
    if (!Number.isSafeInteger(sample.tick) || sample.tick < 0) return null
    if (index && (sample.tick !== samples[index - 1].tick + 1 ||
        !edges.includes(samples[index - 1].node + ':' + sample.node))) return null
  }
  if (clip.interrupted !== false || clip.action !== 'plant' || !Number.isSafeInteger(clip.started) ||
      !(event.approachTick < clip.started && clip.started < event.landingTick)) return null
  return event
}

function adapter(db) {
  return { canonicalScene: sceneId, async serializable(run) {
    const tx = structuredClone(db)
    const ok = await run({
      current: async () => tx.scene,
      witnessed: async () => trustedWitness(tx),
      tick: () => tx.tick,
      commit: async (scene, event) => {
        const index = tx.satchel.indexOf(event.seed)
        if (index < 0 || tx.history.some(h => h.eventId === event.eventId)) return false
        tx.satchel.splice(index, 1)
        scene.bed.state = 'occupied'
        scene.bed.seed = event.seed
        scene.source.available = false
        scene.revision = 'soil:4'
        scene.source.revision = 'seed:2'
        event.consumed = true
        tx.history.push({ ...event, entry: tx.route.entry, portal: tx.route.portal,
          walk: tx.samples, clipStart: tx.clip.started, committedRevision: scene.revision,
          committedSourceRevision: scene.source.revision })
        return true
      }
    })
    if (ok) Object.assign(db, tx)
    return ok
  } }
}

const attempt = db => commitLanding(db.session?.actor ?? '', key, adapter(db))
for (const [name, mutate] of Object.entries({
  guest: s => { s.session = null },
  'guest persistence': s => { s.route.kind = 'guest' },
  'deprecated Between': s => { s.route.entry = 'between' },
  'direct scene bypass': s => { s.route.portal = '' },
  'remote teleport': s => { s.samples.splice(1, 1) },
  'fenced even at matching stance': s => { s.edges.pop() },
  'no walked approach': s => { s.samples = [] },
  'changed character': s => { s.session.character = 'other' },
  'changed session': s => { s.session.sessionId = 'other' },
  'foreign instance': s => { s.scene.instance = 'other' },
  'foreign source': s => { s.scene.source.owner = 'other' },
  occupied: s => { s.scene.bed.state = 'occupied' },
  'stale soil': s => { s.scene.revision = 'soil:4' },
  'stale source': s => { s.scene.source.revision = 'seed:2' },
  'stale clock': s => { s.tick = 10 },
  'remote contact': s => { s.event.contact = [9,0,0] },
  'wrong milestone': s => { s.route.milestone = 'pick' },
  'interrupted after approach': s => { s.clip.interrupted = true },
  'clip start only': s => { s.event = null },
  'before seed lands': s => { s.tick = 5 },
  'missing event identity': s => { s.event.eventId = '' },
  'duplicate event after reload': s => { s.history.push({eventId:s.event.eventId}) },
})) test(name, async () => {
  const db = fixture()
  mutate(db)
  const before = structuredClone(db)
  assert.equal(await attempt(db), false)
  assert.deepEqual(db, before)
})

test('exact fixture receipt survives serialization and a replay has no effect', async () => {
  const db = fixture()
  assert.equal(await attempt(db), true)
  const reload = JSON.parse(JSON.stringify(db))
  assert.deepEqual(reload.history, [{ ...binding, event: 'seed-landed', eventId: 'event:7', stand, contact,
    approachTick: 3, landingTick: 6, validThrough: 9, consumed: true, entry: 'commons', portal: 'homestead-portal',
    walk: [{tick:1,node:0},{tick:2,node:1},{tick:3,node:2}], clipStart: 4,
    committedRevision: 'soil:4', committedSourceRevision: 'seed:2' }])
  assert.equal(reload.scene.bed.seed, key.seed)
  assert.deepEqual(reload.satchel, ['unrelated'])
  assert.equal(await attempt(reload), false)
  assert.deepEqual(reload, db)
})
