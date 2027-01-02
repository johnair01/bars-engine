import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: { workTicket: { findUnique: async ({ where }: { where: { id: string } }) =>
  where.id === 't1' ? { id: 't1', state: 'claimed' } : null } } }))
vi.mock('@/lib/board/edges-db', async (original) => ({ ...(await original<object>()), writeEdges: async () => undefined }))

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { readSlip, signSlip } from '@/lib/live/upload-slip'
import { POST } from '@/app/api/mcp/route'
import { GET } from '@/app/live/[...path]/route'
import { PUT } from '../route'

const KEY = 'test-council-key'
let files: Map<string, Uint8Array>
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const glb = new Uint8Array(200_000).map((_, i) => (i * 31) % 256)

async function call(name: string, args: Record<string, unknown>, key = KEY) {
  const res = await POST(new NextRequest('http://localhost/api/mcp', { method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }))
  const r = await res.json(), raw = r.result?.content?.[0]?.text ?? '{}'
  let body; try { body = JSON.parse(raw) } catch { body = { error: raw } }
  return { status: res.status, isError: r.result?.isError, body }
}
const send = (slip: string | null, bytes: Uint8Array) => PUT(new NextRequest('http://localhost/api/live/upload', { method: 'PUT',
  headers: { ...(slip ? { 'x-upload-slip': slip } : {}), 'content-length': String(bytes.length) }, body: new Uint8Array(bytes) }))
const open = async (b: Uint8Array) => (await call('open_upload', { files: [{ sha: sha(b), size: b.length }] })).body.slips[0].slip as string
const live = (path: string) => GET(new NextRequest(`http://localhost/live/${path}`), { params: Promise.resolve({ path: path.split('/') }) })

