import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// The route reaches the board's store, which imports 'server-only'; every sibling suite stubs it the same way.
vi.mock('server-only', () => ({}))

import { createHash, createHmac } from 'node:crypto'
import { signJwt } from '@/lib/wa/jwt'
import { publicOrigin } from '@/lib/mcp-oauth'
// The steer tools write the work queue; the suite gives them a one-ticket store.
const tix = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }))
const loop = vi.hoisted(() => ({
  sessions: [] as Record<string, any>[], claims: [] as Record<string, any>[], moves: [] as Record<string, any>[],
  receipts: [] as Record<string, any>[], seq: 0, laneRows: [] as Record<string, any>[], failCode: '' as string,
}))
vi.mock('@/lib/db', () => ({
  db: {
    player: {
      findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, roles: [{ role: { key: 'admin' } }] }),
    },
    // The settled-row gate reads the newest save of each posted row; these tests post new rows.
    boardSave: { findFirst: async () => null },
    councilMember: { findUnique: async () => null },
    // The two goals these tickets name, as real rows: a goal that does not resolve is refused (alignment-gate.ts).
    lensGoal: { findMany: async () => ['career-y1', 'career-q1'].map((stableKey, i) => ({ id: `g${i}`, stableKey, playerId: 'menu-player', title: stableKey, cadence: 'year', status: 'active', supersededById: null })) },
    workLoopSession: {
      findMany: async ({ where }: { where?: Record<string, any> }) => {
        if (loop.failCode) throw Object.assign(new Error('race'), { code: loop.failCode })
        return loop.sessions.filter((s) => (!where?.lane || s.lane === where.lane)
          && (where?.endedAt === undefined || s.endedAt === where.endedAt)
          && (!where?.leaseUntil?.gt || (s.leaseUntil instanceof Date && s.leaseUntil > where.leaseUntil.gt)))
      },
      findUnique: async ({ where }: { where: { id: string } }) => loop.sessions.find((s) => s.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => { const row = { id: 's-new', endedAt: null, endReason: null, ticketId: null, claimId: null, ...data }; loop.sessions.push(row); return row },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { const row = loop.sessions.find((s) => s.id === where.id)!; Object.assign(row, data); return row },
    },
    // No note is left on this work (notes.ts).
    boardEdge: { findFirst: async () => null, findMany: async () => [] },
    workLoopClaim: {
      findFirst: async () => null,
      findMany: async () => [],
      findUnique: async ({ where }: { where: { id: string } }) => loop.claims.find((c) => c.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => { const row = { status: 'active', ...data }; loop.claims.push(row); return row },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { const row = loop.claims.find((c) => c.id === where.id)!; Object.assign(row, data); return row },
    },
    workLoopMove: {
      findMany: async () => [],
      findUnique: async ({ where }: { where: { id: string } }) => loop.moves.find((m) => m.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => { loop.seq += 1; const row = { id: `m${loop.seq}`, status: 'open', ...data }; loop.moves.push(row); return row },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => { const row = loop.moves.find((m) => m.id === where.id)!; Object.assign(row, data); return row },
    },
    workLoopReceipt: {
      findFirst: async () => null,
      findUnique: async ({ where }: { where: { id: string } }) => loop.receipts.find((r) => r.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => { const row = { ...data }; loop.receipts.push(row); return row },
    },
    workTicket: {
      findUnique: async ({ where }: { where: { id?: string; sourceKey?: string } }) =>
        tix.rows.find((t) => (where.id ? t.id === where.id : t.sourceKey === where.sourceKey)) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const t = { id: `new${tix.rows.length + 1}`, state: 'ready', ...data }
        tix.rows.push(t)
        return t
      },
      findMany: async () => tix.rows,
      groupBy: async () => [],
      count: async () => 0,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const t = tix.rows.find((x) => x.id === where.id)!
        Object.assign(t, data)
        return t
      },
      updateMany: async ({ where, data }: { where: { id: string; state: { in: string[] } }; data: Record<string, unknown> }) => {
        const t = tix.rows.find((x) => x.id === where.id && where.state.in.includes(x.state as string))
        if (t) Object.assign(t, data)
        return { count: t ? 1 : 0 }
      },
    },
    workLane: {
      findMany: async () => loop.laneRows,
      findUnique: async ({ where }: { where: { lane: string } }) => loop.laneRows.find((l) => l.lane === where.lane) ?? null,
    },
    // Only the work-loop claim query answers here; every other raw read still fails as before.
    $queryRaw: (strings: TemplateStringsArray | string[]) => {
      if (Array.isArray(strings) && strings.join(' ').includes('work_tickets')) return Promise.resolve([])
      // Throw synchronously, as a missing $queryRaw did, so list_open still reports its one failed read.
      throw new Error('queryRaw not mocked')
    },
  },
}))

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { memoryBackend } from '@/lib/board/__tests__/memory-backend'
const docs = new Map<string, Record<string, unknown>>()
vi.mock('@/lib/board/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/store')>()),
  latestDoc: async (_b: string, c: string, id: string) => docs.get(`${c}/${id}`) ?? null,
}))
vi.mock('@/lib/board/session-write', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/session-write')>()),
  sessionWrite: async (_db: unknown, w: unknown[]) => ({ written: w.length }),
}))


import { boardTools } from '@/lib/mcp/tool-catalog'
import { POST } from '../route'

// Done means merged: these tickets name pull requests, so GitHub's answer is stood in for as merged.
vi.mock('@/lib/board/pr-state', async original => ({
  ...await original<typeof import('@/lib/board/pr-state')>(),
  readPullsKeyless: async (nodes: string[]) => nodes.map(node => ({ node, readAt: '', state: 'closed', merged: true })),
}))

const KEY = 'test-council-key'
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const PICTURE = `data:image/png;base64,${PNG.toString('base64')}`

type Content = {
  type: string
  text?: string
  data?: string
  mimeType?: string
  resource?: { uri: string; mimeType: string; blob: string }
}
type Rpc = {
  result?: { content?: Content[]; isError?: boolean; tools?: { name: string }[] }
  error?: { code: number; message: string }
}

function memory(): ContentBackend & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>()
  return {
    name: 'memory',
    files,
    async read(key) {
      const b = files.get(key)
      return b ? { body: new Response(new Uint8Array(b)).body!, type: 'image/png' } : null
    },
    async write(key, bytes) { files.set(key, bytes) },
  }
}

let mem: ReturnType<typeof memory>

async function rpc(method: string, params: Record<string, unknown> = {}): Promise<Rpc> {
  const req = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return (await (await POST(req)).json()) as Rpc
}

