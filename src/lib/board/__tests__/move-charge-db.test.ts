/**
 * Every move ends with its own charge card, and a press on that card in chat lands, on real PostgreSQL. Run:
 * scripts/local/dev.sh run -- sh -c 'GRAPH_TEST_DATABASE_URL=$DATABASE_URL npx vitest run src/lib/board/__tests__/move-charge-db.test.ts'
 */
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@prisma/client'

vi.mock('server-only', () => ({}))
// This suite reads the charge card. The named-worker gate is read in named-worker-gate.test.ts; here the move's agent holds the claim.
vi.mock('@/lib/work/worker', async (orig) => ({
  ...(await orig<object>()),
  signatureByName: async () => ({ worker: { id: 'p-test', name: 'Test' }, lane: 'claude', summoner: 'Wendell', claimId: 'c-test' }),
}))
const URL = process.env.GRAPH_TEST_DATABASE_URL
const LOCAL = !!URL && /@(127\.0\.0\.1|localhost)[:/]/.test(URL)
const WHO = { via: 'council-token' } as never
const OWNER = { via: 'oauth', playerId: 'mc-owner', scope: 'council', clientId: 'claude.ai' } as never
type Row = Record<string, any>
const body = (r: { content: unknown[] }) => JSON.parse((r.content[0] as { text: string }).text) as Row

