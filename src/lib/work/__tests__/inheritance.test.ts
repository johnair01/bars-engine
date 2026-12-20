/**
 * The inheritance manifest end to end, without a database: one undertaking is bound to the artifact it inherits, a worker
 * reads what it was handed, the ticket's done refuses the reading it never recorded, and a receiver that did not read the
 * manifest records its verdict. The db is a fixture; the guarded UPDATE answers `writes` as Postgres would count rows.
 */
import assert from 'node:assert/strict'
import {
  bindManifest, canonical, consumeManifest, difference, doneRefusal, manifestDigest, manifestOf, readManifest, verifyManifest,
} from '../manifests'
import { moveTicket, pushTicket } from '../queue'

const MANIFEST = { ref: 'records/capability-export-resident-activity-v1', sha256: 'a'.repeat(64), bytes: 1452,
  profile: 'record' as const, required: true }
const digest = manifestDigest(MANIFEST)
const BOUND = { ...MANIFEST, bound: { at: '2026-12-06T00:00:00.000Z', by: 'council', digest } }
const READ = { ...MANIFEST, at: '2026-12-06T00:20:00.000Z', by: 'thread: w1' }
const CONSUMED = { ...BOUND, consumed: READ }

function fakeDb(tickets: Record<string, unknown>[], writes = 1) {
  const sql: unknown[][] = []
  return {
    sql,
    workLane: { findMany: async () => [], upsert: async () => undefined },
    workTicket: {
      findUnique: async ({ where }: { where: { id?: string; sourceKey?: string } }) =>
        tickets.find(t => (where.id && t.id === where.id) || (where.sourceKey && t.sourceKey === where.sourceKey)) ?? null,
      findMany: async () => [],
      groupBy: async () => [],
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const t = tickets.find(x => x.id === where.id)!
        Object.assign(t, data)
        return t
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const t = { id: 't1', state: 'ready', ...data }
        tickets.push(t)
        return t
      },
      updateMany: async () => ({ count: 0 }),
    },
    $executeRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => { sql.push(values); return writes },
  }
}

const ready = (basis: Record<string, unknown> = { rows: ['a'] }) =>
  ({ id: 't1', state: 'ready', lane: 'claude', claimedBy: null, basis })
const claimed = (basis: Record<string, unknown>) =>
  ({ id: 't1', state: 'claimed', lane: 'claude', claimedBy: 'thread: w1', basis })

function testReadingOneArtifact() {
  const read = manifestOf({ ref: MANIFEST.ref, sha256: MANIFEST.sha256.toUpperCase(), bytes: 1452 })
  assert.deepEqual(read, { ok: true, manifest: { ...MANIFEST } })
  assert.equal(manifestOf({ sha256: MANIFEST.sha256, bytes: 1 }).ok, false)
  assert.equal(manifestOf({ ref: 'a b', sha256: MANIFEST.sha256, bytes: 1 }).ok, false)
  assert.equal(manifestOf({ ref: MANIFEST.ref, sha256: 'abc', bytes: 1 }).ok, false)
  assert.equal(manifestOf({ ref: MANIFEST.ref, sha256: MANIFEST.sha256, bytes: -1 }).ok, false)
  assert.equal(manifestOf({ ref: MANIFEST.ref, sha256: MANIFEST.sha256, bytes: 1.5 }).ok, false)
  assert.equal(manifestOf({ ref: MANIFEST.ref, sha256: MANIFEST.sha256, bytes: 1, profile: 'full' }).ok, false)

  // The same bytes have two digests under the two profiles (614-byte body against 1452-byte record).
  assert.notEqual(manifestDigest({ ...MANIFEST, profile: 'body' }), digest)
  assert.equal(manifestDigest({ ...MANIFEST }), digest)
  assert.match(canonical(MANIFEST), /record/)

  assert.equal(difference(MANIFEST, MANIFEST), null)
  assert.equal(difference(MANIFEST, { ...MANIFEST, ref: 'records/other' }), 'ref')
  assert.equal(difference(MANIFEST, { ...MANIFEST, profile: 'body' }), 'profile')
  assert.equal(difference(MANIFEST, { ...MANIFEST, bytes: 614 }), 'bytes')
  assert.equal(difference(MANIFEST, { ...MANIFEST, sha256: 'b'.repeat(64) }), 'sha256')

  // A required manifest gates the done; an optional one, or a consumed one, does not.
  assert.equal(doneRefusal(null), null)
  assert.equal(doneRefusal({ ...BOUND, required: false }), null)
  assert.equal(doneRefusal(CONSUMED), null)
  assert.match(String(doneRefusal(BOUND)), /api\/work\/:id\/manifest/)

  assert.equal(readManifest({ rows: ['a'] }), null)
  assert.equal(readManifest({ manifest: MANIFEST }), null)
  assert.deepEqual(readManifest({ manifest: CONSUMED }), CONSUMED)
}