const call = (name: string, args: Record<string, unknown>) => rpc('tools/call', { name, arguments: args })
const payload = (r: Rpc) => JSON.parse(r.result?.content?.[0]?.text ?? '{}') as Record<string, unknown>

function postWith(token: string, method: string, params: Record<string, unknown> = {}) {
  const req = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return POST(req)
}
async function callWith(token: string, name: string, args: Record<string, unknown>) {
  return (await (await postWith(token, 'tools/call', { name, arguments: args })).json()) as Rpc
}
function oauthToken(scope: 'council' | 'council:read'): string {
  const key = createHmac('sha256', KEY).update('bars-engine mcp-oauth v1').digest('base64url')
  const origin = publicOrigin()
  return signJwt({ typ: 'at', sub: 'player-1', cid: 'client-1', scope, iss: origin, aud: `${origin}/api/mcp`, iat: 1, exp: 9999999999 }, key)
}

describe('the board MCP server', () => {
  it('advertises an attachment field and returns only linked private bytes as MCP image content', async () => {
    const listed = await rpc('tools/list')
    expect(listed.result?.tools).toContainEqual(expect.objectContaining({
      name: 'publish_research_image', _meta: { 'openai/fileParams': ['file'] },
    }))

    const sha = createHash('sha256').update(PNG).digest('hex')
    const docId = 'foundry-image-test'
    docs.set(`records/${docId}`, { recordType: 'visual-reference', original: { sha } })
    mem.files.set(`refs/${sha}`, PNG)
    const plain = await call('read_picture', { sha })
    expect(plain.result?.isError).toBe(true)
    const unlinked = await call('read_picture', { namespace: 'private-reference', sha, docId: 'foundry-image-unknown' })
    expect(unlinked.result?.isError).toBe(true)
    const found = await call('read_picture', { namespace: 'private-reference', sha, docId })
    expect(found.result?.content).toEqual([
      { type: 'image', data: PNG.toString('base64'), mimeType: 'image/png' },
      { type: 'text', text: expect.stringContaining('you have not seen the picture') },
    ])
    docs.delete(`records/${docId}`)
  })

  it('answers a stored model as an embedded resource, and never as an image block', async () => {
    // A GLB cannot come back as image content, so a receiving session was left with a receipt it could not manufacture
    // from. The model is answered as a resource holding the exact bytes the receipt hashed.
    const model = Buffer.from('glTF', 'utf8')
    const sha = createHash('sha256').update(model).digest('hex')
    const docId = 'foundry-model-test'
    docs.set(`records/${docId}`, { recordType: 'model-reference', original: { sha }, published: { sha } })
    setBackend({
      name: 'memory-model',
      async read(key) {
        return key === `refs/${sha}` ? { body: new Response(new Uint8Array(model)).body!, type: 'model/gltf-binary' } : null
      },
      async write() {},
    })
    const found = await call('read_research_model', { docId, sha })
    expect(found.result?.isError).toBe(false)
    expect(found.result?.content).toEqual([{
      type: 'resource',
      resource: { uri: `council-model://${docId}`, mimeType: 'model/gltf-binary', blob: model.toString('base64') },
    }])
    const asImage = await call('read_picture', { namespace: 'private-reference', sha, docId })
    expect(asImage.result?.isError).toBe(true)
    docs.delete(`records/${docId}`)
  })

  it('names why list_open could not read, instead of a blank 500', async () => {
    // The live server answered list_open with a blank 500 for weeks; every caller fell back to other tools and the
    // pile stayed invisible. The tool now says which read failed and still returns the parts it could reach.
    const body = payload(await call('list_open', {}))
    expect(body.failed).toEqual([expect.objectContaining({ read: 'list_open' })])
    expect(String((body.failed as { detail: string }[])[0].detail)).toMatch(/queryRaw/i)
    expect(body.questions).toEqual([])
    expect(body.readyTickets).toEqual({})
  })

  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    process.env.COUNCIL_MENU_PLAYER_ID = 'menu-player'
    delete process.env.WORK_TOKEN_FREEBUFF
    delete process.env.WORK_LOOP_GATE
    loop.sessions.length = 0; loop.claims.length = 0; loop.moves.length = 0; loop.receipts.length = 0
    loop.laneRows.length = 0; loop.failCode = ''
    mem = memory()
    setBackend(mem)
  })

  it('answers the handshake and lists the tools', async () => {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18' })
    expect(init.error).toBeUndefined()
    const instructions = String((init.result as { instructions?: string } | undefined)?.instructions ?? '')
    expect(instructions).toContain('Lane slots are not a fixed number')
    expect(instructions).toContain('no_slots_available')
    expect(instructions).toContain('heartbeat lapses')
    expect(instructions).toContain('one live claim')
    const list = await rpc('tools/list')
    const names = (list.result?.tools ?? []).map((t) => t.name)
    expect(names).toContain('post_rows')
    expect(names).toContain('put_picture')
    expect(names).toContain('read_picture')
    expect(names).toContain('list_pictures')
    expect(names).toContain('post_board_docs')
    expect(names).toContain('steer_ticket')
    expect(names).toContain('amend_ticket')
    expect(names).toContain('close_ticket')
    expect(names).toContain('list_tickets')
  })

  it('lists the claude-team lane tools beside the chatgpt ones, renamed through and through', async () => {
    const tools = boardTools() // each lane's client is shown only its own; tool-catalog.test.ts holds that
    const team = tools.filter((t) => t.name.startsWith('claude_team_')).map((t) => t.name).sort()
    expect(team).toEqual(['claude_team_checkpoint', 'claude_team_claim', 'claude_team_complete', 'claude_team_context',
      'claude_team_release', 'claude_team_renew'])
    for (const t of tools.filter((x) => x.name.startsWith('claude_team_')))
      expect(JSON.stringify(t)).not.toMatch(/chatgpt|ChatGPT/)
  })

  it('refuses a claude-team claim from the council token, and writes nothing', async () => {
    tix.rows = [{ id: 't1', title: 'x', state: 'ready', lane: 'claude-team', lanes: ['claude-team'], basis: {} }]
    const r = await rpc('tools/call', { name: 'claude_team_claim', arguments: { ticketId: 't1' } })
    expect(r.result?.isError).toBe(true)
    expect(JSON.stringify(r.result)).toContain('claude-team lane requires its own authenticated identity')
    expect(tix.rows[0]).toMatchObject({ state: 'ready' })
  })

  it('steer_ticket sends a ticket to claude-team, first in its order', async () => {
    tix.rows = [{ id: 't1', title: 'x', state: 'ready', lane: 'claude', lanes: ['claude'], basis: {} }]
    const moved = await rpc('tools/call', { name: 'steer_ticket', arguments: { id: 't1', lane: 'claude-team' } })
    expect(moved.result?.isError).toBe(false)
    expect(tix.rows[0]).toMatchObject({ lane: 'claude-team', lanes: ['claude-team', 'claude'] })
  })

  it('lists the gemini lane tools, renamed through and through', async () => {
    const tools = boardTools() // each lane's client is shown only its own; tool-catalog.test.ts holds that
    const gem = tools.filter((t) => t.name.startsWith('gemini_')).map((t) => t.name).sort()
    expect(gem).toEqual(['gemini_checkpoint', 'gemini_claim', 'gemini_complete', 'gemini_context', 'gemini_release', 'gemini_renew'])
    for (const t of tools.filter((x) => x.name.startsWith('gemini_')))
      expect(JSON.stringify(t)).not.toMatch(/chatgpt|ChatGPT|claude_team|Claude Team/)
  })

  it('refuses a gemini claim from the council token, and writes nothing', async () => {
    tix.rows = [{ id: 't1', title: 'x', state: 'ready', lane: 'gemini', lanes: ['gemini'], basis: {} }]
    const r = await rpc('tools/call', { name: 'gemini_claim', arguments: { ticketId: 't1' } })
    expect(r.result?.isError).toBe(true)
    expect(JSON.stringify(r.result)).toContain('gemini lane requires its own authenticated identity')
    expect(tix.rows[0]).toMatchObject({ state: 'ready' })
  })

  it('steer_ticket sends a ticket to gemini, first in its order', async () => {
    tix.rows = [{ id: 't1', title: 'x', state: 'ready', lane: 'claude', lanes: ['claude'], basis: {} }]
    const moved = await rpc('tools/call', { name: 'steer_ticket', arguments: { id: 't1', lane: 'gemini' } })
    expect(moved.result?.isError).toBe(false)
    expect(tix.rows[0]).toMatchObject({ lane: 'gemini', lanes: ['gemini', 'claude'] })
  })

  it('put_content stores callsheets and loops, answers same the second time, and refuses pages and strangers', async () => {
    const files = [
      { path: 'council/callsheets/sect-battle.md', text: '# Sect battle\n' },
      { path: 'council/loops/sect-battle.json', text: '{"strand":"sect-battle"}' },
    ]
    const first = payload(await call('put_content', { files, by: 'test' })) as { results: { status: string; replaced: unknown }[]; mismatched: string[] }
    expect(first.results.map((r) => r.status)).toEqual(['written', 'written'])
    expect(first.results[0].replaced).toBeNull()
    expect(first.mismatched).toEqual([])
    const { readText } = await import('@/lib/board/content-store')
    expect(await readText('council/callsheets/sect-battle.md')).toBe('# Sect battle\n')
    const second = payload(await call('put_content', { files })) as { results: { status: string }[] }
    expect(second.results.map((r) => r.status)).toEqual(['same', 'same'])
    const changed = payload(await call('put_content', { files: [{ path: files[0].path, text: '# v2\n' }] })) as { results: { status: string; replaced: string }[] }
    expect(changed.results[0].status).toBe('written')
    expect(changed.results[0].replaced).toMatch(/^[0-9a-f]{64}$/)
    const dry = payload(await call('put_content', { files: [{ path: files[0].path, text: '# v3\n' }], dry: true })) as { results: { status: string }[] }
    expect(dry.results[0].status).toBe('written')
    expect(await readText(files[0].path)).toBe('# v2\n')
    const stored = new Map(mem.files)
    const refused = await call('put_content', { files: [
      { path: 'board/council-board.html', text: '<p>x</p>' },
      { path: 'src/app/evil.md', text: 'x' },
      { path: 'council/callsheets/../x.md', text: 'x' },
      { path: 'council/loops/bad.json', text: '{nope' },
    ] })
    expect(refused.result?.isError).toBe(true)
    const body = payload(refused) as { results: { status: string }[] }
    expect(body.results.every((r) => r.status === 'refused')).toBe(true)
    expect([...mem.files.keys()]).toEqual([...stored.keys()])
  })

  it('post_ticket binds a validated inheritance manifest and its digest, and refuses a malformed one', async () => {
    tix.rows = []
    const manifest = [{ ref: 'records/cap-1', digest: 'c'.repeat(64), profile: 'record-json-v1', maxBytes: 2000, required: true, scope: ['box: agent worker'] }]
    const args = { title: 'Inherit one', brief: 'Use the manifest.', ruling: 'Run the loop', source: 'thread cmsg_2', at: '2026-12-06T19:14:54Z', by: 'test', goal: 'career-y1', manifest, undertaking: 'Pavilion 002' }
    const made = await call('post_ticket', args)
    expect(made.result?.isError).toBeFalsy()
    const basis = tix.rows[0].basis as Record<string, unknown>
    expect(basis).toMatchObject({ manifest, undertaking: 'Pavilion 002' })
    expect(basis.manifestDigest).toMatch(/^[0-9a-f]{64}$/)
    const bad = await call('post_ticket', { ...args, title: 'Inherit two', manifest: [{ ...manifest[0], profile: 'whatever' }] })
    expect(bad.result?.isError).toBe(true)
    expect(bad.result?.content?.[0].text).toMatch(/profile/)
    expect(tix.rows).toHaveLength(1)
  })

  it('post_ticket makes a chat ticket, refuses a duplicate and a missing ruling, and steer_ticket holds it', async () => {
    tix.rows = []
    const args = { title: 'Build battle tools', brief: 'Build put_content.', ruling: 'Yes, build both', source: 'thread cmsg_1', at: '2026-11-28T22:26:24Z', by: 'test', goal: 'career-y1' }
    const made = payload(await call('post_ticket', args)) as { ticket: { id: string; lane: string; state: string } }
    expect(made.ticket).toMatchObject({ lane: 'claude', state: 'ready' })
    expect((tix.rows[0].basis as Record<string, unknown>)).toMatchObject({ basis: 'chat', ruling: 'Yes, build both', source: 'thread cmsg_1' })
    const listed = payload(await call('list_tickets', {})) as { tickets: { title: string }[] }
    expect(listed.tickets.map((t) => t.title)).toContain('Build battle tools')
    const held = await call('steer_ticket', { id: made.ticket.id, lane: 'hold', holdReason: 'owner-choice' })
    expect(held.result?.isError).toBeFalsy()
    expect(tix.rows[0].state).toBe('held')
    const dup = await call('post_ticket', args)
    expect(dup.result?.isError).toBe(true)
    expect(dup.result?.content?.[0].text).toMatch(/duplicate/)
    const none = await call('post_ticket', { ...args, ruling: ' ', title: 'Other' })
    expect(none.result?.isError).toBe(true)
    expect(tix.rows).toHaveLength(1)
  })

  it('post_ticket honors a named lane and refuses an unknown one (never substitutes)', async () => {
    tix.rows = []
    const args = { title: 'Fix routing', brief: 'Do it.', ruling: 'Yes', source: 'thread cmsg_2', at: '2026-12-08T01:00:00Z', by: 'test', goal: 'career-y1' }
    const named = payload(await call('post_ticket', { ...args, lanes: ['claude'] })) as { ticket: { lane: string } }
    expect(named.ticket.lane).toBe('claude')
    const bad = await call('post_ticket', { ...args, title: 'Other', lanes: ['claud'] })
    expect(bad.result?.isError).toBe(true)
    expect(bad.result?.content?.[0].text).toMatch(/Unknown lane.*Lanes that exist/)
    expect(tix.rows).toHaveLength(1)
  })

  it('steer_ticket writes the store at once, and refuses a claimed ticket', async () => {
    tix.rows = [
      { id: 't1', title: 'x', state: 'ready', lane: 'claude', lanes: ['claude'], basis: {} },
      { id: 't2', title: 'y', state: 'claimed', lane: 'claude', lanes: ['claude'], basis: {} },
    ]
    const moved = await rpc('tools/call', { name: 'steer_ticket', arguments: { id: 't1', lane: 'freebuff' } })
    expect(moved.result?.isError).toBe(false)
    expect(tix.rows[0]).toMatchObject({ lane: 'freebuff', state: 'ready' })
    const refused = await rpc('tools/call', { name: 'steer_ticket', arguments: { id: 't2', lane: 'freebuff' } })
    expect(refused.result?.isError).toBe(true)
    expect(tix.rows[1].lane).toBe('claude')
    const listed = await rpc('tools/call', { name: 'list_tickets', arguments: {} })
    expect(listed.result?.content?.[0].text).toContain('t1')
  })

  it('amend_ticket repairs a held ticket\'s contract, reads it back, repeats as a no-op, and refuses a claimed one', async () => {
    const ruling = { rows: [], answer: 'Yes', ruling: 'Yes', source: 'thread cmsg_1', basis: 'chat' }
    tix.rows = [
      { id: 't1', title: 'x', brief: 'Do it.', state: 'held', lane: 'claude', lanes: ['claude'], basis: structuredClone(ruling) },
      { id: 't2', title: 'y', brief: 'Do it.', state: 'claimed', lane: 'claude', lanes: ['claude'], basis: {} },
    ]
    const args = { id: 't1', repo: 'johnair01/bars-engine', files: ['src/a.ts'], done: 'tests pass', goal: 'career-q1', reason: 'no contract', by: 'test' }
    const first = payload(await call('amend_ticket', args)) as { changed: boolean; lacks: string[]; amendments: unknown[] }
    expect(first).toMatchObject({ changed: true, lacks: [] }); expect(first.amendments).toHaveLength(1)
    expect(tix.rows[0].basis).toMatchObject({ ...ruling, contract: { repo: 'johnair01/bars-engine' } })
    expect(tix.rows[0].state).toBe('held')
    const second = payload(await call('amend_ticket', args)) as { changed: boolean; amendments: unknown[] }
    expect(second.changed).toBe(false); expect(second.amendments).toHaveLength(1)
    const check = payload(await call('ticket_check', { id: 't1' })) as { lacks: string[] }
    expect(check.lacks).toEqual([])
    expect((await call('amend_ticket', { id: 't2', done: 'x' })).result?.isError).toBe(true)
    expect((await call('amend_ticket', { id: 't1', repo: 'nope' })).result?.isError).toBe(true)
    expect((await call('amend_ticket', { id: 't1' })).result?.isError).toBe(true)
  })

  it('amend_ticket corrects a brief only with authority, and read_ticket answers the corrections before the brief, newest first', async () => {
    tix.rows = [{ id: 't1', title: 'x', brief: 'Fit the fist.', state: 'held', lane: 'claude', lanes: ['claude'], result: null, basis: { basis: 'chat', ruling: 'Yes', rows: [] } }]
    expect(Object.keys(payload(await call('read_ticket', { id: 't1' })))[1]).toBe('corrections')
    expect(payload(await call('read_ticket', { id: 't1' })).corrections).toEqual([])
    const refused = await call('amend_ticket', { id: 't1', brief: 'Refit the arm.' })
    expect(refused.result?.isError).toBe(true); expect(refused.result?.content?.[0].text).toContain('authority: { ruling, source }')
    expect(tix.rows[0]).toMatchObject({ brief: 'Fit the fist.', basis: { basis: 'chat', ruling: 'Yes', rows: [] } })
    expect((await call('amend_ticket', { id: 't1', ruling: 'No', authority: { ruling: 'r', source: 's' } })).result?.isError).toBe(true)
    await call('amend_ticket', { id: 't1', done: 'tests pass', reason: 'no done' })
    const authority = { ruling: 'Refit the arm around the fist', source: 'chat 2026-12-25' }
    expect(payload(await call('amend_ticket', { id: 't1', brief: 'Refit the arm.', title: 'Arm', authority, reason: 'wrong limb', by: 'test' }))).toMatchObject({ changed: true, fields: ['title', 'brief'] })
    const raw = (await call('read_ticket', { id: 't1' })).result?.content?.[0].text ?? ''
    const got = JSON.parse(raw) as { corrections: Record<string, unknown>[]; ticket: { title: string; brief: string; basis: { ruling: string; amendments: { changed: Record<string, unknown> }[] } } }
    expect(raw.indexOf('"corrections"')).toBeLessThan(raw.indexOf('"ticket"')); expect(raw.indexOf('"corrections"')).toBeLessThan(raw.indexOf('"brief"'))
    expect(got.corrections.map(c => c.fields)).toEqual([['title', 'brief'], ['done']])
    expect(got.corrections[0]).toMatchObject({ by: 'test', reason: 'wrong limb', authority }); expect(got.corrections[1].authority).toBeNull()
    expect(got.ticket).toMatchObject({ title: 'Arm', brief: 'Refit the arm.', basis: { ruling: 'Yes' } })
    expect(got.ticket.basis.amendments[1].changed.brief).toEqual({ from: 'Fit the fist.', to: 'Refit the arm.' })
  })

  it('read_ticket answers one ticket whole: brief, result, basis and what its contract lacks', async () => {
    tix.rows = [{ id: 't1', title: 'Which plan', state: 'ready', lane: 'claude', lanes: ['claude'], brief: 'Spec the report.',
      result: null, basis: { basis: 'chat', ruling: 'A', rows: ['scf002-after-research-1'] } }]
    const got = payload(await call('read_ticket', { id: 't1' })) as { ticket: { brief: string; basis: Record<string, unknown> }; lacks: string[]; links: unknown[] }
    expect(got.ticket.brief).toBe('Spec the report.')
    expect(got.ticket.basis).toMatchObject({ ruling: 'A', rows: ['scf002-after-research-1'] })
    expect(got.lacks).toContain('repo')
    expect(Array.isArray(got.links)).toBe(true)
    expect((await call('read_ticket', { id: 'nope' })).result?.isError).toBe(true)
    const page = payload(await call('list_tickets', { query: 'plan', limit: 1 })) as { tickets: unknown[]; next: string | null }
    expect(page.tickets).toHaveLength(1)
    expect(page.next).toBeNull()
  })

  it('steer_ticket sends a ticket to calrunian as its only lane', async () => {
    tix.rows = [{ id: 't1', title: 'x', state: 'ready', lane: 'claude', lanes: ['claude', 'deepai'], basis: {} }]
    const moved = await rpc('tools/call', { name: 'steer_ticket', arguments: { id: 't1', lane: 'calrunian' } })
    expect(moved.result?.isError).toBe(false)
    expect(tix.rows[0]).toMatchObject({ lane: 'calrunian', lanes: ['calrunian'] })
  })

  it('close_ticket closes a held ticket with its result, needs a result, and leaves a done one alone', async () => {
    tix.rows = [
      { id: 'h1', title: 'x', state: 'held', lane: 'claude', lanes: ['claude'], attempts: 3, basis: {} },
      { id: 'd1', title: 'y', state: 'done', lane: 'claude', lanes: ['claude'], basis: {} },
    ]
    const empty = await rpc('tools/call', { name: 'close_ticket', arguments: { id: 'h1', result: ' ', leftovers: [{ none: 'no code was needed here' }] } })
    expect(empty.result?.isError).toBe(true)
    expect(tix.rows[0].state).toBe('held')
    const unsaid = await rpc('tools/call', { name: 'close_ticket',
      arguments: { id: 'h1', result: 'https://github.com/johnair01/bars-engine/pull/1045' } })
    expect(unsaid.result?.isError).toBe(true)
    const closed = await rpc('tools/call', { name: 'close_ticket',
      arguments: { id: 'h1', result: 'https://github.com/johnair01/bars-engine/pull/1045', leftovers: [{ none: 'merged and checked live' }] } })
    expect(closed.result?.isError).toBe(false)
    expect(tix.rows[0]).toMatchObject({ state: 'done', result: 'https://github.com/johnair01/bars-engine/pull/1045\nLeft over: none (merged and checked live)' })
    const again = await rpc('tools/call', { name: 'close_ticket', arguments: { id: 'd1', result: 'no code was needed' } })
    expect(again.result?.isError).toBe(true)
  })

  it('stores a picture, shows it back as image content, and lists it', async () => {
    const put = await call('put_picture', { data: PICTURE, round: '2026-11-12-probe', maker: 'freemilk' })
    expect(put.result?.isError).toBe(false)
    const stored = payload(put)
    expect(String(stored.url)).toContain('/board/stills/sha/')

    const seen = await call('read_picture', { sha: String(stored.sha) })
    expect(seen.result?.content?.[0]?.type).toBe('image')
    expect(seen.result?.content?.[0]?.mimeType).toBe('image/png')
    // The receipt carries a link with an extension, for a lane that fetches instead of rendering the block.
    expect(seen.result?.content?.[1]?.text).toContain(`/board/stills/sha/${String(stored.sha)}.png`)

    const listed = await call('list_pictures', { round: '2026-11-12-probe' })
    const pictures = payload(listed).pictures as { sha: string }[]
    expect(pictures.map((p) => p.sha)).toContain(stored.sha)
  })

  it('copies a picture the store already holds, by its sha, without the bytes in the call', async () => {
    const first = payload(await call('put_picture', { data: PICTURE, round: '2026-11-12-probe' }))
    const copy = await call('put_picture', { from: String(first.sha), path: 'council/callsheets/stills/2026-11-12-probe/copy.png' })
    expect(copy.result?.isError).toBe(false)
    const copied = payload(copy)
    expect(copied.sha).toBe(first.sha)
    expect(copied.path).toBe('council/callsheets/stills/2026-11-12-probe/copy.png')
  })

  it('refuses a copy with data beside it, and one it cannot find', async () => {
    const both = await call('put_picture', { data: PICTURE, from: 'a'.repeat(64) })
    expect(both.result?.content?.[0]?.text).toContain('not both')
    const missing = await call('put_picture', { from: 'foundry-image-nothing' })
    expect(missing.result?.isError).toBe(true)
  })

  it('refuses a picture type it cannot serve', async () => {
    const put = await call('put_picture', { data: 'data:image/bmp;base64,AAAA' })
    expect(put.result?.isError).toBe(true)
    expect(put.result?.content?.[0]?.text).toContain('image/png')
  })

  it('refuses a design look without a sealed pass, and accepts it with one', async () => {
    docs.clear()
    const look = { kind: 'look', look: true, faces: ['shaman', 'regent'], pass: 'demo-pass' }
    const refused = await call('post_rows', { docs: [{ docId: 'look-1', data: look }] })
    expect(refused.result?.isError).toBe(true)
    expect(refused.result?.content?.[0]?.text).toContain('pass_check.py')

    const body = 'Ontology: profile game_design\n'
    docs.set('records/demo-pass', { kind: 'pass', body })
    docs.set('records/pass-check-demo-pass', { kind: 'ledger', body: JSON.stringify({
      pass: 'demo-pass', ok: true, sha256: createHash('sha256').update(body, 'utf8').digest('hex') }) })
    const accepted = await call('post_rows', { docs: [{ docId: 'look-1', data: look }] })
    expect(accepted.result?.isError).toBe(false)
  })

  it('lets a lane receipt carry a still without a pass, and keeps design faces out of it', async () => {
    docs.clear()
    const receipt = {
      kind: 'questions', receipt: true, lane: 'freebuff', look: true,
      pr: 'https://github.com/johnair01/bars-engine/pull/836',
      still: 'https://bars-engine.vercel.app/board/stills/sha/aa.png',
      q: 'PR #836: the stair run, checked', options: [{ v: 'A', label: 'Take it' }, { v: 'B', label: 'Send it back' }],
    }
    const accepted = await call('post_rows', { docs: [{ docId: 'waker-result-1', data: receipt }] })
    expect(accepted.result?.isError).toBe(false)

    const sneaky = { ...receipt, faces: ['regent'] }
    const refused = await call('post_rows', { docs: [{ docId: 'waker-result-2', data: sneaky }] })
    expect(refused.result?.isError).toBe(true)
    expect(refused.result?.content?.[0]?.text).toContain('lane receipt may not name design faces')
  })

  it('gates a new question: eye, ontology kind and strand, and no new causes rows', async () => {
    docs.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-22T00:00:00Z'))
    try {
    const q = { kind: 'questions', pass: 'p-gate', faces: ['sage'], q: 'Which door first?', options: [{ v: 'A', label: 'A' }] }
    const refused = await call('post_rows', { docs: [{ docId: 'gate-q-1', data: q }] })
    expect(refused.result?.isError).toBe(true)
    const text = refused.result?.content?.[0]?.text ?? ''
    expect(text).toContain('`eye`'); expect(text).toContain('`ontology`'); expect(text).toContain('`strand`')
    const ok = await call('post_rows', { docs: [{ docId: 'gate-q-1', data: { ...q, eye: 'taste', ontology: 'decision', strand: 'gate' } }] })
    expect(ok.result?.isError).toBe(false)
    const cause = await call('post_rows', { docs: [{ docId: 'gate-cause-1', data: { kind: 'causes', desc: 'x' } }] })
    expect(cause.result?.isError).toBe(true)
    expect(cause.result?.content?.[0]?.text).toContain('causes rows are closed')
    } finally { vi.useRealTimers() }
  })

  it('only warns before the gate is enforced (grace week)', async () => {
    docs.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T00:00:00Z'))
    try {
      const q = { kind: 'questions', pass: 'p-gate', faces: ['sage'], q: 'Which door first?', options: [{ v: 'A', label: 'A' }] }
      const r = await call('post_rows', { docs: [{ docId: 'gate-q-grace', data: q }] })
      expect(r.result?.isError).toBe(false)
      expect(r.result?.content?.[0]?.text).toContain('gateWarnings')
    } finally { vi.useRealTimers() }
  })

  it('lets a lane token list and call only the work loop tools for its own lane, and lets a signed-in session start the attended Freebuff lane', async () => {
    process.env.WORK_TOKEN_FREEBUFF = 'fb-lane-key'
    const listed = await postWith('fb-lane-key', 'tools/list')
    const names = ((await listed.json()) as Rpc).result?.tools?.map((t) => t.name) ?? []
    expect(names).toContain('work_begin')
    expect(names).toContain('work_advance')
    expect(names).toContain('work_finish')
    expect(names).toContain('work_release')
    expect(names).not.toContain('create_custom_bar')

    loop.laneRows.push({ lane: 'freebuff', dry: true, dryUntil: new Date(Date.now() + 3600_000), updatedAt: new Date() })
    // The attended lane is always open and needs no heartbeat: a dry row does not refuse its claim.
    const own = await callWith('fb-lane-key', 'work_begin', { lane: 'freebuff', worker: 'Tiller' })
    expect(own.result?.isError).toBe(true)
    expect(own.result?.content?.[0]?.text).toContain('no-ticket')
    expect(own.result?.content?.[0]?.text).not.toContain('no_slots_available')
    expect(own.result?.content?.[0]?.text).not.toContain('usage_limit')

    const cross = await callWith('fb-lane-key', 'work_begin', { lane: 'claude', worker: 'Tiller' })
    expect(cross.result?.isError).toBe(true)
    expect(cross.result?.content?.[0]?.text).toContain('may work only the freebuff lane')

    // A signed-in operator session starts the attended lane through work_begin: no fence refusal.
    const council = await call('work_begin', { lane: 'freebuff', worker: 'Tiller' })
    expect(council.result?.isError).toBe(true)
    expect(council.result?.content?.[0]?.text).not.toContain('pulled only from Freebuff')
    expect(council.result?.content?.[0]?.text).toContain('no-ticket')
  })

  it('refuses work tools on a read-only OAuth grant and keeps restricted lanes on their allowlists for a write grant', async () => {
    const write = oauthToken('council')
    const read = oauthToken('council:read')
    const blocked = await postWith(read, 'tools/call', { name: 'work_begin', arguments: { lane: 'claude' } })
    expect(blocked.status).toBe(403)

    const freebuff = await callWith(write, 'work_begin', { lane: 'freebuff', worker: 'Tiller' })
    expect(freebuff.result?.isError).toBe(true)
    expect(freebuff.result?.content?.[0]?.text).not.toContain('pulled only from Freebuff')
    expect(freebuff.result?.content?.[0]?.text).toContain('no-ticket')

    const chatgpt = await callWith(write, 'work_begin', { lane: 'chatgpt', worker: 'Tiller' })
    expect(chatgpt.result?.isError).toBe(true)
    expect(chatgpt.result?.content?.[0]?.text).toContain('unauthorized-lane-identity')

    const team = await callWith(write, 'work_begin', { lane: 'claude-team', worker: 'Tiller' })
    expect(team.result?.isError).toBe(true)
    expect(team.result?.content?.[0]?.text).toContain('unauthorized-lane-identity')
  })

  it('turns a unique-constraint race into an MCP error instead of a blank failure', async () => {
    process.env.WORK_TOKEN_FREEBUFF = 'fb-lane-key'
    loop.failCode = 'P2002'
    const r = await callWith('fb-lane-key', 'work_begin', { lane: 'freebuff', worker: 'Tiller' })
    expect(r.result?.isError).toBe(true)
    expect(r.result?.content?.[0]?.text).toContain('already-claimed')
  })

  it('refuses a call without the key', async () => {
    const req = new NextRequest('http://localhost/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    expect((await POST(req)).status).toBe(401)
  })
})

