import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { createHash, randomBytes } from 'node:crypto'
import sharp from 'sharp'

// ChatGPT, 2026-12-08: "Council requires a visual-reference ID, whereas this asset is registered as a generic Foundry
// file." Approved concept PNGs deposited through foundry_file_* could not be seen by any lane. These tests pin the fix:
// one ID, whatever kind, answers the picture.

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: { workTicket: {}, workLane: { findMany: async () => [] } } }))

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
const docs = new Map<string, Record<string, unknown>>()
vi.mock('@/lib/board/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/store')>()),
  latestDoc: async (_b: string, c: string, id: string) => docs.get(`${c}/${id}`) ?? null,
}))

import { POST } from '../route'

const KEY = 'test-council-key'
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

type Content = { type: string; text?: string; data?: string; mimeType?: string }
type Rpc = { result?: { content?: Content[]; isError?: boolean } }

let files: Map<string, Uint8Array>
function memory(): ContentBackend {
  files = new Map()
  return {
    name: 'memory',
    async read(key) {
      const b = files.get(key)
      // The blob host hands back a generic type for foundry chunks; the bytes must name the picture.
      return b ? { body: new Response(new Uint8Array(b)).body!, type: 'application/octet-stream' } : null
    },
    async write(key, bytes) { files.set(key, bytes) },
  }
}

async function call(name: string, args: Record<string, unknown>): Promise<Rpc> {
  const req = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  return (await (await POST(req)).json()) as Rpc
}

function depositFile(id: string, bytes: Buffer, name: string, parts = 1) {
  const step = Math.ceil(bytes.length / parts)
  const chunks = Array.from({ length: parts }, (_, i) => bytes.subarray(i * step, (i + 1) * step))
  for (const c of chunks) files.set(`refs/${sha(c)}`, c)
  docs.set(`records/${id}`, {
    kind: 'research', recordType: 'foundry-file', researchId: 'study-1', title: name, name,
    body: 'Google Drive 1ukMcmmjNl0_e2ikdjejJbCvrTZz7LWME, original export',
    file: { sha: sha(bytes), size: bytes.length, type: 'application/octet-stream' },
    chunks: chunks.map(c => ({ sha: sha(c), size: c.length })),
  })
}

describe('one picture ID works for every lane', () => {
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = KEY
    setBackend(memory())
    docs.clear()
  })

  it('answers a generic foundry-file picture by its ID, in any of the forms lanes already send', async () => {
    const id = 'foundry-file-bark'
    depositFile(id, PNG, 'forest-bark.png')
    const image = [
      { type: 'image', data: PNG.toString('base64'), mimeType: 'image/png' },
      { type: 'text', text: expect.stringContaining(`Picture receipt: sha256 ${sha(PNG)}, ${PNG.length} bytes, image/png.`) },
    ]
    expect((await call('read_picture', { id })).result?.content).toEqual(image)
    // The exact call ChatGPT made: private-reference, the file ID as docId, the corrected hash.
    expect((await call('read_picture', { namespace: 'private-reference', docId: id, sha: sha(PNG) })).result?.content).toEqual(image)
    // A hash the record does not name is still refused.
    const wrong = await call('read_picture', { namespace: 'private-reference', docId: id, sha: 'a'.repeat(64) })
    expect(wrong.result?.isError).toBe(true)
    // A bare hash never opens the private namespace.
    expect((await call('read_picture', { namespace: 'private-reference', sha: sha(PNG) })).result?.isError).toBe(true)
  })

  it('rebuilds a picture split over chunks and checks the whole-file hash', async () => {
    const id = 'foundry-file-split'
    const big = Buffer.concat([PNG, randomBytes(4000)])
    depositFile(id, big, 'sheet.png', 3)
    const got = await call('read_picture', { id })
    expect(got.result?.isError).toBe(false)
    expect(got.result?.content?.[0]?.data).toBe(big.toString('base64'))
    files.delete(`refs/${sha(big.subarray(0, Math.ceil(big.length / 3)))}`)
    expect((await call('read_picture', { id })).result?.isError).toBe(true)
  })

  it('shows a picture over the 3 MB limit as a smaller WebP view that names the original', async () => {
    const id = 'foundry-file-large'
    const noise = await sharp(randomBytes(1100 * 1100 * 3), { raw: { width: 1100, height: 1100, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer()
    expect(noise.length).toBeGreaterThan(3 * 1024 * 1024)
    depositFile(id, noise, 'collage.png', 2)
    const got = await call('read_picture', { id })
    expect(got.result?.isError).toBe(false)
    expect(got.result?.content?.[0]?.text).toContain(sha(noise))
    expect(got.result?.content?.[1]).toMatchObject({ type: 'image', mimeType: 'image/webp' })
  })

  it('says what any ID names and the one call that reads it', async () => {
    depositFile('foundry-file-bark', PNG, 'forest-bark.png')
    const ref = JSON.parse((await call('resolve_reference', { id: 'foundry-file-bark' })).result!.content![0].text!)
    expect(ref).toMatchObject({
      kind: 'foundry-file', image: true, sha: sha(PNG),
      read: { tool: 'read_picture', args: { id: 'foundry-file-bark' } },
      links: { drive: 'https://drive.google.com/file/d/1ukMcmmjNl0_e2ikdjejJbCvrTZz7LWME/view' },
    })
    docs.set('records/foundry-file-zip', { recordType: 'foundry-file', name: 'bundle.zip', file: { sha: 'b'.repeat(64), size: 9, type: 'application/zip' }, chunks: [] })
    const zip = JSON.parse((await call('resolve_reference', { id: 'foundry-file-zip' })).result!.content![0].text!)
    expect(zip).toMatchObject({ image: false, read: { tool: 'foundry_file_read' } })
    expect((await call('read_picture', { id: 'foundry-file-zip' })).result?.content?.[0]?.text).toContain('foundry_file_read')
    expect((await call('resolve_reference', { id: 'foundry-file-missing' })).result?.isError).toBe(true)
  })

  it('still answers a visual reference by its ID alone, and refuses a model', async () => {
    files.set(`refs/${sha(PNG)}`, PNG)
    docs.set('records/foundry-image-x', { recordType: 'visual-reference', original: { sha: sha(PNG) }, published: { sha: sha(PNG) } })
    expect((await call('read_picture', { id: 'foundry-image-x' })).result?.content?.[0]).toMatchObject({ type: 'image', mimeType: 'image/png' })
    docs.set('records/foundry-model-x', { recordType: 'model-reference', original: { sha: sha(PNG) } })
    expect((await call('read_picture', { id: 'foundry-model-x' })).result?.content?.[0]?.text).toContain('read_research_model')
  })
})
