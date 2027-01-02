import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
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
  type Answer = Record<string, unknown> & { error?: string; leftForYou?: { say: string; notes: { title: string; body: string; on: string; handed?: unknown[]; answers?: unknown[] }[] } }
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
      links: [{ to, kind: 'asks' }], provenance: { author: 'the other chat' } } }] })
    expect(r.a.written, JSON.stringify(r.a)).toHaveLength(1)
  }
  const begin = async (ticketId: string, worker: string) => {
    const r = await call('work_begin', { ticketId, worker, summoner: 'Wendell', by: 'chat' })
    expect(r.isError, JSON.stringify(r.a).slice(0, 400)).toBe(false)
    const c = r.a.claim as { id: string; fencingToken: number }
    return { r, auth: { sessionKey: r.a.sessionKey as string, claimId: c.id, fencingToken: c.fencingToken } }
  }
  const titles = (a: Answer) => (a.leftForYou?.notes ?? []).map((n) => n.title)

  // The lane has eight slots, so each test gives its own back.
  const free = async () => {
    const mine = await db.workTicket.findMany({ where: { sourceKey: { startsWith: 'notes' } }, select: { id: true } })
    const claims = await db.workLoopClaim.findMany({ where: { ticketId: { in: mine.map(t => t.id) }, status: 'active' }, select: { id: true, sessionId: true } })
    await db.workLoopClaim.updateMany({ where: { id: { in: claims.map(c => c.id) } }, data: { status: 'released', endedAt: new Date() } })
    await db.workLoopSession.updateMany({ where: { id: { in: claims.map(c => c.sessionId) } }, data: { endedAt: new Date(), leaseUntil: null } })
    await db.workTicket.updateMany({ where: { id: { in: mine.map(t => t.id) }, state: 'claimed' }, data: { state: 'held', claimedBy: null, leaseUntil: null } })
  }
  afterEach(() => free())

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
    await free()
  }, 60_000)
  afterAll(async () => {
    await db.boardEdge.deleteMany({ where: { fromNode: { startsWith: `record:${run}` } } })
    await db.$disconnect()
  })

  const answer = (n: string, say = 'did', how = 'Mended the neck and looked at it walking.') => ({ noteAnswers: [{ id: `${run}-${n}`, say, how }] })

  it('reaches the holder whole once, then asks until he answers, and only he can answer', async () => {
    const id = await ticket('claimed'), { auth } = await begin(id, 'Tiller')
    const before = await db.workTicket.findUnique({ where: { id } })
    const refused = await call('amend_ticket', { id, done: 'Something else.' })
    expect(refused.a.error).toContain(`"to": "ticket:${id}", "kind": "asks"`)
    await leave('torn', `ticket:${id}`)
    expect(await db.workTicket.findUnique({ where: { id } })).toEqual(before)
    expect(titles((await call('next_move', { ticket: id })).a)).toEqual(['Note torn'])
    expect(titles((await call('work_advance', { ...auth, summary: 'Read the work.' })).a)).toEqual(['Note torn'])
    const again = (await call('next_move', { ticket: id, workSession: auth })).a.leftForYou!
    expect(again.notes).toBeUndefined()
    expect(again.say).toContain(`${run}-torn (Note torn)`)
    // Nobody answers for him, with no session or with a wrong key.
    expect((await call('next_move', { ticket: id, ...answer('torn') })).a.error).toContain('Only the worker who holds this ticket')
    expect((await call('next_move', { ticket: id, workSession: { ...auth, sessionKey: 'made-up' }, ...answer('torn') })).a.error).toContain('does not hold this claim')
    expect((await call('next_move', { ticket: id, workSession: auth, ...answer('torn', 'did', 'ok') })).a.error).toContain('what you did')
    // A chat whose tool list has no such field sends it as text.
    const said = await call('next_move', { ticket: id, workSession: auth, noteAnswers: JSON.stringify(answer('torn').noteAnswers) })
    expect(said.isError, JSON.stringify(said.a)).toBe(false)
    expect(said.a.leftForYou).toBeUndefined()
    expect((await call('read_ticket', { id })).a.leftForYou!.notes[0]).toMatchObject({ handed: [{ claim: auth.claimId, tool: 'work_advance' }], answers: [{ by: 'Tiller', say: 'did', ticket: id }] })
  })

  it('refuses a publish until the note is answered, however often it is tried', async () => {
    const id = await ticket('publish')
    await begin(id, 'Tailor'); await leave('cut', `ticket:${id}`)
    const put = { ticket: id, files: [{ path: `${run}/body.json`, text: '{}' }] }
    for (let i = 0; i < 2; i++) expect((await call('put_live_files', put)).a).toMatchObject({ notes: [{ title: 'Note cut', body: 'Body cut' }] })
    expect([...files.keys()]).toEqual([])
    expect((await call('put_live_files', { ...put, ...answer('cut') })).a.published).toHaveLength(1)
  })

  it('refuses done until the note is answered, and a no is kept in the result with its reason', async () => {
    const { moveTicket, closeTicket } = await import('@/lib/work/queue')
    const id = await ticket('finish'), { auth } = await begin(id, 'Weaver')
    await leave('hem', `ticket:${id}`)
    expect(await moveTicket(db, id, 'claude', 'done', 'No code was needed.')).toMatchObject({ ok: false, status: 409, error: expect.stringContaining('Body hem') })
    expect(await closeTicket(db, id, 'No code was needed.', 'mcp')).toMatchObject({ ok: false, status: 409 })
    expect((await db.workTicket.findUnique({ where: { id } }))!.state).toBe('claimed')
    await call('next_move', { ticket: id, workSession: auth, ...answer('hem', 'wont', 'The hem was already mended in the last round.') })
    expect(await moveTicket(db, id, 'claude', 'done', 'No code was needed.')).toMatchObject({ ok: true })
    expect((await db.workTicket.findUnique({ where: { id } }))!.result).toContain('"Note hem" NOT done (Weaver): The hem was already mended')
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

  it('does not get old, and ends when it is taken back', async () => {
    const id = await ticket('old'); await begin(id, 'Gardener')
    await leave('stale', `ticket:${id}`)
    await db.boardEdge.updateMany({ where: { fromNode: `record:${run}-stale` }, data: { createdAt: new Date(Date.now() - 60 * 86_400_000) } })
    expect(titles((await call('next_move', { ticket: id })).a)).toEqual(['Note stale'])
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: `${run}-stale`, data: { title: 'Note stale', path: 'council/notes/x.md', status: 'done' } } })
    expect((await call('next_move', { ticket: id })).a.leftForYou).toBeUndefined()
  })
})
