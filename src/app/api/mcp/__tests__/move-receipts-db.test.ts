import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * Move receipts on real PostgreSQL: the fakes in move-rules-route.test.ts answer any query, so the store lookups are run
 * once for real here. Local database only. A database built from schema.prisma has no board_doc_heads trigger, so its
 * migration (safe to run twice) comes first:
 *   scripts/local/dev.sh run -- bash -c 'psql "${DATABASE_URL%%\?*}" -qf prisma/migrations/20261207130000_board_doc_heads/migration.sql'
 *   scripts/local/dev.sh run -- bash -c 'MOVE_RECEIPT_TEST_DATABASE_URL=$DATABASE_URL npx vitest run src/app/api/mcp/__tests__/move-receipts-db.test.ts'
 */
vi.mock('server-only', () => ({}))
const URL = process.env.MOVE_RECEIPT_TEST_DATABASE_URL
const local = !!URL && /@(127\.0\.0\.1|localhost)[:/]/.test(URL)

describe.skipIf(!local)('a move and its receipt on real PostgreSQL', () => {
  const run = `rcpt${Date.now().toString(36)}`
  let db: typeof import('@/lib/db').db
  let log: (args: Record<string, unknown>) => Promise<string>
  let next: () => Promise<Record<string, unknown>>
  let ticket = '', bar = '', goal: { id: string } | null = null

  beforeAll(async () => {
    process.env.DATABASE_URL = URL
    db = (await import('@/lib/db')).db
    const { logMoveTool } = await import('@/lib/mcp/council-route-core-b')
    const { callLoopMcpTool } = await import('@/lib/mcp/loop-tools')
    const text = (r: { content: unknown[] }) => (r.content[0] as { text: string }).text
    ticket = (await db.workTicket.create({ data: { title: run, brief: 'test', lane: 'claude', sourceKey: run, basis: {} } })).id
    bar = (await db.customBar.create({ data: { title: run, description: 'test', creatorId: 'test-admin', moveType: 'cleanUp' } })).id
    goal = await db.lensGoal.findFirst({ select: { id: true } })
    log = async args => text(await logMoveTool({ ticket, result: run, agent: 'claude/test', dry: false, ...args }, { via: 'council-token' }))
    next = async () => JSON.parse(text((await callLoopMcpTool('next_move', { ticket }, { via: 'council-token' } as never, db as never))!))
  })
  // Only rows this run made: a setup that failed leaves an id empty, and an empty id must match nothing.
  afterAll(async () => {
    if (!db) return
    if (ticket) {
      const ids = (await db.boardDocHead.findMany({ where: { board: 'council', collection: 'records',
        OR: [{ docId: { startsWith: `move-${ticket}-` } }, { docId: { startsWith: `ea-roll-${ticket}-` } }, { docId: `closing-read-${ticket}-1` }] }, select: { docId: true } })).map(d => d.docId)
      const nodes = [`ticket:${ticket}`, `row:closing-read-${ticket}-1`, ...ids.map(id => `record:${id}`)]
      await db.boardEdge.deleteMany({ where: { board: 'council', OR: [{ fromNode: { in: nodes } }, { toNode: { in: nodes } }] } })
      const mine = { board: 'council', docId: { in: [...ids, `closing-read-${ticket}-1`] } }
      await db.boardDocHead.deleteMany({ where: mine })
      await db.boardSave.deleteMany({ where: mine })
      await db.workTicket.deleteMany({ where: { id: ticket } })
    }
    if (bar) await db.customBar.deleteMany({ where: { id: bar } })
    await db.$disconnect()
  })

  it('plays one ticket from Wake Up to picked', async () => {
    await log({ move: 'wakeUp', cites: [ticket] })
    const open = { move: 'openUp', roll: true, plot: { domain: 'SKILLFUL_ORGANIZING', campaign: ticket }, options: [{ option: 'a', state: 'offered', why: 'b' }],
      answeredBy: { q1: { by: 'record' }, q3: { by: 'record' } } }
    const six = (q5: unknown[]) => ({ q1: { answer: 'a', sources: ['s'] }, q3: { answer: 'a', sources: ['s'] }, q5, q6: { answer: 'a', simulated: true } })
    const first = await log({ ...open, dry: true, unpacking: six([{ feeling: 'x', logic: 'x', simulated: true }]) })
    const { q2, q4 } = JSON.parse(first.split(' | rolled: ')[1])
    const unpacking = six([q2, q4].map(feeling => ({ feeling, logic: 'l', simulated: true })))
    expect(await log({ ...open, unpacking, plot: { ...open.plot, campaign: 'no-such-campaign' } })).toContain('plot.campaign no-such-campaign is not')
    if (goal) expect(await log({ ...open, unpacking, plot: { ...open.plot, campaign: `goal:${goal.id}` }, dry: true })).toContain('"dry": true')
    expect(JSON.parse(await log({ ...open, unpacking }))).toMatchObject({ dry: false, readBack: true })
    expect(await next()).toMatchObject({ next: 'cleanUp', simulated: expect.stringContaining('No person') })

    const cleaned = JSON.parse(await log({ move: 'cleanUp', block: 'b', card: 'fire_earth' })).docId
    const fed = (compost: string) => ({ face: 'regent', compost, capability: 'c' })
    expect(await log({ move: 'growUp', builds: ['x'], feedings: [fed('gone')] })).toContain('compost gone (regent) is not')
    const grown = JSON.parse(await log({ move: 'growUp', builds: ['x'], feedings: [fed(cleaned), fed(bar)] }))
    const edges = (await db.boardEdge.findMany({ where: { board: 'council', fromNode: `record:${grown.docId}` } })).map(e => e.toNode)
    expect(edges).toEqual(expect.arrayContaining([`record:${cleaned}`, `bar:${bar}`]))

    await log({ move: 'showUp', shows: ['x'], reached: 'watered' })
    expect(await next()).toMatchObject({ next: 'showUp', frames: [{ status: 'open', reached: 'watered' }] })
    await log({ move: 'showUp', shows: ['x'], reached: 'picked', result: 'landed' })
    const end = await next()
    expect(end).toMatchObject({ next: 'returned', frames: [{ status: 'returned', reached: 'picked' }] })
    expect(end.audit).toBeUndefined()
  }, 60_000)
})