describe.skipIf(!LOCAL)('the charge card on every move, on real PostgreSQL', () => {
  let db: PrismaClient
  const T = `mc${Date.now().toString(36)}`, OTHER = `${T}x`
  const ids: Row = {}
  const log = async (args: Row) => {
    const { logMoveTool } = await import('@/lib/mcp/council-route-core-b')
    const r = await logMoveTool({ ticket: T, dry: false, agent: 'test', ...args }, WHO)
    expect(r.isError, JSON.stringify(r.content)).toBe(false)
    return body(r)
  }
  const newest = async (collection: string, docId: string) =>
    (await db.boardSave.findFirst({ where: { board: 'council', collection, docId }, orderBy: { receivedAt: 'desc' } }))?.data as Row | undefined
  const press = async (id: string, charges: Row[]) => {
    const { answerLook, showLook } = await import('@/lib/board/look-app/look')
    const { PRESS_META } = await import('@/lib/board/look-app/owner-ruling')
    const seal = ((await showLook({ id }, OWNER, 'k')) as Row)._meta[PRESS_META][id]
    return answerLook({ id, press: seal, play: { move: 'charge', charges } }, OWNER, 'k')
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = URL
    vi.stubEnv('BOARD_OWNER_PLAYER_ID', 'mc-owner')
    db = new PrismaClient({ datasources: { db: { url: URL } } })
    // A database built from schema.prisma has the heads table without the trigger that fills it; production has both.
    const sql = readFileSync('prisma/migrations/20261207130000_board_doc_heads/migration.sql', 'utf8')
    const fn = sql.indexOf('CREATE OR REPLACE FUNCTION'), drop = sql.indexOf('DROP TRIGGER'), make = sql.indexOf('CREATE TRIGGER')
    for (const part of [sql.slice(fn, drop), sql.slice(drop, make), sql.slice(make, sql.indexOf(';', make) + 1)]) await db.$executeRawUnsafe(part)
    for (const id of [T, OTHER]) await db.workTicket.create({ data: { id, sourceKey: id, title: `Ticket ${id}`, brief: 'b', basis: {}, lanes: ['claude'], lane: 'claude', state: 'ready' } })
  })
  afterAll(async () => {
    await db.boardEdge.deleteMany({ where: { OR: [{ fromNode: { contains: T } }, { toNode: { contains: T } }] } })
    await db.workTicket.deleteMany({ where: { OR: [{ id: { startsWith: T } }, { sourceKey: { contains: T } }] } })
    await db.boardDocHead.deleteMany({ where: { docId: { contains: T } } })
    await db.boardSave.deleteMany({ where: { docId: { contains: T } } })
    await db.$disconnect()
    vi.unstubAllEnvs()
  })

  it('answers a live move with a card that show_look draws and that cites the move record', async () => {
    const a = await log({ move: 'wakeUp', result: 'Read the ticket.', cites: [T] })
    ids.wake = a.closingRead.id
    expect(a.closingRead.then).toContain(`show_look with id ${ids.wake}`)
    expect(a.closingRead.url).toContain(ids.wake)
    const row = (await newest('rows', ids.wake))!
    expect(row.links).toEqual([{ to: `record:${a.docId}`, kind: 'cites' }])
    expect(row.closingRead).toMatchObject({ ticket: T, move: a.docId })
    expect(await db.boardEdge.count({ where: { fromNode: `row:${ids.wake}`, toNode: `record:${a.docId}`, kind: 'cites' } })).toBe(1)
    const { showLook } = await import('@/lib/board/look-app/look')
    const shown = await showLook({ id: ids.wake }, WHO, 'k')
    expect(JSON.stringify(shown)).toContain('"feelings"')
  })

  it('writes the charge record on that ticket and move when he presses it in chat, and opens no work ticket', async () => {
    const before = await db.workTicket.count()
    const r = await press(ids.wake, [{ feeling: 'Frustration', strength: 4 }, { feeling: 'Bliss', strength: 2 }])
    expect((r as Row).isError ?? false, JSON.stringify(r)).toBe(false)
    const rec = (await newest('records', `closeread-${ids.wake}`))!
    const move = (await newest('rows', ids.wake))!.closingRead.move
    expect(rec.links).toEqual([{ to: `ticket:${T}`, kind: 'cites' }, { to: `record:${move}`, kind: 'cites' }])
    expect(rec.body).toContain('Frustration')
    expect(await db.workTicket.count()).toBe(before)
  })

  it('keeps one move card open: the next move replaces an unanswered one and leaves an answered one alone', async () => {
    const roll = { die: 'd20', faceId: 'aligned-action-001-07', dieSha: '21beb1168315f999fe8f01557b7ca579de31cd052278869b0a15d2e93f816adb', method: 'test', result: { grammar: ['Poignance', 'Bliss', 'Triumph'] } }
    const open = await log({ move: 'openUp', result: 'Opened.', plot: { domain: 'SKILLFUL_ORGANIZING', campaign: T }, options: [{ option: 'a', state: 'chosen', why: 'b' }],
      chosenBy: { by: 'record', source: T }, answeredBy: { q1: { by: 'record' }, q3: { by: 'record' } }, rolls: [roll, { ...roll, faceId: 'aligned-action-001-03' }], unpacking: {
      q1: { answer: 'a', sources: ['s'] }, q2: [{ feeling: 'Triumph', origin: 'rolled' }], q3: { answer: 'b', sources: ['s'] }, q4: [{ feeling: 'Despair', origin: 'rolled' }],
      q5: [{ feeling: 'Triumph', logic: 'a', simulated: true }, { feeling: 'Despair', logic: 'b', simulated: true }], q6: { answer: 'c', simulated: true } } })
    expect((await newest('rows', open.closingRead.id))!.supersedes ?? []).toEqual([])
    const clean = await log({ move: 'cleanUp', result: 'Cleared.', block: 'a stale test', card: 'fire_earth' })
    expect((await newest('rows', clean.closingRead.id))!.supersedes).toEqual([open.closingRead.id])
    const grow = await log({ move: 'growUp', result: 'Grew.', feedings: [{ face: 'regent', compost: clean.docId, capability: 'reads the charge card' }] })
    expect((await newest('rows', grow.closingRead.id))!.supersedes).toEqual(expect.arrayContaining([clean.closingRead.id]))
    const show = await log({ move: 'showUp', result: 'Shown.', builds: ['the repaired test'], shows: ['npm test, exit 0'], reached: 'picked' })
    expect(show.closingRead.id).toBe(`closing-read-${T}-1`)
    expect((await newest('rows', show.closingRead.id))!.supersedes).toEqual(expect.arrayContaining([grow.closingRead.id]))
  })

  it('deals nothing to a ticket with no charge of its own, and the strongest to one that has', async () => {
    const { callLoopMcpTool } = await import('@/lib/mcp/loop-tools')
    const { sessionWrite } = await import('../session-write')
    const { edgesAfterWrite } = await import('../edges-write')
    const next = async (ticket: string) => body((await callLoopMcpTool('next_move', { ticket }, WHO, db as never))!)
    const charge = async (n: number, emotion: string, vector: string, drop: number) => {
      const data = { kind: 'bar', path: `board/x/${T}-c${n}.md`, title: 'c', body: 'c', links: [{ to: `ticket:${T}`, kind: 'cites' }],
        provenance: { charge: { vector, emotion, source: 'reported', reporter: { kind: 'human', id: 'p' }, at: new Date().toISOString(), shift: { dissatisfaction: [drop, 0] } } } }
      const docs = [{ collection: 'records' as const, docId: `${T}-c${n}`, mode: 'set' as const, data }]
      const w = await sessionWrite(db, docs, false)
      expect(w.refused).toEqual([])
      await edgesAfterWrite(db, docs, w.written, 'test')
    }
    await charge(1, 'Frustration', 'anger:dissatisfied->anger:satisfied', 4)
    await charge(2, 'Apathy', 'neutrality:dissatisfied->neutrality:satisfied', 3)
    const own = await next(T)
    expect(own.charges.map((c: Row) => c.chargeBar)).toEqual([`${T}-c1`, `${T}-c2`])
    expect(own.hand.element).toBe('fire')
    const other = await next(OTHER)
    expect(other.charges).toBeUndefined()
    expect(other.hand).toBeUndefined()
  })
})
