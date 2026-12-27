import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const tickets: Record<string, string> = { t1: 'claimed', t2: 'ready', t3: 'done' }
vi.mock('@/lib/db', () => ({ db: { workTicket: { findUnique: async ({ where }: { where: { id: string } }) =>
  tickets[where.id] ? { id: where.id, state: tickets[where.id] } : null } } }))
const edges = vi.hoisted(() => [] as { from: string; to: string; kind: string }[])
vi.mock('@/lib/board/edges-db', async (original) => ({ ...(await original<object>()),
  writeEdges: async (_: unknown, e: typeof edges) => { edges.push(...e) } }))

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { POST } from '@/app/api/mcp/route'
import { GET } from '../[...path]/route'
import { kitPathError, livePathError } from '@/lib/live/store'

const KEY = 'test-council-key'
let files: Map<string, Uint8Array>

function memory(): ContentBackend {
  return {
    name: 'memory',
    async read(key) { const b = files.get(key); return b ? { body: new Response(new Uint8Array(b)).body! } : null },
    async write(key, bytes) { files.set(key, bytes) },
  }
}

type Rpc = { result?: { content?: { text?: string }[]; isError?: boolean; tools?: { name: string }[] } }
async function call(name: string, args: Record<string, unknown>) {
  const req = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  const r = (await (await POST(req)).json()) as Rpc
  const raw = r.result?.content?.[0]?.text ?? '{}'
  let body
  try { body = JSON.parse(raw) } catch { body = { error: raw } }
  return { isError: r.result?.isError, body }
}
const get = (path: string, headers: Record<string, string> = {}) =>
  GET(new NextRequest(`http://localhost/live/${path}`, { headers }), { params: Promise.resolve({ path: path.split('/') }) })

describe('live game files', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    files = new Map()
    setBackend(memory())
  })

  it('publishes a file through the MCP and serves it sandboxed at /live', async () => {
    const put = await call('put_live_files', { ticket: 't1', files: [{ path: 'lantern-walk/index.html', text: '<h1>walk</h1>' }], by: 'test' })
    expect(put.isError).toBe(false)
    expect(put.body.published[0]).toMatchObject({ path: 'lantern-walk/index.html', previous: null, same: false })
    const res = await get('lantern-walk/index.html')
    expect(res.status).toBe(200)
    // Sandboxed storage throws, so each page gets a memory-backed shim first.
    expect(await res.text()).toMatch(/^<script>.*localStorage.*<\/script><h1>walk<\/h1>$/)
    expect(res.headers.get('content-type')).toContain('text/html')
    // The sandbox is the safety: no allow-same-origin, so the page cannot use a player's cookies.
    const csp = res.headers.get('content-security-policy') ?? ''
    expect(csp).toMatch(/^sandbox /)
    expect(csp).not.toContain('allow-same-origin')
  })

  it('redirects a bare game to its index and 404s what is not live', async () => {
    const res = await get('lantern-walk')
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toMatch(/\/live\/lantern-walk\/index\.html$/)
    expect((await get('lantern-walk/missing.js')).status).toBe(404)
  })

  it('keeps earlier versions, so a bad publish reverts in one call', async () => {
    const first = await call('put_live_files', { ticket: 't1', files: [{ path: 'g/a.js', text: 'one' }] })
    const second = await call('put_live_files', { ticket: 't1', files: [{ path: 'g/a.js', text: 'two' }] })
    expect(second.body.published[0].previous).toBe(first.body.published[0].sha)
    const list = await call('list_live_files', { game: 'g' })
    expect(list.body.history['g/a.js'][0].sha).toBe(first.body.published[0].sha)
    const back = await call('revert_live_file', { path: 'g/a.js', sha: first.body.published[0].sha })
    expect(back.isError).toBe(false)
    expect((await call('read_live_file', { path: 'g/a.js' })).body.text).toBe('one')
  })

  it('stores binary files from base64 and answers them as base64', async () => {
    const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')
    await call('put_live_files', { ticket: 't1', files: [{ path: 'g/art/tile.png', base64: png }] })
    const read = await call('read_live_file', { path: 'g/art/tile.png' })
    expect(read.body.base64).toBe(png)
    expect((await get('g/art/tile.png')).headers.get('content-type')).toBe('image/png')
  })

  it('refuses paths outside a game folder and unknown file types', async () => {
    expect(livePathError('../etc/passwd')).toBeTruthy()
    expect(livePathError('index.html')).toBeTruthy()
    expect(livePathError('g/run.exe')).toBeTruthy()
    expect(livePathError('Game/a.js')).toBeTruthy()
    expect(livePathError('g/sub/a.js')).toBeNull()
    const put = await call('put_live_files', { ticket: 't1', files: [{ path: 'g/run.exe', text: 'x' }] })
    expect(put.isError).toBe(true)
    expect(put.body.refused[0]).toMatch(/extension/)
  })

  it('stops serving a removed file and brings it back by revert', async () => {
    const put = await call('put_live_files', { ticket: 't1', files: [{ path: 'g/a.js', text: 'one' }] })
    await call('remove_live_file', { path: 'g/a.js' })
    expect((await get('g/a.js')).status).toBe(404)
    await call('revert_live_file', { path: 'g/a.js', sha: put.body.published[0].sha })
    expect((await get('g/a.js')).status).toBe(200)
  })
})

