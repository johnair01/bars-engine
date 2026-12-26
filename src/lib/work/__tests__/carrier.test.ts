import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/board/store', () => ({
  latestDoc: async (_b: string, collection: string, docId: string) =>
    [...w.saves].reverse().find(s => s.collection === collection && s.docId === docId)?.data ?? null,
}))
import { fileAnswer } from '../carrier'
import { steerTicket } from '../queue'
import { sweepTickets } from '../sweep'
import { ticketFromSave } from '../from-save'
import { unworkedRead } from '../unworked'
import { ticketFromAnswer } from '../ticket'

/** The board and the queue in memory: just the calls these paths make. */
function world(tickets: Record<string, any>[], dry: string[] = []) {
  const saves: Record<string, any>[] = []
  let clock = 0
  const touch = (t: Record<string, any>, data: object) => Object.assign(t, data, { updatedAt: new Date(++clock) })
  const pick = (w: Record<string, any>) => tickets.find(t => (w.id && t.id === w.id) || (w.sourceKey && t.sourceKey === w.sourceKey)) ?? null
  const db = {
    boardSave: {
      findMany: async ({ where }: any) => [...saves].reverse().filter(s => (where.collection.in ?? [where.collection]).includes(s.collection)
        && (!where.docId || where.docId.in.includes(s.docId))),
      create: async ({ data }: any) => { saves.push(data); return data },
    },
    workLane: { findMany: async () => dry.map(lane => ({ lane, dry: true, dryUntil: null, note: null, updatedAt: new Date() })) },
    workTicket: {
      findUnique: async ({ where }: any) => { const t = pick(where); return t && { ...t } },
      findUniqueOrThrow: async ({ where }: any) => ({ ...pick(where)! }),
      findMany: async ({ where }: any) => tickets.filter(t => (!where.id?.in || where.id.in.includes(t.id))
        && (!where.sourceKey?.in || where.sourceKey.in.includes(t.sourceKey))),
      groupBy: async () => [],
      create: async ({ data }: any) => { const t = { id: `made${tickets.length}`, state: 'ready', attempts: 0, ...data }; tickets.push(touch(t, {})); return t },
      update: async ({ where, data }: any) => touch(pick(where)!, data),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const t = pick(where)
        if (!t || (where.state && t.state !== where.state) || (where.updatedAt && +t.updatedAt !== +where.updatedAt)) return { count: 0 }
        touch(t, data); return { count: 1 } }),
    },
  }
  return { db: db as any, saves, tickets }
}

const BATCH = 'cmbatchticket000000000003'
const batch = (over = {}) => ({ id: BATCH, sourceKey: 'mcp/read-ship-batch-3', title: 'Read ship batch 3', brief: 'Read the batch.', state: 'held', lane: 'claude',
  lanes: ['claude'], attempts: 1, claimedBy: null, result: null, updatedAt: new Date(0), basis: { rows: [], waits: { on: ['row:ship-batch-3'] } }, ...over })
const row = (over = {}) => ({ kind: 'questions', q: 'Ship them?', carrier: `ticket:${BATCH}`,
  options: [{ v: 'A', label: 'Ship all five', c: 'One session merges all five.', then: 'Merge #1 to #5.' }, { v: 'B', label: 'Not yet', nowork: true }], ...over })
const claimable = (ts: Record<string, any>[]) => ts.filter(t => t.state === 'ready')

let w: ReturnType<typeof world>
const answer = async (doc: Record<string, unknown>, docId = 'ship-batch-3') => {
  const data = { savedAt: new Date().toISOString(), ...doc }
  w.saves.push({ id: `s${w.saves.length}`, board: 'council', collection: 'questions', docId, data, receivedAt: new Date() })
  return ticketFromSave(w.db, 'council', 'questions', docId, data)
}
const ask = (data: object, docId = 'ship-batch-3') => w.saves.push({ id: `s${w.saves.length}`, board: 'council', collection: 'rows', docId, data, receivedAt: new Date() })