describe('the pipeline door', () => {
  const LOOP = JSON.stringify({
    strand: 'hand-grip',
    callsheet: 'council/callsheets/hand-grip.md',
    deft: {
      node_types: ['held prop'],
      place: null,
      floor: null,
      floor_note: 'no place has no floor, so no floor runs',
      references: [{ id: 'hand-grip-look-2', still: 'https://bars-engine.vercel.app/board/stills/sha/aa.png', answer: 'Use this hold' }],
      checks: [
        { id: 'thumb_side', note: 'The thumb is on the wrong side of the brush', types: ['held prop'], holds: 'yes' },
        { id: 'finger_pad_gap', note: "hand isn't convincingly picking up the sword", types: ['held prop'], holds: 'no' },
      ],
      emits: { 'numbers.json': ['hold', 'padGapMm'] },
      run: 'python3 council/judge/run_loop.py hand-grip <round folder>',
    },
  })
  const CALLSHEET = '# Callsheet\n\n## NEXT\n\n1. Shoot the close-ups.\n\n## Signed\n\n- intake: shaman, diplomat (2026-11-09)\n'
  const PIPELINE = 'contract:\n  check: python3 council/tools/contract_check.py <spec folder>\nstages:\n'
    + '  - id: intake\n    owners: [shaman, diplomat]\n    gate: >\n      The ask is quoted.\n'
    + '  - id: assets\n    owners: [regent, architect]\n    gate: >\n      python3 council/tools/asset_callsheet.py check passes.\n'
  const FACES = 'order: [shaman]\n\nfaces:\n  shaman:\n    lens: What is moving underneath?\n    standing_test: >\n'
    + '      Does it say something is wrong with them?\n    lessons: []\n'
  const MECHANIC = 'name: lading-seal\nplayer_verb: load the hold\nworld_response: a ship docks with a full hold\n'
    + 'status: proposed\nfeel_status: every number is a proposal until Wendell looks\nfeel:\n'
    + '  response: 0.3 s ease-out-cubic press\ntune:\n'
    + '  - {key: press, label: "the seal presses", value: 0.3, min: 0.05, max: 1.2, step: 0.05, unit: "s", feel: "response", says: "{v} s ease-out-cubic press"}\n'
  const ONTOLOGY = 'load_profiles:\n  game_design:\n    - ontology/v0.1/QUICKSTART.md\n'
  const held = JSON.stringify({
    strand: 'hand-grip', held: true, registry: 'abcd1234', line: 'judge: held; thumb_side FAIL holds',
    checks: [
      { id: 'thumb_side', status: 'fail', detail: 'thumb at +297 mm', holds: 'yes' },
      { id: 'finger_pad_gap', status: 'pass', detail: '', holds: 'no' },
    ],
  })
  const clear = JSON.stringify({
    strand: 'hand-grip', held: false, registry: 'abcd1234', line: 'judge: not held; the round still needs his look',
    checks: [
      { id: 'thumb_side', status: 'pass', detail: '', holds: 'yes' },
      { id: 'finger_pad_gap', status: 'pass', detail: '', holds: 'no' },
    ],
  })

  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    setBackend(memoryBackend({
      'council/loops/hand-grip.json': LOOP,
      'council/callsheets/hand-grip.md': CALLSHEET,
      'council/pipeline.yaml': PIPELINE,
      'council/faces.yaml': FACES,
      'canon/mechanics/lading-seal.yaml': MECHANIC,
      'ontology/manifest.yaml': ONTOLOGY,
      'council/callsheets/stills/r-held/judge.json': held,
      'council/callsheets/stills/r-clear/judge.json': clear,
    }).backend)
  })

  it('lists the nine pipeline tools beside the six board ones', async () => {
    const names = ((await rpc('tools/list')).result?.tools ?? []).map((t) => t.name)
    for (const n of ['pipeline_status', 'pipeline_next', 'loop_checks', 'asset_brief', 'asset_verify', 'canon_lookup',
      'ontology_profile', 'mechanic_eval', 'faces_lens'])
      expect(names).toContain(n)
  })

  it('practice_check dry-runs the practice gate: the premature Grow Up is rejected, a woken Grow Up passes', async () => {
    const parse = (r: Awaited<ReturnType<typeof call>>) => JSON.parse((r.result as { content: { text: string }[] }).content[0].text)
    const bad = parse(await call('practice_check', { practice: { move: 'Grow Up', mode: 'observation' } }))
    expect(bad.ok).toBe(false); expect(bad.findings[0].rule).toBe('grow-without-wake')
    const good = parse(await call('practice_check', { practice: { move: 'Grow Up', mode: 'observation' },
      history: [{ move: 'Wake Up', mode: 'observation', recovered: ['accelerate-practice-003'] }, { move: 'Open Up', mode: 'observation' }, { move: 'Clean Up', mode: 'observation' }] }))
    expect(good.ok).toBe(true)
  })

  it('keeps every tool name and input schema inside what the Anthropic API accepts', async () => {
    type Tool = { name: string; description?: string; inputSchema?: Record<string, unknown> }
    const tools = ((await rpc('tools/list')).result?.tools ?? []) as Tool[]
    expect(tools.length).toBeGreaterThan(0)
    const seen = new Set<string>()
    for (const t of tools) {
      expect(t.name, `tool name ${t.name}`).toMatch(/^[a-zA-Z0-9_-]{1,128}$/)
      expect(seen.has(t.name), `duplicate ${t.name}`).toBe(false)
      seen.add(t.name)
      const schema = t.inputSchema ?? {}
      expect(schema.type, `${t.name} inputSchema.type`).toBe('object')
      for (const k of ['oneOf', 'anyOf', 'allOf', 'not', 'enum'])
        expect(schema, `${t.name} top-level ${k}`).not.toHaveProperty(k)
      for (const prop of Object.keys((schema.properties ?? {}) as object))
        expect(prop, `${t.name} property ${prop}`).toMatch(/^[a-zA-Z0-9_.-]{1,64}$/)
      for (const r of (schema.required ?? []) as string[])
        expect(Object.keys((schema.properties ?? {}) as object), `${t.name} required ${r}`).toContain(r)
    }
  })

  it('still answers the old dotted tool names as aliases', async () => {
    const s = await call('pipeline.status', { strand: 'hand-grip' })
    expect(s.result?.isError).toBeFalsy()
    const same = await call('pipeline_status', { strand: 'hand-grip' })
    expect(s.result?.content?.[0]?.text).toBe(same.result?.content?.[0]?.text)
  })

  it('answers a standing and the next gate in text, naming the files', async () => {
    const s = await call('pipeline_status', { strand: 'hand-grip' })
    expect(s.result?.isError).toBe(false)
    const text = s.result?.content?.[0]?.text ?? ''
    expect(text).toContain('stage: intake')
    expect(text).toContain('next: assets')
    expect(text).toContain('council/loops/hand-grip.json')
    expect(text).toContain('gap finger_pad_gap')

    const n = await call('pipeline_next', { strand: 'hand-grip' })
    expect(n.result?.content?.[0]?.text).toContain('run: python3 council/tools/asset_callsheet.py')
  })

  it('answers the loop, the brief and the six lenses', async () => {
    const loop = payload(await call('loop_checks', { strand: 'hand-grip' }))
    expect((loop.checks as { id: string }[]).map((c) => c.id)).toEqual(['thumb_side', 'finger_pad_gap'])

    const brief = (await call('asset_brief', { strand: 'hand-grip', node: 'held prop' })).result?.content?.[0]?.text ?? ''
    expect(brief).toContain('existing:')
    expect(brief).toContain('proof: python3 council/judge/run_loop.py hand-grip')
    expect(brief).toContain('emits')

    const lenses = payload(await call('faces_lens', { strand: 'hand-grip' }))
    expect((lenses.faces as { face: string }[])[0].face).toBe('shaman')
  })

  it('lists shaman_intake and returns a reading with one next step', async () => {
    const names = ((await rpc('tools/list')).result?.tools ?? []).map((t) => t.name)
    expect(names).toContain('shaman_intake')
    const r = payload(await call('shaman_intake', { doubt: 'I do not think I am capable of building the thing that I want' }))
    expect(r.face).toBe('shaman')
    expect(r.theme).toBe('capable')
    expect(String(r.underneath).length).toBeGreaterThan(20)
    expect(String(r.next_step)).toMatch(/today/)
    expect(String(r.underneath) + String(r.next_step)).not.toContain('?')
    expect(payload(await call('shaman_intake', { doubt: 'I feel stuck' })).theme).toBe('other')
    expect((await call('shaman_intake', { doubt: '  ' })).result?.isError).toBe(true)
  })

  it('refuses a held round with his sentence, and passes a clear one', async () => {
    const no = await call('asset_verify', { strand: 'hand-grip', round: 'r-held' })
    expect(no.result?.isError).toBe(true)
    expect(no.result?.content?.[0]?.text).toContain('The thumb is on the wrong side of the brush')

    const yes = await call('asset_verify', { strand: 'hand-grip', round: 'r-clear' })
    expect(yes.result?.isError).toBe(false)
    expect(payload(yes).judge).toContain('judge: not held')

    const missing = await call('asset_verify', { strand: 'hand-grip', round: 'r-missing' })
    expect(missing.result?.isError).toBe(true)
    expect(missing.result?.content?.[0]?.text).toContain('no receipt at council/callsheets/stills/r-missing/judge.json')
  })

  it('answers a canon block, a load profile and a mechanic\'s arithmetic', async () => {
    const block = payload(await call('canon_lookup', { name: 'lading-seal' }))
    expect(block.rule).toContain('a ship docks with a full hold')

    const profile = payload(await call('ontology_profile', { kind: 'game_design' }))
    expect(profile.loads).toEqual(['ontology/v0.1/QUICKSTART.md'])

    const tuned = payload(await call('mechanic_eval', { mechanic: 'lading-seal', state: { press: 0.5 } }))
    expect((tuned.faders as { said: string }[])[0].said).toBe('0.5 s ease-out-cubic press')
    expect(tuned.ok).toBe(false)
  })

  it('refuses a strand it cannot read', async () => {
    const r = await call('pipeline_status', { strand: 'no-such-strand' })
    expect(r.result?.isError).toBe(false)  // a standing with no loop still answers, and says so
    expect(r.result?.content?.[0]?.text).toContain('no loop at council/loops/no-such-strand.json')
  })
})

