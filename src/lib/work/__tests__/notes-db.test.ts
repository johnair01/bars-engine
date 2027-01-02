import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * A note reaches whoever plays the work next, through the real MCP route. Local PostgreSQL only:
 *   scripts/local/dev.sh run -- bash -c 'NOTES_TEST_DATABASE_URL=$DATABASE_URL npx vitest run src/lib/work/__tests__/notes-db.test.ts'
 */
vi.mock('server-only', () => ({}))
const URL = process.env.NOTES_TEST_DATABASE_URL
const local = !!URL && /@(127\.0\.0\.1|localhost)[:/]/.test(URL)

describe.skipIf(!local)('a note left upstream', () => {
  const run = `notes${Date.now().toString(36)}`, KEY = 'notes-test-key'
  let db: typeof import('@/lib/db').db
  let POST: typeof import('@/app/api/mcp/route').POST
  const files = new Map<string, Uint8Array>()
  type Answer = Record<string, unknown> & { error?: string; leftForYou?: { say: string; notes: { title: string; body: string; on: string; handed?: unknown[] }[] } }
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await POST(new NextRequest('http://localhost/api/mcp', { method: 'POST', headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }))
    const r = (await res.json()).result, raw = r?.content?.[0]?.text ?? '{}'
    let a: Answer; try { a = JSON.parse(raw) } catch { a = { error: raw } }
    return { isError: !!r?.isError, a }
  }
  const ticket = async (title: string, parent?: string) => {
    const t = await db.workTicket.create({ data: { sourceKey: `${run}/${title}`, title, brief: 'A test piece of work.', lane: 'claude', lanes: ['claude'],
      basis: { contract: { repo: 'a/b', files: ['x'], done: 'Done.' } } } })
    if (parent) await db.boardEdge.create({ data: { fromNode: `ticket:${t.id}`, toNode: `ticket:${parent}`, kind: 'parent', source: 'test' } })
    return t.id
  }
  const leave = async (n: string, to: string) => {
    const r = await call('post_board_docs', { docs: [{ collection: 'records', docId: `${run}-${n}`, data: { kind: 'research', title: `Note ${n}`, path: `council/notes/${run}-${n}.md`, body: `Body ${n}`,
      links: [{ to, kind: 'advises' }], provenance: { author: 'the other chat' } } }] })
    expect(r.a.written, JSON.stringify(r.a)).toHaveLength(1)
  }
  const begin = async (ticketId: string, worker: string) => {
    const r = await call('work_begin', { ticketId, worker, summoner: 'Wendell', by: 'chat' })
    expect(r.isError, JSON.stringify(r.a).slice(0, 400)).toBe(false)
    const c = r.a.claim as { id: string; fencingToken: number }
    return { r, auth: { sessionKey: r.a.sessionKey as string, claimId: c.id, fencingToken: c.fencingToken } }
  }
  const titles = (a: Answer) => (a.leftForYou?.notes ?? []).map((n) => n.title)

  beforeAll(async () => {
    process.env.DATABASE_URL = URL
    process.env.COUNCIL_MENU_TOKEN = KEY
    db = (await import('@/lib/db')).db
    const sql = readFileSync('prisma/migrations/20261207130000_board_doc_heads/migration.sql', 'utf8')
    await db.$executeRawUnsafe(sql.match(/CREATE OR REPLACE FUNCTION[\s\S]*?\$\$ LANGUAGE plpgsql;/)![0])
    await db.$executeRawUnsafe('DROP TRIGGER IF EXISTS board_saves_doc_heads ON board_saves')
    await db.$executeRawUnsafe('CREATE TRIGGER board_saves_doc_heads AFTER INSERT ON board_saves FOR EACH ROW EXECUTE FUNCTION board_doc_heads_upsert()')
    const { setBackend } = await import('@/lib/board/content-store')
    setBackend({ name: 'memory', async read(k) { const b = files.get(k); return b ? { body: new Response(new Uint8Array(b)).body! } : null }, async write(k, b) { files.set(k, b) } })
    POST = (await import('@/app/api/mcp/route')).POST
  }, 60_000)
  afterAll(async () => {
    await db.boardEdge.deleteMany({ where: { fromNode: { startsWith: `record:${run}` } } })
    await db.$disconnect()
  })

  it('reaches the holder of a claimed ticket in the next answer, once, and changes nothing he holds', async () => {
    const id = await ticket('claimed'), { auth } = await begin(id, 'Tiller')
    const before = await db.workTicket.findUnique({ where: { id } })
    const refused = await call('amend_ticket', { id, done: 'Something else.' })
    expect(refused.a.error).toContain(`"to": "ticket:${id}", "kind": "advises"`)
    await leave('torn', `ticket:${id}`)
    expect(await db.workTicket.findUnique({ where: { id } })).toEqual(before)
    // Someone who is not the holder sees it and uses nothing up.
    expect(titles((await call('next_move', { ticket: id })).a)).toEqual(['Note torn'])
    const next = await call('work_advance', { ...auth, summary: 'Read the work.' })
    expect(titles(next.a)).toEqual(['Note torn'])
    expect(next.a.leftForYou!.say).toMatch(/advice .*never an order/)
    expect(titles((await call('work_advance', { ...auth, summary: 'Opened the options.' })).a)).toEqual([])
    // The one who left it can see it was handed over.
    expect((await call('read_ticket', { id })).a.leftForYou!.notes[0].handed).toMatchObject([{ claim: auth.claimId, tool: 'work_advance' }])
  })

  it('stops one publish under that ticket, then lets the same call through', async () => {
    const id = await ticket('publish')
    await begin(id, 'Tailor'); await leave('cut', `ticket:${id}`)
    const put = { ticket: id, files: [{ path: `${run}/body.json`, text: '{}' }] }
    const first = await call('put_live_files', put)
    expect(first.isError).toBe(true)
    expect(first.a).toMatchObject({ notes: [{ title: 'Note cut', body: 'Body cut' }] })
    expect([...files.keys()]).toEqual([])
    expect((await call('put_live_files', put)).a.published).toHaveLength(1)
  })

  it('follows the worker, the BAR and the parent ticket downstream', async () => {
    const up = await ticket('parent'), down = await ticket('child', up)
    const maker = await db.player.findFirst({ where: { contactType: 'agent' } })
    const old = await db.customBar.create({ data: { creatorId: maker!.id, title: 'Upstream BAR', description: 'x' } })
    const grown = await db.customBar.create({ data: { creatorId: maker!.id, title: 'Grown BAR', description: 'x', parentId: old.id } })
    await db.boardEdge.create({ data: { fromNode: `record:move-${down}-wakeup-1`, toNode: `bar:${grown.id}`, kind: 'cites', source: 'test' } })
    await leave('parent', `ticket:${up}`); await leave('bar', `bar:${old.id}`); await leave('worker', 'worker:Threshold'); await leave('elsewhere', `ticket:${await ticket('other')}`)
    const { r } = await begin(down, 'Threshold')
    expect(titles(r.a).sort()).toEqual(['Note bar', 'Note parent', 'Note worker'])
    const { auth } = await begin(await ticket('someone else'), 'Shaman Helper')
    expect(titles((await call('work_advance', { ...auth, summary: 'Nothing for me.' })).a)).toEqual([])
  })

  it('ends after a week, and when it is marked done', async () => {
    const id = await ticket('old'); await begin(id, 'Gardener')
    await leave('stale', `ticket:${id}`)
    await db.boardEdge.updateMany({ where: { fromNode: `record:${run}-stale` }, data: { createdAt: new Date(Date.now() - 8 * 86_400_000) } })
    expect((await call('next_move', { ticket: id })).a.leftForYou).toBeUndefined()
    await leave('closed', `ticket:${id}`)
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: `${run}-closed`, data: { title: 'Note closed', path: 'council/notes/x.md', status: 'done' } } })
    expect((await call('next_move', { ticket: id })).a.leftForYou).toBeUndefined()
  })
})