describe('one answer, one ticket', () => {
  beforeEach(() => { w = world([batch(), batch({ id: 'cmwaitsfortheship00000001', sourceKey: 'mcp/other', title: 'Waits for the ship' })]); ask(row()) })

  it('wakes the batch ticket with what he chose, and files no other', async () => {
    expect(await answer({ choice: 'A' })).toMatchObject({ id: BATCH, state: 'ready', created: false })
    expect(w.tickets).toHaveLength(2)
    expect(claimable(w.tickets).map(t => t.id)).toEqual([BATCH])
    expect(w.tickets[0].brief).toMatch(/^Read the batch\.[\s\S]*Ship all five[\s\S]*Merge #1 to #5\./)
    expect(w.tickets[0].basis).toMatchObject({ rows: ['ship-batch-3'], carried: [{ answer: 'A' }] })
  })
  it('leaves a ticket that only waits on the question held', async () => {
    await answer({ choice: 'A' })
    expect(w.tickets[1].state).toBe('held')
  })
  it('adds nothing on a second save or on the hourly sweep, open or shipped', async () => {
    await answer({ choice: 'A' }); await answer({ choice: 'A' })
    expect(await sweepTickets(w.db)).toMatchObject({ looked: 1, created: 0 })
    w.tickets[0].state = 'done'
    expect(await sweepTickets(w.db)).toMatchObject({ created: 0 })
    expect(w.tickets).toHaveLength(2)
    expect(w.tickets[0].basis.carried).toHaveLength(1)
  })
  it('is put right by the sweep when the save itself failed', async () => {
    w.saves.push({ id: 'x', board: 'council', collection: 'questions', docId: 'ship-batch-3', data: { choice: 'A' }, receivedAt: new Date() })
    expect(await sweepTickets(w.db, { dry: true })).toMatchObject({ created: 1 })
    expect(claimable(w.tickets)).toEqual([])
    await sweepTickets(w.db)
    expect(claimable(w.tickets).map(t => t.id)).toEqual([BATCH])
  })
  it('hears a no that asks for no work', async () => {
    expect(await answer({ choice: 'B' })).toMatchObject({ id: BATCH, state: 'ready' })
    expect(w.tickets[0].brief).toContain('Not yet')
  })
  it('counts as a ticket in the unworked read', async () => {
    await answer({ choice: 'A' })
    w.tickets[0].state = 'claimed'
    expect((await unworkedRead(w.db, 0, new Date(Date.now() + 1000))).unworked).toEqual([])
  })
  it('leaves a claimed ticket with its chat, and refuses to park it on the answered question', async () => {
    Object.assign(w.tickets[0], { state: 'claimed', claimedBy: 'chat', leaseUntil: new Date(9e12) })
    expect(await answer({ choice: 'A' })).toMatchObject({ id: BATCH, state: 'claimed' })
    expect(w.tickets[0]).toMatchObject({ claimedBy: 'chat', basis: { carried: [{ answer: 'A' }] } })
    expect(w.tickets).toHaveLength(2)
    w.tickets[0].state = 'ready'
    expect(await steerTicket(w.db, BATCH, 'hold', 'mcp', new Date(), { nodes: ['row:ship-batch-3'], reason: null })).toMatchObject({ ok: false, status: 409 })
    expect(await steerTicket(w.db, BATCH, 'hold', 'mcp', new Date(), { nodes: [], reason: 'owner-choice' })).toMatchObject({ ok: true })
  })
  it.each([['done', { state: 'done' }], ['failed', { state: 'failed' }], ['gone', { id: 'cmsomethingelse0000000001' }]])('files a ticket when the carrier is %s', async (_n, over) => {
    Object.assign(w.tickets[0], over)
    expect(await answer({ choice: 'A' })).toMatchObject({ created: true, state: 'ready' })
    expect(await answer({ choice: 'B' })).toBeNull()
    expect(w.tickets).toHaveLength(3)
  })
  it('files a ticket when the carrier rests in a lane whose lamp is out', async () => {
    w = world([batch()], ['claude']); ask(row())
    expect(await answer({ choice: 'A' })).toMatchObject({ created: true })
  })
  it('tries again when the ticket moved between the read and the write', async () => {
    w.db.workTicket.updateMany.mockResolvedValueOnce({ count: 0 })
    expect(await answer({ choice: 'A' })).toMatchObject({ id: BATCH, state: 'ready' })
  })
  it('files its own ticket for a question that names no carrier', async () => {
    ask(row({ carrier: undefined }), 'door-1')
    expect(await answer({ choice: 'A' }, 'door-1')).toMatchObject({ created: true, state: 'ready' })
    expect(await answer({ choice: 'B' }, 'door-1')).toBeNull()
    expect(ticketFromAnswer('council', 'questions', 'door-1', { choice: 'A' }, row({ carrier: 'the batch' }) as never)).not.toHaveProperty('carrier')
    expect(await fileAnswer(w.db, ticketFromAnswer('council', 'questions', 'door-1', { choice: 'A' }, row({ carrier: undefined }) as never)!)).toMatchObject({ created: false })
  })
})