describe('the work loop gate at the MCP boundary', () => {
  const gateLines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => String(c[0]))
    .filter((line) => line.startsWith('[work-loop-gate] '))
    .map((line) => JSON.parse(line.slice('[work-loop-gate] '.length)) as Record<string, unknown>)

  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    delete process.env.WORK_LOOP_GATE
    loop.sessions.length = 0; loop.claims.length = 0; loop.moves.length = 0; loop.receipts.length = 0
    loop.laneRows.length = 0; loop.failCode = ''
    mem = memory()
    setBackend(mem)
  })

  it('off passes a gated call with no loop silently and writes the tool', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('put_content', { files: [{ path: 'council/callsheets/gate-off.md', text: '# off\n' }] })
      expect(r.result?.isError).toBe(false)
      expect((payload(r).results as { status: string }[])[0].status).toBe('written')
      expect(gateLines(warn)).toHaveLength(0)
    } finally { warn.mockRestore() }
  })

  it('log-only records a missing loop and still writes the tool', async () => {
    process.env.WORK_LOOP_GATE = 'log-only'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('put_content', { files: [{ path: 'council/callsheets/gate-missing.md', text: '# missing\n' }] })
      expect(r.result?.isError).toBe(false)
      expect((payload(r).results as { status: string }[])[0].status).toBe('written')
      const records = gateLines(warn)
      expect(records).toHaveLength(1)
      expect(records[0]).toMatchObject({
        event: 'work_loop_gate', mode: 'log-only', tool: 'put_content', category: 'work', unknownTool: false,
        stage: 'loop_missing', missing: ['loop'], next: 'work_begin', ticketId: null, sessionId: null,
      })
    } finally { warn.mockRestore() }
  })

  it('log-only passes a valid live loop with no record', async () => {
    process.env.WORK_LOOP_GATE = 'log-only'
    loop.claims.push({ id: 'c1', ticketId: 't1', sessionId: 's1', fencingToken: 2, status: 'active',
      leaseUntil: new Date(Date.now() + 600_000) })
    loop.moves.push({ id: 'm1', claimId: 'c1', ticketId: 't1', move: 'growUp', status: 'open' })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('put_content', { files: [{ path: 'council/callsheets/gate-valid.md', text: '# valid\n' }],
        loop: { ticketId: 't1', claimId: 'c1', fencingToken: 2, moveId: 'm1', move: 'growUp' } })
      expect(r.result?.isError).toBe(false)
      expect((payload(r).results as { status: string }[])[0].status).toBe('written')
      expect(gateLines(warn)).toHaveLength(0)
    } finally { warn.mockRestore() }
  })

  it('log-only treats an unknown tool as work and records it', async () => {
    process.env.WORK_LOOP_GATE = 'log-only'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const r = await call('not_a_real_tool', {})
      expect(r.result?.isError).toBe(true)
      expect(r.result?.content?.[0]?.text).toContain('unknown tool: not_a_real_tool')
      const records = gateLines(warn)
      expect(records).toHaveLength(1)
      expect(records[0]).toMatchObject({ tool: 'not_a_real_tool', category: 'work', unknownTool: true,
        stage: 'loop_missing', missing: ['loop'], next: 'work_begin' })
    } finally { warn.mockRestore() }
  })

  it('leaves read and loop control tools open without a loop', async () => {
    process.env.WORK_LOOP_GATE = 'refuse'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const listed = await call('list_tickets', {})
      expect(listed.result?.isError).toBe(false)
      const control = await call('work_release', {})
      expect(control.result?.isError).toBe(true)
      expect(control.result?.content?.[0]?.text).not.toContain('work loop gate refused')
      expect(gateLines(warn)).toHaveLength(0)
    } finally { warn.mockRestore() }
  })
})
