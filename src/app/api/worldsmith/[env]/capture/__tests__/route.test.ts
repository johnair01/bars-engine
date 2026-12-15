import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mem = vi.hoisted(() => ({ objects: new Map<string, { bytes: Uint8Array; type: string }>(), index: null as Uint8Array | null }))
vi.mock('@/lib/board/content-store', () => ({
  allowedPath: () => true,
  setEntries: vi.fn(),
  storeRefObject: vi.fn(),
  storeObject: async (sha: string, bytes: Uint8Array, type: string) => { mem.objects.set(sha, { bytes, type }) },
  readObject: async (sha: string) => { const o = mem.objects.get(sha); return o ? { body: new Blob([o.bytes as BlobPart]), type: o.type } : null },
  backend: () => ({
    read: async () => mem.index ? { body: new Blob([mem.index as BlobPart]) } : null,
    write: async (_k: string, b: Uint8Array) => { mem.index = b },
  }),
}))

const sess = vi.hoisted(() => ({ player: null as unknown }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => sess.player }))

import { OPTIONS, POST } from '../route'
import { signWorldsmithKey } from '@/lib/worldsmith/token'
import { readPictureBytes, sha256Of } from '@/lib/board/picture-store'

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0x86, 0, 0, 3, 0x4c]), Buffer.from('worldsmith-frame')])
const uri = (b: Buffer, t = 'image/png') => `data:${t};base64,${b.toString('base64')}`
const req = (body: unknown, token: string | null) => ({ headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}), json: async () => body }) as never
const ctx = (env = 'steven-architecture-workshop-003') => ({ params: Promise.resolve({ env }) })

describe('POST /api/worldsmith/[env]/capture', () => {
  let key: string
  beforeEach(() => {
    mem.objects.clear(); mem.index = null
    process.env.COUNCIL_MENU_TOKEN = 'a-long-enough-test-secret'
    key = signWorldsmithKey('admin-1')
    sess.player = null
  })

  it('answers the preflight', async () => { expect((await OPTIONS()).status).toBe(204) })
  it('refuses no key, and a Council token is not a key', async () => {
    expect((await POST(req({ data: uri(png) }, null), ctx())).status).toBe(401)
    expect((await POST(req({ data: uri(png) }, 'a-long-enough-test-secret'), ctx())).status).toBe(401)
    expect(mem.objects.size).toBe(0)
  })
  it('publishes the same PNG twice to the same sha, and read_picture bytes come back', async () => {
    const a = await (await POST(req({ data: uri(png), sha: sha256Of(png) }, key), ctx())).json()
    const b = await (await POST(req({ data: uri(png) }, key), ctx())).json()
    expect(a.ok && b.ok).toBe(true)
    expect(a.sha).toBe(sha256Of(png)); expect(b.sha).toBe(a.sha); expect(a.url).toContain(`/sha/${a.sha}.png`)
    expect(mem.objects.size).toBe(1)
    const got = await readPictureBytes(a.sha)
    expect(Buffer.from(got!.bytes).equals(png)).toBe(true)
  })
  it('refuses a wrong sha, a non-PNG, bytes that are not a PNG, an oversize body and a bad env', async () => {
    expect((await POST(req({ data: uri(png), sha: 'f'.repeat(64) }, key), ctx())).status).toBe(422)
    expect((await POST(req({ data: uri(png, 'image/jpeg') }, key), ctx())).status).toBe(415)
    expect((await POST(req({ data: uri(Buffer.from('not a png')) }, key), ctx())).status).toBe(415)
    expect((await POST(req({ data: uri(Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024)])) }, key), ctx())).status).toBe(413)
    expect((await POST(req({ data: uri(png) }, key), ctx('../x'))).status).toBe(400)
    expect((await POST(req({}, key), ctx())).status).toBe(400)
    expect(mem.objects.size).toBe(0)
  })
  it('takes a signed-in admin session with no key, and refuses a non-admin session', async () => {
    sess.player = { id: 'p1', roles: [{ role: { key: 'player' } }] }
    expect((await POST(req({ data: uri(png) }, null), ctx())).status).toBe(401)
    sess.player = { id: 'p1', roles: [{ role: { key: 'admin' } }] }
    const meta = { cameraId: 'V-07', mode: 'surface', width: 390, height: 844, pngSHA256: sha256Of(png), sourceRevision: '203c52f2' }
    const r = await (await POST(req({ data: uri(png), meta }, null), ctx())).json()
    expect(r.ok).toBe(true)
    expect(r.meta).toMatchObject({ cameraId: 'V-07', mode: 'surface', width: 390, height: 844, pngSHA256: r.sha })
  })
  it('refuses meta whose size or PNG sha disagrees with the bytes', async () => {
    expect((await POST(req({ data: uri(png), meta: { width: 100, height: 100 } }, key), ctx())).status).toBe(422)
    expect((await POST(req({ data: uri(png), meta: { pngSHA256: 'f'.repeat(64) } }, key), ctx())).status).toBe(422)
    expect(mem.objects.size).toBe(0)
  })
})