async function testBinding() {
  const db = fakeDb([ready()])
  const at = new Date('2026-12-06T00:00:00.000Z')
  const first = await bindManifest(db as never, 't1', MANIFEST, 'council', at)
  assert.deepEqual(first, { ok: true, unchanged: false, manifest: { ...BOUND } })
  assert.equal(db.sql.length, 1)
  assert.deepEqual(JSON.parse(String(db.sql[0][0])), { ...BOUND })

  // The same manifest again is the same binding: a re-save is not a rebind and writes nothing.
  const bound = fakeDb([{ ...ready(), basis: { manifest: BOUND } }])
  assert.deepEqual(await bindManifest(bound as never, 't1', MANIFEST, 'council'),
    { ok: true, unchanged: true, manifest: { ...BOUND } })
  assert.equal(bound.sql.length, 0)

  // A different artifact is refused: the undertaking keeps what it was bound to.
  const changed = await bindManifest(fakeDb([{ ...ready(), basis: { manifest: BOUND } }]) as never, 't1',
    { ...MANIFEST, sha256: 'b'.repeat(64) }, 'council')
  assert.equal(changed.ok, false)
  assert.equal((changed as { status: number }).status, 409)

  // A manifest is bound before a worker takes the ticket, never after.
  const taken = fakeDb([{ ...ready(), state: 'claimed', claimedBy: 'thread: w1' }])
  assert.equal((await bindManifest(taken as never, 't1', MANIFEST, 'council') as { status: number }).status, 409)
  assert.equal(taken.sql.length, 0)
}

async function testReading() {
  const unclaimed = fakeDb([claimedRead()])
  assert.equal((await consumeManifest(unclaimed as never, 't1', MANIFEST, 'thread: w1') as { status: number }).status, 409)
  assert.equal(unclaimed.sql.length, 0)

  // Only the worker the claim names reads: another thread in the same lane is refused.
  const other = fakeDb([claimedRead()])
  assert.equal((await consumeManifest(other as never, 't1', MANIFEST, 'thread: w2') as { status: number }).status, 403)

  // The artifact the worker read is not the one the ticket inherits: the field that differs is named.
  const wrong = fakeDb([claimedRead()])
  const off = await consumeManifest(wrong as never, 't1', { ...MANIFEST, sha256: 'c'.repeat(64) }, 'thread: w1') as
    { ok: false; error: string }
  assert.equal(off.ok, false)
  assert.match(off.error, /sha256/)
  assert.equal(wrong.sql.length, 0)

  const db = fakeDb([claimedRead()])
  const read = await consumeManifest(db as never, 't1', MANIFEST, 'thread: w1')
  assert.equal(read.ok, true)
  assert.equal(db.sql.length, 1)
  const recorded = JSON.parse(String(db.sql[0][0])) as { by: string; sha256: string }
  assert.equal(recorded.by, 'thread: w1')
  assert.equal(recorded.sha256, MANIFEST.sha256)

  // The same reading again is the same receipt (a heartbeat re-sends it); a different one is refused.
  const done = fakeDb([claimed({ manifest: { ...BOUND, consumed: READ } })])
  assert.deepEqual(await consumeManifest(done as never, 't1', MANIFEST, 'thread: w1'),
    { ok: true, unchanged: true, manifest: { ...BOUND, consumed: READ } })
  assert.equal(done.sql.length, 0)
  assert.equal(((await consumeManifest(done as never, 't1', { ...MANIFEST, bytes: 614 }, 'thread: w1')) as
    { status: number }).status, 409)

  // A ticket that inherits nothing has nothing to read.
  const none = fakeDb([claimed({})])
  assert.equal((await consumeManifest(none as never, 't1', MANIFEST, 'thread: w1') as { status: number }).status, 409)
}

function claimedRead() {
  return claimed({ manifest: BOUND })
}

