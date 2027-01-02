import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', () => ({ after: (fn: () => unknown) => { void fn() } }))

import { continueAfterReceipt, hasEvidence, parentOf, readCheckpoint, sweepContinuations, eventKey, verifyKey } from '../continuation'
import { moveTicket, closeTicket } from '../queue'

// Done means merged: these tickets name pull requests, so GitHub's answer is stood in for as merged.
vi.mock('@/lib/board/pr-state', async original => ({
  ...await original<typeof import('@/lib/board/pr-state')>(),
  readPullsKeyless: async (nodes: string[]) => nodes.map(node => ({ node, readAt: '', state: 'closed', merged: true })),
}))

type Row = Record<string, any>
/** Just enough of Prisma: tickets by id or sourceKey, and the lane table with a unique key. */
function fakeDb(tickets: Row[], lanes: Row[] = []) {
  return {
    tickets, lanes,
    workLane: {
      findMany: async ({ where }: any = {}) => lanes.filter(l =>
        (where?.dry === undefined || l.dry === where.dry) && (!where?.lane?.startsWith || l.lane.startsWith(where.lane.startsWith))
        && (!where?.updatedAt?.lt || l.updatedAt < where.updatedAt.lt)),
      findUnique: async ({ where }: any) => lanes.find(l => l.lane === where.lane) ?? null,
      create: async ({ data }: any) => { if (lanes.some(l => l.lane === data.lane)) throw Object.assign(new Error('unique'), { code: 'P2002' }); const r = { dryUntil: null, note: null, updatedAt: new Date(), ...data }; lanes.push(r); return r },
      update: async ({ where, data }: any) => { const l = lanes.find(x => x.lane === where.lane)!; Object.assign(l, data); return l },
      deleteMany: async () => ({ count: 0 }),
    },
    // No note is left on this work (notes.ts).
    workLoopClaim: { findFirst: async () => null },
    boardEdge: { findFirst: async () => null, findMany: async () => [] },
    workTicket: {
      findUnique: async ({ where }: any) => tickets.find(t => (where.id && t.id === where.id) || (where.sourceKey && t.sourceKey === where.sourceKey)) ?? null,
      groupBy: async () => [],
      create: async ({ data }: any) => { const t = { id: `v${tickets.length}`, state: 'ready', result: null, ...data }; tickets.push(t); return t },
      update: async ({ where, data }: any) => { const t = tickets.find(x => x.id === where.id)!; Object.assign(t, data); return t },
      updateMany: async ({ where, data }: any) => {
        const t = tickets.find(x => x.id === where.id && (!where.state || x.state === where.state) && (!where.claimedBy || x.claimedBy === where.claimedBy)
          && (where.attempts === undefined || x.attempts === where.attempts) && (!where.lane || x.lane === where.lane))
        if (!t) return { count: 0 }
        Object.assign(t, data); return { count: 1 }
      },
    },
  } as any
}

const PARENT = 'cmxjfg76202pv2oehm245ajd4'
const CHILD = 'cmxl89d0s0h4i2oehcx84xm59'
const PR = 'https://github.com/johnair01/bars-engine/pull/1387'
const parent = (over: Row = {}) => ({ id: PARENT, lane: 'chatgpt', state: 'ready', title: 'Q03.1', ...over })
const child = (over: Row = {}) => ({ id: CHILD, lane: 'claude', state: 'done', title: 'Q03.1 offline gap', result: `${PR} head f80cacb`, claimedBy: 'w',
  brief: `Follow-up child of Q03.1 ${PARENT}, prior ticket done.`, basis: { ruling: 'Ok do that next move', basis: 'chat' }, ...over })

