import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// The route reaches the board's store, which imports 'server-only'; every sibling suite stubs it the same way.
vi.mock('server-only', () => ({}))

import { createHash } from 'node:crypto'
// The steer tools write the work queue; the suite gives them a one-ticket store.
const tix = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }))
vi.mock('@/lib/db', () => ({
  db: {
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
    workLane: { findMany: async () => [] },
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


import { POST } from '../route'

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
    expect(found.result?.content).toEqual([{ type: 'image', data: PNG.toString('base64'), mimeType: 'image/png' }])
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
    mem = memory()
    setBackend(mem)
  })

  it('answers the handshake and lists the tools', async () => {
    const init = await rpc('initialize', { protocolVersion: '2025-06-18' })
    expect(init.error).toBeUndefined()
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
    const tools = ((await rpc('tools/list')).result?.tools ?? []) as { name: string; description?: string; inputSchema?: unknown }[]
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
    const args = { title: 'Inherit one', brief: 'Use the manifest.', ruling: 'Run the loop', source: 'thread cmsg_2', at: '2026-12-06T19:14:54Z', by: 'test', manifest, undertaking: 'Pavilion 002' }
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
    const args = { title: 'Build battle tools', brief: 'Build put_content.', ruling: 'Yes, build both', source: 'thread cmsg_1', at: '2026-11-28T22:26:24Z', by: 'test' }
    const made = payload(await call('post_ticket', args)) as { ticket: { id: string; lane: string; state: string } }
    expect(made.ticket).toMatchObject({ lane: 'claude', state: 'ready' })
    expect((tix.rows[0].basis as Record<string, unknown>)).toMatchObject({ basis: 'chat', ruling: 'Yes, build both', source: 'thread cmsg_1' })
    const listed = payload(await call('list_tickets', {})) as { tickets: { title: string }[] }
    expect(listed.tickets.map((t) => t.title)).toContain('Build battle tools')
    const held = await call('steer_ticket', { id: made.ticket.id, lane: 'hold' })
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
    const args = { title: 'Fix routing', brief: 'Do it.', ruling: 'Yes', source: 'thread cmsg_2', at: '2026-12-08T01:00:00Z', by: 'test' }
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
    const empty = await rpc('tools/call', { name: 'close_ticket', arguments: { id: 'h1', result: ' ' } })
    expect(empty.result?.isError).toBe(true)
    expect(tix.rows[0].state).toBe('held')
    const closed = await rpc('tools/call', { name: 'close_ticket',
      arguments: { id: 'h1', result: 'https://github.com/johnair01/bars-engine/pull/1045' } })
    expect(closed.result?.isError).toBe(false)
    expect(tix.rows[0]).toMatchObject({ state: 'done', result: 'https://github.com/johnair01/bars-engine/pull/1045' })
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

    const listed = await call('list_pictures', { round: '2026-11-12-probe' })
    const pictures = payload(listed).pictures as { sha: string }[]
    expect(pictures.map((p) => p.sha)).toContain(stored.sha)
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

  it('seals a stored pass that passes the check, and refuses one that does not', async () => {
    docs.clear()
    const fields = ['design_intent', 'intrinsic_pleasure', 'ontology_objects', 'mechanical_claims', 'aqal_attention',
      'agency_and_consent', 'evidence_and_unknowns', 'provenance_effects', 'risks_and_tests',
      'implementation_translation', 'decision_or_open_authority'].map((f) => `- ${f}: filled.`).join('\n')
    const good = [
      '# Demo pass', '', 'Ontology: profile `game_design`', '',
      'Mechanics: tuning-bench (canon/mechanics), checked against canon/play-canon.md.', '',
      'Daemons: daemon-player and daemon-skeptic. Daemon tokens: 1,234.', '',
      'Daemon reports: records/demo-player and records/demo-skeptic.', '',
      'contract: not applicable.', '', 'scout: no build (a test)', '',
      '## Ontology record', '', '- Read: ontology/manifest.yaml', '- Read: ontology/v0.1/QUICKSTART.md', '',
      '## Game frame', '', '**Player fantasy.** The player wants.', '**Intake and character.** The sheet holds.',
      '**Homeroom.** The bench.', '**World.** The village.', '**Core loop.** Walk, work, rest.',
      '**Encounters.** At a post.', '',
      '## Shaman (54 Home)', '', 'Text.', '', '## Architect (6 Divergence)', '', 'Text.', '',
      '## Challenger (50 Cauldron)', '', 'Text.', '', '## Regent (53 Emergence)', '', 'Text.', '',
      '## Diplomat (64 Almost)', '', 'Text.', '', '## Sage (22 Adornment)', '', 'Text.', '',
      '## Fields', '', fields, '', '## Anchor', '', 'The player stands at the bench and can act.', '',
    ].join('\n')
    const sha = createHash('sha256').update(good, 'utf8').digest('hex')
    docs.set('records/demo-pass', { kind: 'pass', body: good })

    const wrongSha = await call('seal_pass', { pass: 'demo-pass', sha256: 'ab'.repeat(32) })
    expect(wrongSha.result?.isError).toBe(true)
    expect(wrongSha.result?.content?.[0]?.text).toContain(sha)

    const sealed = await call('seal_pass', { pass: 'demo-pass', sha256: sha, check: 'demo-pass.md: ok' })
    expect(sealed.result?.isError).toBe(false)
    expect(payload(sealed)).toMatchObject({ sealed: 'records/pass-check-demo-pass', sha256: sha })

    const gappy = good.replace('Text.', 'GAP: the report.')
    docs.set('records/gap-pass', { kind: 'pass', body: gappy })
    const failed = await call('seal_pass', { pass: 'gap-pass',
      sha256: createHash('sha256').update(gappy, 'utf8').digest('hex') })
    expect(failed.result?.isError).toBe(true)
    expect(failed.result?.content?.[0]?.text).toContain('GAP:')

    const forged = await call('post_board_docs', { docs: [{ collection: 'records', docId: 'pass-check-demo-pass',
      mode: 'set', data: { kind: 'ledger', path: 'council/ledger/pass-check-demo-pass.json', body: '{"ok":true}' } }] })
    expect(forged.result?.isError).toBe(true)
    expect(forged.result?.content?.[0]?.text).toContain('seal_pass')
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
    expect(no.result?.content?.[0]?.text).toContain('"The thumb is on the wrong side of the brush"')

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