describe('sending a file with an upload slip', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    files = new Map()
    setBackend({ name: 'memory',
      async read(k) { const b = files.get(k); return b ? { body: new Response(new Uint8Array(b)).body! } : null },
      async write(k, b) { files.set(k, b) } } satisfies ContentBackend)
  })

  it('carries a model to the live page and the kit, byte for byte', async () => {
    expect((await send(await open(glb), glb)).status).toBe(200)
    expect((await call('put_live_files', { ticket: 't1', files: [{ path: 'g/body.glb', sha: sha(glb) }] })).body.published[0].sha).toBe(sha(glb))
    expect((await call('put_kit_files', { files: [{ path: 'g/body.glb', sha: sha(glb) }] })).body.kept[0].sha).toBe(sha(glb))
    expect(sha(new Uint8Array(await (await live('g/body.glb')).arrayBuffer()))).toBe(sha(glb))
  })

  it('serves and lists nothing until a put tool publishes it', async () => {
    await send(await open(glb), glb)
    expect((await live('g/body.glb')).status).toBe(404)
    expect([...files.keys()]).toEqual([`staged/${sha(glb)}`])
  })

  it('refuses no slip, an altered slip, another key\'s slip and a slip that has run out', async () => {
    const slip = await open(glb), [payload, mac] = slip.split('.')
    const bigger = Buffer.from(JSON.stringify({ sha: sha(glb), size: 9, exp: Date.now() + 1e9 })).toString('base64url')
    for (const s of [null, '', 'x', `${payload}.${mac.slice(0, -2)}AA`, `${bigger}.${mac}`, `${slip}.x`, signSlip(sha(glb), glb.length, Date.now() - 16 * 60_000)])
      expect((await send(s, glb)).status).toBe(401)
    process.env.COUNCIL_MENU_TOKEN = 'another-key'
    expect(readSlip(slip)).toBeNull()
    expect(files.size).toBe(0)
  })

  it('takes only the bytes the slip names', async () => {
    const slip = await open(glb), other = new Uint8Array(glb); other[7] ^= 1
    expect((await send(slip, other)).status).toBe(400)
    expect((await send(slip, glb.slice(1))).status).toBe(400)
    expect(files.size).toBe(0)
  })

  it('gives no slip without a key, for a file over the limit, or for a sha that is not one', async () => {
    expect((await call('open_upload', { files: [{ sha: sha(glb), size: 9 }] }, 'wrong')).status).toBe(401)
    expect((await call('open_upload', { files: [{ sha: sha(glb), size: 3 * 1024 * 1024 + 1 }] })).isError).toBe(true)
    expect((await call('open_upload', { files: [{ sha: '../manifest.json', size: 9 }] })).isError).toBe(true)
  })

  it('leaves every publishing gate in place', async () => {
    await send(await open(glb), glb)
    expect((await call('put_live_files', { files: [{ path: 'g/body.glb', sha: sha(glb) }] })).isError).toBe(true) // no ticket
    expect((await call('put_live_files', { ticket: 't1', files: [{ path: 'g/never.glb', sha: 'a'.repeat(64) }] })).body.error).toMatch(/nothing was uploaded/)
    expect((await call('put_live_files', { ticket: 't1', files: [{ path: 'g/body.exe', sha: sha(glb) }] })).isError).toBe(true)
    const page = new TextEncoder().encode('<p>This is not a game, but a journey of transformation and optimization.</p>')
    await send(await open(page), page)
    const typed = await call('put_live_files', { ticket: 't1', files: [{ path: 'g/index.html', text: new TextDecoder().decode(page) }] })
    const sentUp = await call('put_live_files', { ticket: 't1', files: [{ path: 'g/index.html', sha: sha(page) }] })
    expect(typed.isError).toBe(true)
    expect(sentUp.body).toEqual(typed.body)
  })

  it('hands an old chat its slip from the put tools, with no open_upload', async () => {
    for (const [tool, extra, done] of [['put_kit_files', {}, 'kept'], ['put_live_files', { ticket: 't1' }, 'published']] as const) {
      const bytes = new Uint8Array(glb); bytes[0] = tool.length
      const put = { ...extra, files: [{ path: 'g/body.glb', sha: sha(bytes), size: bytes.length }, { path: 'g/copy.glb', sha: sha(bytes), size: bytes.length },
        { path: 'g/note.txt', text: 'Six bodies' }] }
      const first = await call(tool, put)
      expect(first.isError).toBe(true)
      expect(first.body).toMatchObject({ needsUpload: ['g/body.glb', 'g/copy.glb'], header: 'x-upload-slip' })
      expect(first.body.slips).toHaveLength(1)
      expect([...files.keys()].filter((k) => k.includes('manifest') && tool === 'put_kit_files')).toEqual([]) // nothing half published
      expect((await send(first.body.slips[0].slip, bytes)).status).toBe(200)
      expect((await call(tool, put)).body[done]).toHaveLength(3)
    }
  })

  it('says to add size when it is missing, and refuses one over the limit', async () => {
    expect((await call('put_kit_files', { files: [{ path: 'g/b.glb', sha: sha(glb) }] })).body.error).toMatch(/Send this call again with size/)
    expect((await call('put_kit_files', { files: [{ path: 'g/b.glb', sha: sha(glb), size: 4e6 }] })).body.error).toMatch(/over the 3145728-byte limit/)
  })

  describe('a page that loads a file by its exact sha', () => {
    const v = (n: number) => { const b = new Uint8Array(300).fill(n); return { base64: Buffer.from(b).toString('base64'), sha: sha(b) } }
    const page = (s: string) => `<script>const assets=[["../bodies/b.glb","${s}"]]</script>`
    const put = (ticket: string, ...f: Record<string, unknown>[]) => call('put_live_files', { ticket, files: f })
    const liveSha = async (path: string) => JSON.parse(new TextDecoder().decode(files.get('live/manifest.json')!)).files[path].sha

    it('refuses the file alone and takes the two together', async () => {
      await put('t1', { path: 'bodies/b.glb', base64: v(1).base64 }, { path: 'room/index.html', text: page(v(1).sha) })
      const alone = await put('t1', { path: 'bodies/b.glb', base64: v(2).base64 })
      expect(alone.isError).toBe(true)
      expect(alone.body.error).toContain('room/index.html loads bodies/b.glb')
      expect(alone.body.error).toContain(v(2).sha)
      expect(await liveSha('bodies/b.glb')).toBe(v(1).sha)
      const stillOld = await put('t1', { path: 'bodies/b.glb', base64: v(2).base64 }, { path: 'room/index.html', text: `${page(v(1).sha)}<!-- -->` })
      expect(stillOld.isError).toBe(true)
      expect((await put('t1', { path: 'bodies/b.glb', base64: v(2).base64 }, { path: 'room/index.html', text: page(v(2).sha) })).body.published).toHaveLength(2)
    })

    it('reads a page published before shas were kept, when it shares the ticket', async () => {
      await put('t1', { path: 'bodies/b.glb', base64: v(1).base64 }, { path: 'room/index.html', text: page(v(1).sha) })
      const m = JSON.parse(new TextDecoder().decode(files.get('live/manifest.json')!))
      delete m.files['room/index.html'].pins
      files.set('live/manifest.json', new TextEncoder().encode(JSON.stringify(m)))
      expect((await put('t1', { path: 'bodies/b.glb', base64: v(2).base64 })).body.error).toContain('room/index.html')
    })

    it('leaves a first publish, the same bytes, and a page that pins nothing alone, and keeps pins out of the list', async () => {
      expect((await put('t1', { path: 'bodies/b.glb', base64: v(1).base64 }, { path: 'room/index.html', text: '<p>A room</p>' })).isError).toBeFalsy()
      expect((await put('t1', { path: 'bodies/b.glb', base64: v(1).base64 })).isError).toBeFalsy()
      expect((await put('t1', { path: 'bodies/b.glb', base64: v(2).base64 })).isError).toBeFalsy()
      await put('t1', { path: 'room/index.html', text: page(v(2).sha) })
      expect(JSON.stringify((await call('list_live_files', { game: 'room' })).body)).not.toContain('pins')
    })
  })
})
