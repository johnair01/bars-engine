import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * Recall on real PostgreSQL (the ranking is SQL). Local database only:
 *   scripts/local/dev.sh run -- bash -c 'RECALL_TEST_DATABASE_URL=$DATABASE_URL npx vitest run src/app/api/mcp/__tests__/recall-db.test.ts'
 */
vi.mock('server-only', () => ({}))
const URL = process.env.RECALL_TEST_DATABASE_URL
const local = !!URL && /@(127\.0\.0\.1|localhost)[:/]/.test(URL)

describe.skipIf(!local)('a ticket about skirts is handed the study that replaced the old method', () => {
  const run = `recall${Date.now().toString(36)}`
  const id = (n: string) => `${run}-${n}`
  let db: typeof import('@/lib/db').db
  let ticket = ''
  const next = async (who: object) => {
    const { callLoopMcpTool } = await import('@/lib/mcp/loop-tools')
    return JSON.parse((await callLoopMcpTool('next_move', { ticket }, who as never, db as never))!.content[0].text)
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = URL
    db = (await import('@/lib/db')).db
    const { sessionWrite } = await import('@/lib/board/session-write')
    const record = (n: string, title: string, body: string) => ({ collection: 'records', docId: id(n), mode: 'set', data: { kind: 'research', path: `council/research/${id(n)}.md`, title, body } })
    await sessionWrite(db, [record('old', 'Qwoffle skirt over walking legs', 'Use the solver. Qwoffle skirt walking legs.'),
      record('new', 'Garment panels', 'Tie the panel to the thigh.')] as never)
    const r = await sessionWrite(db, [
      { collection: 'records', docId: id('new'), mode: 'update', data: { aliases: ['qwoffle skirt', 'walking legs'], answer: 'Tie it to the thigh first.' } },
      { collection: 'records', docId: id('old'), mode: 'update', data: { supersededBy: id('new') } }] as never)
    expect(r.refused).toEqual([])
    ticket = (await db.workTicket.create({ data: { title: 'Hang a qwoffle skirt over walking legs', brief: 'test', lane: 'claude', sourceKey: run, basis: {} } })).id
  })
  afterAll(async () => {
    if (!db) return
    if (ticket) await db.workTicket.delete({ where: { id: ticket } })
    const docs = { board: 'council', collection: 'records', docId: { in: [id('old'), id('new')] } }
    await db.boardSave.deleteMany({ where: docs }); await db.boardDocHead.deleteMany({ where: docs }).catch(() => null)
    await db.$disconnect()
  })

  it('puts the new study first by its added words, and says what replaced the old one', async () => {
    const r = (await next({ via: 'council-token' })).recall.records.filter((x: { id: string }) => x.id.startsWith(run))
    expect(r).toEqual([{ id: id('new'), title: 'Garment panels', answer: 'Tie it to the thigh first.' },
      { id: id('old'), title: 'Qwoffle skirt over walking legs', supersededBy: id('new') }])
  })
  it('leaves the text as filed', async () => {
    const { latestDoc } = await import('@/lib/board/store')
    expect((await latestDoc('council', 'records', id('old')))!.body).toContain('Use the solver')
  })
  it('gives a member connection no research titles', async () => {
    expect((await next({ via: 'oauth', playerId: 'p', clientId: 'c', scope: 'council', access: 'member' })).recall).toBeUndefined()
  })
})