describe('receipt-driven continuation', () => {
  it('finds the parent from the brief or the basis, and only when one is named', () => {
    expect(parentOf(child())).toBe(PARENT)
    expect(parentOf({ brief: 'plain', basis: { continuation: { parent: PARENT } } })).toBe(PARENT)
    expect(parentOf({ brief: 'no parent here', basis: {} })).toBeNull()
  })
  it('wants evidence in a done receipt', () => {
    expect(hasEvidence(PR)).toBe(true)
    expect(hasEvidence('abc1234 pushed')).toBe(true)
    expect(hasEvidence('done')).toBe(false)
  })

  it('a done receipt files one bounded check, records the move and the parent checkpoint, and never completes the parent', async () => {
    const db = fakeDb([parent(), child()])
    expect(await continueAfterReceipt(db, child())).toBe('moved')
    const v = db.tickets.find((t: Row) => t.sourceKey === verifyKey(PARENT, CHILD))
    expect(v).toMatchObject({ lane: 'claude', state: 'ready' })
    expect(v.brief).toContain('Do not complete or edit the parent')
    expect(v.basis.continuation).toMatchObject({ parent: PARENT, verifies: CHILD })
    const cp = await readCheckpoint(db, PARENT)
    expect(cp).toMatchObject({ seq: 1, parentCompleted: false })
    expect(cp!.events[0]).toMatchObject({ outcome: 'done', status: 'moved', move: v.id })
    expect(db.tickets.find((t: Row) => t.id === PARENT)).toEqual(parent())
  })

  it('a duplicate receipt does nothing twice', async () => {
    const db = fakeDb([parent(), child()])
    await continueAfterReceipt(db, child())
    expect(await continueAfterReceipt(db, child())).toBe('replay')
    expect(db.tickets.filter((t: Row) => t.sourceKey === verifyKey(PARENT, CHILD))).toHaveLength(1)
    expect((await readCheckpoint(db, PARENT))!.seq).toBe(1)
  })

  it('a restart after the event but before the move settles it once, from the sweep or a replayed receipt', async () => {
    const db = fakeDb([parent(), child()])
    const ev = { eventId: 'e', ticket: CHILD, outcome: 'done', digest: 'd', occurredAt: new Date().toISOString(), parent: PARENT, verifies: null, status: 'received' }
    db.lanes.push({ lane: eventKey(CHILD, 'done'), dry: false, note: JSON.stringify(ev), updatedAt: new Date() })
    expect(await sweepContinuations(db)).toEqual({ e: 'moved' })
    expect(await sweepContinuations(db)).toEqual({})
    expect(db.tickets.filter((t: Row) => t.sourceKey === verifyKey(PARENT, CHILD))).toHaveLength(1)
    // and a replayed receipt for a stored-but-unsettled event settles it too
    const db2 = fakeDb([parent(), child()])
    db2.lanes.push({ lane: eventKey(CHILD, 'done'), dry: false, note: JSON.stringify(ev), updatedAt: new Date() })
    expect(await continueAfterReceipt(db2, child())).toBe('moved')
  })

  it('treats only a unique-key violation as a replay; any other store error is not hidden', async () => {
    const db = fakeDb([parent(), child()])
    db.workLane.create = async () => { throw new Error('connection lost') }
    expect(await continueAfterReceipt(db, child())).toBe('received')
    expect(db.tickets).toHaveLength(2)
  })

  it('a failure receipt suspends and files no check', async () => {
    const db = fakeDb([parent(), child({ state: 'failed', result: 'build broke' })])
    expect(await continueAfterReceipt(db, child({ state: 'failed', result: 'build broke' }))).toBe('suspended')
    expect(db.tickets).toHaveLength(2)
    expect((await readCheckpoint(db, PARENT))!.events[0]).toMatchObject({ status: 'suspended', reason: 'failure-receipt' })
  })

  it('suspends with no authority, then resumes only when authority is recorded, with no retry loop', async () => {
    const c = child({ basis: {} })
    const db = fakeDb([parent(), c])
    expect(await continueAfterReceipt(db, c)).toBe('suspended')
    expect((await readCheckpoint(db, PARENT))!.events[0].reason).toBe('no-authority')
    expect(await sweepContinuations(db)).toEqual({ [`${CHILD}:done:${(JSON.parse(db.lanes[0].note).eventId.split(':')[2])}`]: 'unchanged' })
    expect(db.tickets).toHaveLength(2)
    c.basis = { ruling: 'recorded now', basis: 'chat' }
    const out = await sweepContinuations(db)
    expect(Object.values(out)).toEqual(['moved'])
    expect(db.tickets).toHaveLength(3)
  })

  it('a done receipt with no evidence suspends; a missing or finished parent never gets a check', async () => {
    const bare = child({ result: 'done' })
    expect(await continueAfterReceipt(fakeDb([parent(), bare]), bare)).toBe('suspended')
    const gone = fakeDb([child()])
    expect(await continueAfterReceipt(gone, child())).toBe('suspended')
    expect(gone.tickets).toHaveLength(1)
    const fin = fakeDb([parent({ state: 'done' }), child()])
    expect(await continueAfterReceipt(fin, child())).toBe('ignored')
    expect(fin.tickets).toHaveLength(2)
  })

  it('suspends when no lane is lit for the check, and lifts once the held check is released', async () => {
    const db = fakeDb([parent(), child()], [{ lane: 'claude', dry: true, dryUntil: null, note: null, updatedAt: new Date() }])
    expect(await continueAfterReceipt(db, child())).toBe('suspended')
    const v = db.tickets.find((t: Row) => t.sourceKey === verifyKey(PARENT, CHILD))
    expect(v.state).toBe('held')
    expect((await readCheckpoint(db, PARENT))!.events[0].reason).toBe('no-eligible-lane')
    v.state = 'ready'; v.result = null
    expect(Object.values(await sweepContinuations(db))).toEqual(['moved'])
  })

  it('the check\'s own receipt is recorded on the checkpoint and moves nothing further', async () => {
    const db = fakeDb([parent(), child()])
    await continueAfterReceipt(db, child())
    const v = db.tickets.find((t: Row) => t.sourceKey === verifyKey(PARENT, CHILD))
    Object.assign(v, { state: 'done', result: `${PR} exit 0, 12 assertions` })
    expect(await continueAfterReceipt(db, v)).toBe('recorded')
    expect(db.tickets).toHaveLength(3)
    const cp = await readCheckpoint(db, PARENT)
    expect(cp!.events.map(e => e.status)).toEqual(['moved', 'recorded'])
    expect(cp!.parentCompleted).toBe(false)
  })

  it('moveTicket and closeTicket carry the receipt into the continuation, and a broken store never fails the move', async () => {
    const db = fakeDb([parent(), child({ state: 'claimed', result: null })])
    const r = await moveTicket(db, CHILD, 'claude', 'done', `${PR} head f80cacb`, new Date())
    expect(r.ok).toBe(true)
    expect(db.tickets.some((t: Row) => t.sourceKey === verifyKey(PARENT, CHILD))).toBe(true)
    const c2 = child({ id: 'cmx2222222222222222222222', state: 'held', brief: `child of x ${PARENT}` })
    const db2 = fakeDb([parent(), c2])
    const k = await closeTicket(db2, c2.id, `closed, ${PR}`, 'council')
    expect(k.ok).toBe(true)
    expect(db2.lanes.some((l: Row) => l.lane === eventKey(c2.id, 'done'))).toBe(true)
    const broken = fakeDb([parent(), child({ state: 'claimed', result: null })])
    broken.workLane.create = async () => { throw new Error('boom') }
    broken.workLane.findUnique = async () => { throw new Error('boom') }
    expect((await moveTicket(broken, CHILD, 'claude', 'done', PR, new Date())).ok).toBe(true)
  })
})
