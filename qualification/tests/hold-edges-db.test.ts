/**
 * Pilot A of ticket cmy7hqa7q0ziv9o99n4mopwxk: the regression for cmy7mqdvi0zx09o9973lwojus (PR #1665) on real PostgreSQL,
 * through steerTicket itself. Copied onto the exact head under test; it changes no source there.
 */
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { steerTicket } from '../queue-recover'

vi.mock('server-only', () => ({}))
const url = process.env.HOLD_EDGES_TEST_DATABASE_URL!
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('local database only')
const db = new PrismaClient({ datasources: { db: { url } } }), db2 = new PrismaClient({ datasources: { db: { url } } })
const T = 'pilot-a', NODE = `ticket:${T}`
const hold = (nodes: string[], d = db) => steerTicket(d, T, 'hold', 'pilot', new Date(), { nodes, ...(nodes.length ? {} : { reason: 'no dependency' }) } as never)
const edges = () => db.boardEdge.findMany({ where: { toNode: { in: [NODE, 'ticket:pilot-other'] } }, orderBy: { fromNode: 'asc' } })
const live = async () => (await edges()).filter(e => e.toNode === NODE && !e.retiredAt).map(e => e.fromNode)
const seed = (fromNode: string, source: string, toNode = NODE) => db.boardEdge.create({ data: { board: 'council', fromNode, toNode, kind: 'blocks', source } })

beforeEach(async () => {
  await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS pilot_refuse ON board_edges')
  await db.boardEdge.deleteMany({ where: { toNode: { in: [NODE, 'ticket:pilot-other'] } } })
  await db.boardSave.deleteMany({ where: { docId: 'pilot-declares' } })
  await db.workTicket.deleteMany({ where: { id: T } })
  await db.workTicket.create({ data: { id: T, sourceKey: 'pilot/a', title: 'pilot', brief: 'b', basis: { keep: 'history' }, lanes: ['chatgpt'], lane: 'chatgpt', state: 'held', attempts: 2, result: 'why' } })
})
afterAll(async () => { await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS pilot_refuse ON board_edges'); await db.$disconnect(); await db2.$disconnect() })

describe('an explicit re-hold on real PostgreSQL', () => {
  it('replaces the superseded hold edge, keeps its row, and leaves the ticket held with its history', async () => {
    await hold(['record:old']); await hold(['ticket:new'])
    expect(await live()).toEqual(['ticket:new'])
    expect((await edges()).find(e => e.fromNode === 'record:old')?.retiredAt).toBeInstanceOf(Date)
    expect(await db.workTicket.findUnique({ where: { id: T } })).toMatchObject({ state: 'held', attempts: 2, result: 'why', basis: { keep: 'history', waits: { on: ['ticket:new'] } } })
  })
  it("keeps another writer's edge, another ticket's edge, and a pair a record itself declares", async () => {
    await seed('record:independent', 'record-save'); await seed('record:old', 'hold:waitsOn', 'ticket:pilot-other')
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: 'pilot-declares', data: { links: [{ to: NODE, kind: 'blocks' }] } } })
    await hold(['record:pilot-declares', 'record:old']); await hold(['ticket:new'])
    expect(await live()).toEqual(['record:independent', 'record:pilot-declares', 'ticket:new'])
    expect((await edges()).find(e => e.toNode === 'ticket:pilot-other')?.retiredAt).toBeNull()
  })
  it('is safe to repeat, empties for a hold with no dependency, and revives a retired edge without a second row', async () => {
    await hold(['record:old']); await hold(['ticket:new']); await hold(['ticket:new'])
    expect(await edges()).toHaveLength(2)
    await hold([]); expect(await live()).toEqual([])
    await hold(['record:old']); expect(await live()).toEqual(['record:old'])
    expect(await edges()).toHaveLength(2)
  })
  it('rolls the ticket back when an edge write fails', async () => {
    await hold(['record:old'])
    const before = await db.workTicket.findUnique({ where: { id: T } })
    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION pilot_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.retired_at IS NOT NULL THEN RAISE EXCEPTION 'pilot refuses'; END IF; RETURN NEW; END $$`)
    await db.$executeRawUnsafe('CREATE TRIGGER pilot_refuse BEFORE UPDATE ON board_edges FOR EACH ROW EXECUTE FUNCTION pilot_refuse()')
    await expect(hold(['ticket:new'])).rejects.toThrow()
    expect(await db.workTicket.findUnique({ where: { id: T } })).toEqual(before)
    expect(await live()).toEqual(['record:old'])
  })
  it('two holds at once leave the edges and the ticket saying the same thing', async () => {
    for (let i = 0; i < 20; i++) {
      await Promise.all([hold([`record:a${i}`]), hold([`record:b${i}`], db2)])
      const t = await db.workTicket.findUnique({ where: { id: T } })
      expect(await live()).toEqual((t!.basis as any).waits.on)
    }
  })
})
