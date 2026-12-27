import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/board/foundry-files/route'
import { isBoardOwner } from '@/lib/board/owner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../content-store'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: vi.fn() }))
vi.mock('@/lib/work/lanes', () => ({ councilCaller: (req: Request) => req.headers.get('authorization') === 'Bearer t' }))
const rows = vi.hoisted(() => new Map<string, { data: unknown }>())
vi.mock('@/lib/db', () => ({
  db: {
    boardSave: {
      findFirst: async ({ where }: { where: { docId: string } }) => rows.get(where.docId) ?? null,
      create: async ({ data }: { data: { docId: string; data: unknown } }) => rows.set(data.docId, { data: data.data }),
    },
  },
}))

const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')
const url = 'https://board.example/api/board/foundry-files'
const auth = { authorization: 'Bearer t' }

describe('Foundry big files', () => {
  const blobs = new Map<string, { bytes: Uint8Array; type: string }>()
  beforeEach(() => {
    vi.mocked(isBoardOwner).mockResolvedValue(false)
    rows.clear(); blobs.clear()
    rows.set('study', { data: { kind: 'research', path: 'council/research/study.md', body: '# Study', status: 'draft' } })
    setBackend({
      name: 'memory',
      read: async key => {
        const blob = blobs.get(key)
        return blob ? { body: new ReadableStream({ start(c) { c.enqueue(blob.bytes); c.close() } }), type: blob.type } : null
      },
      write: async (key, bytes, type) => { blobs.set(key, { bytes, type }) },
    })
  })
  afterEach(() => setBackend(undefined))

  const chunk = (bytes: Buffer, extra = '', headers: Record<string, string> = auth) =>
    POST(new NextRequest(`${url}?chunk=1${extra}`, { method: 'POST', headers, body: new Uint8Array(bytes) }))
  const finalize = (body: object) =>
    POST(new NextRequest(`${url}?finalize=1`, { method: 'POST', headers: auth, body: JSON.stringify(body) }))

  it('deposits a multi-chunk file, records it, and reads every byte back', async () => {
    const a = Buffer.alloc(3 * 1024 * 1024, 1), b = Buffer.alloc(1024 * 1024, 2)
    const whole = Buffer.concat([a, b])
    expect(await (await chunk(a, `&sha=${hash(a)}`)).json()).toMatchObject({ sha: hash(a), duplicate: false })
    expect(await (await chunk(a)).json()).toMatchObject({ duplicate: true })
    await chunk(b)
    const meta = { researchId: 'study', title: 'Evidence', source: 'test', name: 'e.zip', type: 'application/zip',
      classification: 'evidence', sha: hash(whole), chunks: [hash(a), hash(b)] }
    const receipt = await (await finalize(meta)).json()
    expect(receipt).toMatchObject({ verified: true, file: { size: whole.length, type: 'application/zip' } })
    expect(await (await finalize(meta)).json()).toMatchObject({ fileId: receipt.fileId, associationAlreadyStored: true })
    const got = await GET(new NextRequest(`${url}?file=${receipt.fileId}`, { headers: auth }))
    expect((await got.json()).chunks).toHaveLength(2)
    const part1 = await GET(new NextRequest(`${url}?file=${receipt.fileId}&part=1`, { headers: auth }))
    expect(Buffer.from(await part1.arrayBuffer())).toEqual(b)
    expect((await GET(new NextRequest(`${url}?file=${receipt.fileId}&part=2`, { headers: auth }))).status).toBe(400)
  }, 30000)

  it('refuses strangers, bad hashes, missing chunks and unknown research', async () => {
    const a = Buffer.from('abc')
    expect((await chunk(a, '', {})).status).toBe(401)
    expect((await chunk(a, `&sha=${'0'.repeat(64)}`)).status).toBe(400)
    const meta = { researchId: 'study', title: 't', source: 's', name: 'n.zip', type: 'application/zip', classification: 'c' }
    expect((await finalize({ ...meta, sha: hash(a), chunks: [hash(a)] })).status).toBe(400)
    await chunk(a)
    expect((await finalize({ ...meta, sha: '1'.repeat(64), chunks: [hash(a)] })).status).toBe(400)
    expect((await finalize({ ...meta, researchId: 'nope', sha: hash(a), chunks: [hash(a)] })).status).toBe(400)
    expect((await GET(new NextRequest(`${url}?file=foundry-file-x`, { headers: auth }))).status).toBe(404)
    expect([...rows.keys()]).toEqual(['study'])
  })
})
