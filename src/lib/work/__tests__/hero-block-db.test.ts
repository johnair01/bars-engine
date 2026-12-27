/**
 * The dependency snapshot and the Hero Block on real PostgreSQL. Run: scripts/local/dev.sh run -- sh -c
 * 'GRAPH_TEST_DATABASE_URL=$DATABASE_URL npx vitest run src/lib/work/__tests__/hero-block-db.test.ts'
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PrismaClient } from '@prisma/client'

vi.mock('server-only', () => ({}))
const URL = process.env.GRAPH_TEST_DATABASE_URL
const LOCAL = !!URL && /@(127\.0\.0\.1|localhost)[:/]/.test(URL)

describe.skipIf(!LOCAL)('dependency snapshot and Hero Block on real PostgreSQL', () => {
  let db: PrismaClient
  const P = `hb${Date.now().toString(36)}`
  const C = `${P}-campaign-001`, m = (n: number) => `${P}-m${n}-001`
  const edge = (fromNode: string, toNode: string, kind: string) => ({ board: 'council', fromNode, toNode, kind, source: 'test' })
  const save = (docId: string, data: object, receivedAt = new Date()) => db.boardSave.create({ data: { board: 'council', collection: 'records', docId, data, receivedAt } })
  const ticket = (id: string, over: object = {}) => db.workTicket.create({ data: { id: `${P}-${id}`, sourceKey: `${P}-${id}`, title: id, brief: `repo: a/b\nfiles: ${id}.ts\ndone: it works`,
    basis: {}, lanes: ['claude'], lane: 'claude', state: 'ready', ...over } })

  beforeAll(async () => {
    process.env.DATABASE_URL = URL
    db = new PrismaClient({ datasources: { db: { url: URL } } })
    await save(C, { title: 'A campaign' })
    await save(m(1), { title: 'old', status: 'done', body: '{"number":1}' }, new Date(Date.now() - 60_000))
    for (const [n, d] of [[1, []], [2, [1]], [3, [1, 2]]] as [number, number[]][])
      await save(m(n), { title: `M${n}`, status: 'candidate', body: JSON.stringify({ number: n, depends: d }) })
    await save(`${P}-m4-001`, { title: 'SECRET', status: 'candidate', visibility: 'private', body: '{"number":4,"depends":[3]}' })
    await db.boardEdge.createMany({ data: [...[1, 2, 3, 4].map(n => edge(`record:${m(n)}`, `record:${C}`, 'serves')),
      edge(`ticket:${P}-dep`, `ticket:${P}-t`, 'blocks'), edge(`ticket:${P}-shipped`, `ticket:${P}-t`, 'blocks'), edge(`ticket:${P}-shipped`, 'pr:a/b#1', 'built_by')] })
    await ticket('dep'); await ticket('shipped', { state: 'done' }); await ticket('t', { state: 'held' })
  })
  afterAll(async () => {
    await db.boardEdge.deleteMany({ where: { fromNode: { contains: P } } })
    await db.workTicket.deleteMany({ where: { id: { startsWith: `${P}-` } } })
    await db.boardSave.deleteMany({ where: { docId: { startsWith: `${P}-` } } })
    await db.boardDocHead.deleteMany({ where: { docId: { startsWith: `${P}-` } } })
    await db.$disconnect()
  })

  it('walks a campaign: the declared dependencies count, the latest save speaks, the private record stays private', async () => {
    const { goalFrontier } = await import('@/lib/board/edges-db')
    const f = await goalFrontier(`record:${C}`, 10, db)
    expect(f.goalTitle).toBe('A campaign')
    expect(f.frontier[0]).toMatchObject({ node: `record:${m(1)}`, unblocks: 2, open: true, title: 'M1' })
    expect(f.bottlenecks.top[0]).toMatchObject({ node: `record:${m(1)}`, direct: 2, reach: 2, readies: [`record:${m(2)}`], stillWaiting: 1, title: 'M1' })
    expect(f.bottlenecks).toMatchObject({ edges: { stored: 0, declared: 3 }, complete: false })
    expect(f.bottlenecks.incomplete).toEqual(['1 private records were left out of the declared dependencies'])
    expect(JSON.stringify(f.bottlenecks)).not.toContain('SECRET')
  })

  it('answers a release with the support it waits on, replays it from the stored ticket, and holds a done ticket as undelivered', async () => {
    const { steerTicket } = await import('../queue')
    const { heroBlockFor } = await import('../hero-block-db')
    const r = await steerTicket(db, `${P}-t`, 'claude', 'test')
    if (!r.ok) throw new Error(r.error)
    const now = await heroBlockFor(db, r.ticket)
    expect(now).toMatchObject({ handoff: 'same_lane_release', support: [{ ticketId: `${P}-dep` }] })
    const later = await heroBlockFor(db, await db.workTicket.findUniqueOrThrow({ where: { id: `${P}-t` } }))
    expect(later).toEqual(now)
    const { blockSnapshot } = await import('@/lib/board/bottlenecks-db')
    const s = await blockSnapshot([], db)
    expect(s.undelivered).toContain(`ticket:${P}-shipped`)
    expect(s.open(`ticket:${P}-shipped`)).toBeNull()
    expect((await db.workTicket.findUniqueOrThrow({ where: { id: `${P}-dep` } })).state).toBe('ready')
  })
})