async function testVerifying() {
  // The outcome is verified after the reading, not instead of it.
  const unread = fakeDb([claimed({ manifest: BOUND })])
  assert.equal((await verifyManifest(unread as never, 't1', MANIFEST, 'council') as { status: number }).status, 409)
  assert.equal(unread.sql.length, 0)

  // The reader is not the receiver: a session does not verify its own reading.
  const own = fakeDb([claimed({ manifest: CONSUMED })])
  assert.equal((await verifyManifest(own as never, 't1', MANIFEST, 'thread: w1') as { status: number }).status, 409)
  assert.equal(own.sql.length, 0)

  // A receiver that read a different artifact is refused, and nothing is written.
  const wrong = fakeDb([claimed({ manifest: CONSUMED })])
  const off = await verifyManifest(wrong as never, 't1', { ...MANIFEST, profile: 'body' }, 'council') as
    { ok: false; error: string }
  assert.equal(off.ok, false)
  assert.match(off.error, /profile/)
  assert.equal(wrong.sql.length, 0)

  const db = fakeDb([claimed({ manifest: CONSUMED })])
  const verified = await verifyManifest(db as never, 't1', MANIFEST, 'council')
  assert.equal(verified.ok, true)
  assert.equal(db.sql.length, 1)
  assert.equal(JSON.parse(String(db.sql[0][0])).by, 'council')

  // The same receiver again is the same verdict; another one is refused.
  const twice = fakeDb([claimed({ manifest: { ...CONSUMED, verified: { at: 'at', by: 'council' } } })])
  assert.deepEqual(await verifyManifest(twice as never, 't1', MANIFEST, 'council'),
    { ok: true, unchanged: true, manifest: { ...CONSUMED, verified: { at: 'at', by: 'council' } } })
  assert.equal((await verifyManifest(twice as never, 't1', MANIFEST, 'owner') as { status: number }).status, 409)

  // A ticket that inherits nothing has no outcome to verify.
  assert.equal((await verifyManifest(fakeDb([claimed({})]) as never, 't1', MANIFEST, 'council') as
    { status: number }).status, 409)
}

async function testTicketCarriesInheritance() {
  const tickets: Record<string, unknown>[] = []
  const db = fakeDb(tickets)
  const pushed = await pushTicket(db as never, {
    sourceKey: 'council/gates/wq-look-3@A', title: 't', brief: 'b',
    basis: { rows: ['wq-look-3'], answer: 'A', label: 'A', steer: '', savedAt: '' },
    lanes: ['claude'], manifest: MANIFEST, by: 'council',
  })
  const basis = (pushed.ticket as { basis: Record<string, unknown> }).basis
  const carried = basis.manifest as { sha256: string; required: boolean; bound: { by: string; digest: string } }
  assert.equal(carried.sha256, MANIFEST.sha256)
  assert.equal(carried.required, true)
  assert.equal(carried.bound.by, 'council')
  assert.equal(carried.bound.digest, digest)
  assert.equal(tickets.length, 1)

  // done is refused while the worker has not recorded what it read...
  const t = tickets[0] as Record<string, unknown>
  t.state = 'claimed'; t.claimedBy = 'thread: w1'
  const unread = await moveTicket(db as never, 't1', 'claude', 'done', 'https://github.com/a/b/pull/1')
  assert.equal(unread.ok, false)
  assert.equal((unread as { status: number }).status, 409)

  // ...and goes ahead once it has.
  t.basis = { ...(t.basis as object), manifest: { ...BOUND, consumed: READ } }
  assert.deepEqual(await moveTicket(db as never, 't1', 'claude', 'done', 'https://github.com/a/b/pull/1'),
    { ok: true, ticket: t })
  assert.equal(t.state, 'done')

  // An optional manifest and a ticket with none never gate the done.
  const optional = fakeDb([claimed({ manifest: { ...BOUND, required: false } })])
  assert.equal((await moveTicket(optional as never, 't1', 'claude', 'done', 'no look: nothing to post')).ok, true)
  assert.equal((await moveTicket(fakeDb([claimed({})]) as never, 't1', 'claude', 'done', 'no look: nothing'))
    .ok, true)
}

const tests: [string, () => void | Promise<void>][] = [
  ['reads one artifact under one profile', testReadingOneArtifact],
  ['binds a manifest before a worker takes the ticket', testBinding],
  ['records the worker\'s own reading', testReading],
  ['verifies the outcome by a separate receiver', testVerifying],
  ['carries the inheritance from the push to the done', testTicketCarriesInheritance],
]

let failed = 0
async function main() {
  for (const [name, run] of tests) {
    try {
      await run()
      console.log(`ok ${name}`)
    } catch (e) {
      failed++
      console.error(`not ok ${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  assert.equal(failed, 0, `${tests.length - failed}/${tests.length} pass`)
  console.log(`${tests.length}/${tests.length} pass`)
}
main().catch(e => { console.error(e); process.exit(1) })