describe('publishing to a live page requires a ticket', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    files = new Map()
    edges.length = 0
    setBackend(memory())
  })
  const page = [{ path: 'g/a.js', text: 'one' }]

  it('refuses a live path with no ticket, an unknown one or a closed one, and publishes nothing', async () => {
    for (const [args, why] of [[{}, /needs an open ticket/], [{ ticket: 'nope' }, /no ticket nope/], [{ ticket: 't3' }, /is done/]] as const) {
      const put = await call('put_live_files', { files: page, ...args })
      expect(put.isError).toBe(true)
      expect(put.body.error).toMatch(why)
      expect(put.body.error).toMatch(/work_begin/)
    }
    expect((await get('g/a.js')).status).toBe(404)
  })

  it('publishes with an open ticket, keeps it on the version and links the game to it', async () => {
    const put = await call('put_live_files', { files: page, ticket: 'ticket:t2' })
    expect(put.isError).toBe(false)
    expect((await call('list_live_files', { game: 'g' })).body.files['g/a.js'].ticket).toBe('t2')
    expect(edges).toContainEqual({ from: 'live:g', to: 'ticket:t2', kind: 'built_by' })
  })

  it('leaves the candidate folder free, and a mixed publish is not a candidate publish', async () => {
    const trial = { path: 'g/candidate/a.js', text: 'try' }
    expect((await call('put_live_files', { files: [trial] })).isError).toBe(false)
    expect((await call('put_live_files', { files: [trial, ...page] })).isError).toBe(true)
  })

  it('locks the other way of writing a page, instantiate_environment', async () => {
    const put = await call('instantiate_environment', { environment: 'some-place', composition: {} })
    expect(put.isError).toBe(true)
    expect(put.body.error).toMatch(/instantiate_environment refused/)
  })
})

describe('game kits', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    files = new Map()
    setBackend(memory())
  })

  it('keeps a game\'s source, scripts included, and reads it back', async () => {
    const put = await call('put_kit_files', { files: [
      { path: 'sect-battle/dev/pix.py', text: 'print("pix")' },
      { path: 'sect-battle/GUIDE.md', text: '# Guide' },
    ], by: 'test' })
    expect(put.isError).toBe(false)
    expect(put.body.kept).toHaveLength(2)
    const read = await call('read_kit_file', { path: 'sect-battle/dev/pix.py' })
    expect(read.body).toMatchObject({ path: 'sect-battle/dev/pix.py', text: 'print("pix")', by: 'test' })
    const list = await call('list_kit_files', { game: 'sect-battle' })
    expect(Object.keys(list.body.files).sort()).toEqual(['sect-battle/GUIDE.md', 'sect-battle/dev/pix.py'])
  })

  it('never serves a kit file at /live, and keeps kits apart from live files', async () => {
    await call('put_kit_files', { files: [{ path: 'g/index.html', text: '<h1>source</h1>' }] })
    expect((await get('g/index.html')).status).toBe(404)
    expect((await call('list_live_files', { game: 'g' })).body.files).toEqual({})
    await call('put_live_files', { ticket: 't1', files: [{ path: 'g/index.html', text: '<h1>live</h1>' }] })
    expect((await call('read_kit_file', { path: 'g/index.html' })).body.text).toBe('<h1>source</h1>')
  })

  it('takes scripts a live folder refuses, and still refuses unknown types', async () => {
    expect(kitPathError('g/dev/build.py')).toBeNull()
    expect(livePathError('g/dev/build.py')).toBeTruthy()
    expect(kitPathError('g/run.exe')).toBeTruthy()
    expect(kitPathError('../g/a.py')).toBeTruthy()
  })

  it('keeps earlier versions, so a bad change reverts in one call', async () => {
    const first = await call('put_kit_files', { files: [{ path: 'g/a.py', text: 'one' }] })
    await call('put_kit_files', { files: [{ path: 'g/a.py', text: 'two' }] })
    const back = await call('revert_kit_file', { path: 'g/a.py', sha: first.body.kept[0].sha })
    expect(back.isError).toBe(false)
    expect((await call('read_kit_file', { path: 'g/a.py' })).body.text).toBe('one')
    await call('remove_kit_file', { path: 'g/a.py' })
    expect((await call('read_kit_file', { path: 'g/a.py' })).isError).toBe(true)
  })
})
