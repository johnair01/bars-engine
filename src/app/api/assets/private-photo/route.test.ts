import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { beforeEach, expect, it, vi } from 'vitest'
import { GET, POST } from './route'
import { backend, setBackend } from '@/lib/board/content-store'

const f = vi.hoisted(() => ({
  grant: vi.fn(), auth: vi.fn(), bar: vi.fn(), find: vi.fn(), save: vi.fn(),
}))
vi.mock('@/lib/live/satchel-permission', () => ({ grantedPhotoOwner: f.grant }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: f.auth }))
vi.mock('@/lib/db', () => ({ db: {
  customBar: { findFirst: f.bar }, asset: { findFirst: f.find, upsert: f.save },
} }))
const origin = 'https://example.test'
const url = origin + '/api/assets/private-photo?barId=weed&side=front'
let jpeg: Buffer
const submit = (body = jpeg, from = origin) => POST(new Request(url, {
  method: 'POST', body: new Uint8Array(body), headers: { origin: from, 'Content-Length': String(body.length) },
}))
beforeEach(async () => {
  vi.resetAllMocks()
  jpeg = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'blue' } }).jpeg().toBuffer()
  const objects = new Map<string, Uint8Array>()
  setBackend({
    name: 'fixture',
    async write(key, bytes) { objects.set(key, bytes) },
    async read(key) {
      const bytes = objects.get(key)
      return bytes ? { body: new Response(new Uint8Array(bytes)).body! } : null
    },
  })
  f.auth.mockResolvedValue({ id: 'owner' })
  f.bar.mockImplementation(({ where }) =>
    where.id === 'weed' && where.creatorId === 'owner' && where.visibility === 'private' ? { id: 'weed' } : null)
  const assets = new Map()
  f.save.mockImplementation(({ where, create }) => {
    if (!assets.has(where.id)) assets.set(where.id, create)
    return assets.get(where.id)
  })
  f.find.mockImplementation(({ where }) => where.ownerId === 'owner' && where.customBar.creatorId === 'owner'
    && where.type === 'bar_attachment' && where.url === assets.get(where.id)?.url ? assets.get(where.id) : null)
})

it('preserves the exact native bytes through reload and stable retry', async () => {
  const receipt = await (await submit()).json()
  expect(receipt.sha).toBe(createHash('sha256').update(jpeg).digest('hex'))
  expect(receipt.url).toMatch(/^\/api\/assets\/private-photo\?id=photo-[0-9a-f]{64}$/)
  expect(await (await submit()).json()).toEqual(receipt)
  expect(f.save.mock.calls[0][0]).toMatchObject({ where: { id: receipt.id }, create: {
    id: receipt.id, ownerId: 'owner', customBarId: 'weed', type: 'bar_attachment', side: 'front', mimeType: 'image/jpeg',
  } })
  const readback = await GET(new Request(origin + receipt.url))
  expect(readback.headers.get('cache-control')).toContain('no-store')
  expect(Buffer.from(await readback.arrayBuffer())).toEqual(jpeg)
})

it('denies a copied photo URL and write to strangers and guests', async () => {
  const { url } = await (await submit()).json()
  f.auth.mockResolvedValue({ id: 'foreign' })
  expect((await GET(new Request(origin + url))).status).toBe(404)
  expect((await submit()).status).toBe(404)
  f.auth.mockResolvedValue(null)
  expect((await GET(new Request(origin + url))).status).toBe(401)
  expect((await submit()).status).toBe(401)
  expect(f.save).toHaveBeenCalledTimes(1)
})

it('refuses cross-site, malformed and oversized inputs', async () => {
  expect((await submit(jpeg, 'https://foreign.test')).status).toBe(403)
  expect((await submit(Buffer.from('junk'))).status).toBe(415)
  expect((await submit(Buffer.alloc(4 * 1024 * 1024 + 1))).status).toBe(413)
  expect(f.save).not.toHaveBeenCalled()
})

it('fails closed on storage failure or mismatch before and after attachment', async () => {
  const { url } = await (await submit()).json()
  vi.spyOn(backend()!, 'read').mockResolvedValue({ body: new Response('wrong bytes').body! })
  expect((await GET(new Request(origin + url))).status).toBe(503)
  expect((await submit()).status).toBe(503)
  setBackend(null)
  expect((await submit()).status).toBe(503)
  expect(f.save).toHaveBeenCalledTimes(1)
})

it('reads the same exact bytes only while the named recipient has a live private photo grant', async () => {
  const receipt = await (await submit()).json()
  f.auth.mockResolvedValue({id: 'recipient'})
  f.grant.mockResolvedValueOnce('owner').mockResolvedValue(null)
  const read = await GET(new Request(origin + receipt.url))
  expect(f.grant).toHaveBeenCalledWith('recipient', receipt.id)
  expect(read.headers.get('cache-control')).toContain('no-store')
  expect(Buffer.from(await read.arrayBuffer())).toEqual(jpeg)
  expect((await GET(new Request(origin + receipt.url))).status).toBe(404)
  expect((await submit()).status).toBe(404)
  expect(f.save).toHaveBeenCalledTimes(1)
})
