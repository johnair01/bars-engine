import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/board/foundry-images/route'
import { isBoardOwner } from '@/lib/board/owner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../content-store'
import { readFoundryAttachment } from '../foundry-attachments'
import { publishFoundryEvidence, verifiedReference } from '../foundry-images'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: vi.fn() }))
const rows = vi.hoisted(() => new Map<string, { data: unknown }>())
vi.mock('@/lib/db', () => ({
  db: {
    boardSave: {
      findFirst: async ({ where }: { where: { docId: string } }) => rows.get(where.docId) ?? null,
      create: async ({ data }: { data: { docId: string; data: unknown } }) => rows.set(data.docId, { data: data.data }),
    },
  },
}))

const fields = {
  researchId: 'study', title: 'Fixture', role: 'overview', source: 'Local test fixture',
  classification: 'pose test', strands: 'movement', milestones: 'trial', decisions: 'test-only',
}
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const fixture = () => sharp({ create: { width: 20, height: 20, channels: 3, background: 'white' } }).png().toBuffer()
/** A binary glTF with one JSON chunk: the smallest file the Foundry's model reader will accept. */
const glb = (document: unknown) => {
  const text = Buffer.from(JSON.stringify(document), 'utf8')
  const chunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
  const header = Buffer.alloc(12)
  header.writeUInt32LE(0x46546c67, 0) // glTF
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + chunk.length, 8)
  const chunkHeader = Buffer.alloc(8)
  chunkHeader.writeUInt32LE(chunk.length, 0)
  chunkHeader.writeUInt32LE(0x4e4f534a, 4) // JSON
  return Buffer.concat([header, chunkHeader, chunk])
}
const rigged = () => glb({
  asset: { version: '2.0', generator: 'test foundry' },
  accessors: [{ count: 300 }, { count: 900 }],
  meshes: [
    { primitives: [{ attributes: { POSITION: 0, JOINTS_0: 0 }, indices: 1 }] },
    { primitives: [{ attributes: { POSITION: 0 } }] },
  ],
  skins: [{ joints: [1, 2, 3, 4] }],
  materials: [{}],
  animations: [{ name: 'front_kick_01' }, { name: 'agree' }],
})

describe('Foundry publication', () => {
  const blobs = new Map<string, { bytes: Uint8Array; type: string }>()

  beforeEach(() => {
    vi.mocked(isBoardOwner).mockResolvedValue(false)
    rows.clear()
    blobs.clear()
    rows.set('study', { data: { kind: 'research', path: 'council/research/study.md', body: '# Study', status: 'draft' } })
    setBackend({
      name: 'memory',
      read: async key => {
        const blob = blobs.get(key)
        if (!blob) return null
        return { body: new ReadableStream({ start(controller) { controller.enqueue(blob.bytes); controller.close() } }), type: blob.type }
      },
      write: async (key, bytes, type) => { blobs.set(key, { bytes, type }) },
    })
  })

  afterEach(() => {
    setBackend(undefined)
    vi.unstubAllGlobals()
  })

  it('preserves and verifies original bytes, links details and deduplicates a retry', async () => {
    const png = await fixture()
    const expectedOriginalSha = hash(png)
    const overview = await publishFoundryEvidence(png, { ...fields, expectedOriginalSha })
    expect(overview.original).toEqual(overview.published)
    expect(overview.original.sha).toBe(expectedOriginalSha)
    expect(overview.transformations).toEqual([])
    expect(overview.verified).toBe(true)
    expect(overview.approval).toBe('unapproved')
    expect(blobs.has(`sha/${expectedOriginalSha}`)).toBe(false)
    expect((await verifiedReference(expectedOriginalSha))?.bytes.equals(png)).toBe(true)
    const detail = await publishFoundryEvidence(png, { ...fields, role: 'detail', overviewReferenceId: overview.referenceId })
    expect(detail.overviewReferenceId).toBe(overview.referenceId)
    expect(detail.overviewSha).toBe(overview.published.sha)
    expect(detail.referenceId).not.toBe(overview.referenceId)
    const retry = await publishFoundryEvidence(png, { ...fields, expectedOriginalSha })
    expect(retry).toMatchObject({ referenceId: overview.referenceId, duplicate: true, associationAlreadyStored: true })
    expect(rows.get('study')?.data).toMatchObject({ status: 'draft' })
    expect(blobs.size).toBe(1)
  })

  it('refuses mismatched hashes and invalid image bytes before storing anything', async () => {
    await expect(publishFoundryEvidence(await fixture(), { ...fields, expectedOriginalSha: 'a'.repeat(64) }))
      .rejects.toThrow('SHA-256 mismatch')
    await expect(publishFoundryEvidence(Buffer.from('not an image'), fields)).rejects.toThrow('invalid')
    expect(blobs.size).toBe(0)
    expect(rows.size).toBe(1)
  })

  it('keeps a baseline GLB whole, records its structure and links a refinement to it', async () => {
    const model = rigged()
    const expectedOriginalSha = hash(model)
    const baseline = await publishFoundryEvidence(model, {
      ...fields, role: 'reference', approval: 'approved', baseline: 'true', expectedOriginalSha,
    })
    expect(baseline.recordType).toBe('model-reference')
    expect(baseline.approval).toBe('approved')
    expect(baseline.baseline).toBe(true)
    expect(baseline.referenceId.startsWith('foundry-model-')).toBe(true)
    expect(baseline.original).toEqual(baseline.published)
    expect(baseline.transformations).toEqual([])
    // Both meshes draw: the skinned primitive's 900 indices / 3 = 300 triangles, and the second mesh's 300 vertices,
    // drawn without indices, are 300 / 3 = 100 more. A primitive's triangles come from its indices when it has them.
    expect(baseline.model).toEqual({
      version: 2, byteLength: model.length, generator: 'test foundry', meshes: 2, skinnedMeshes: 1,
      joints: 4, triangles: 400, materials: 1, animations: ['front_kick_01', 'agree'],
    })
    expect((await verifiedReference(expectedOriginalSha))?.bytes.equals(model)).toBe(true)

    const refined = await publishFoundryEvidence(glb({ asset: { version: '2.0', generator: 'refined' } }), {
      ...fields, role: 'reference', approval: 'candidate', derivedFrom: baseline.original.sha,
    })
    expect(refined.baseline).toBe(false)
    expect(refined.derivedFrom).toEqual({ sha: baseline.original.sha, type: 'model/gltf-binary' })
    expect(refined.referenceId).not.toBe(baseline.referenceId)

    const again = await publishFoundryEvidence(model, {
      ...fields, role: 'reference', approval: 'approved', baseline: 'true', expectedOriginalSha,
    })
    expect(again).toMatchObject({ referenceId: baseline.referenceId, duplicate: true })
    expect(blobs.size).toBe(2)
  })

  it('refuses a broken GLB, a model with an image role and a baseline that names a refinement', async () => {
    const model = rigged()
    const lying = Buffer.from(model)
    lying.writeUInt32LE(model.length + 4, 8)
    await expect(publishFoundryEvidence(lying, { ...fields, role: 'reference' })).rejects.toThrow('declares a length')
    await expect(publishFoundryEvidence(rigged(), { ...fields, role: 'overview' })).rejects.toThrow('as a reference')
    await expect(publishFoundryEvidence(rigged(), {
      ...fields, role: 'reference', baseline: 'true', derivedFrom: 'b'.repeat(64),
    })).rejects.toThrow('A baseline is the original')
    await expect(publishFoundryEvidence(rigged(), { ...fields, role: 'reference', derivedFrom: 'b'.repeat(64) }))
      .rejects.toThrow('is not in the store')
    expect(blobs.size).toBe(0)
  })

  it('reads a GLB back when the blob host reports a generic type', async () => {
    const bytes = rigged()
    const sha = hash(bytes)
    blobs.set('refs/' + sha, { bytes, type: 'application/octet-stream' })
    const got = await verifiedReference(sha)
    expect(got?.type).toBe('model/gltf-binary')
    expect(got?.bytes.equals(bytes)).toBe(true)
  })

  it('optimizes an oversized PNG while verifying the exact original separately', async () => {
    const bytes = Buffer.alloc(1024 * 1024 * 3)
    const tile = Buffer.alloc(256 * 3)
    for (let i = 0; i < tile.length; i++) tile[i] = (i * 17) % 251
    for (let i = 0; i < bytes.length; i++) bytes[i] = tile[i % tile.length]
    const png = await sharp(bytes, { raw: { width: 1024, height: 1024, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer()
    const receipt = await publishFoundryEvidence(png, fields)
    expect(receipt.original.sha).toBe(hash(png))
    expect(receipt.published).toMatchObject({ type: 'image/webp' })
    expect(receipt.published.size).toBeLessThan(3 * 1024 * 1024)
    expect(receipt.transformations[0]?.operation).toBe('webp-lossless')
    expect((await verifiedReference(receipt.original.sha))?.bytes.equals(png)).toBe(true)
  })

  it('requires the board owner and a same-origin upload, then serves exact bytes privately', async () => {
    const png = await fixture()
    const url = 'https://board.example/api/board/foundry-images'
    const request = (site: string) => {
      const form = new FormData()
      for (const [name, value] of Object.entries(fields)) form.set(name, value)
      form.set('image', new File([new Uint8Array(png)], 'fixture.png', { type: 'image/png' }))
      return new NextRequest(url, { method: 'POST', headers: { 'sec-fetch-site': site }, body: form })
    }

    expect((await POST(request('same-origin'))).status).toBe(401)
    vi.mocked(isBoardOwner).mockResolvedValue(true)
    expect((await POST(request('cross-site'))).status).toBe(403)
    const uploaded = await POST(request('same-origin'))
    expect(uploaded.status).toBe(200)
    const receipt = await uploaded.json()
    const download = new NextRequest(`${url}?sha=${receipt.original.sha}`)
    const response = await GET(download)
    expect(response.headers.get('cache-control')).toContain('private')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png)
    vi.mocked(isBoardOwner).mockResolvedValue(false)
    expect((await GET(download)).status).toBe(401)
  })

  it('ingests a GLB through the evidence field and serves the exact bytes as a download', async () => {
    const model = rigged()
    vi.mocked(isBoardOwner).mockResolvedValue(true)
    const url = 'https://board.example/api/board/foundry-images'
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) form.set(name, value)
    form.set('role', 'reference')
    form.set('evidence', new File([new Uint8Array(model)], 'vesper.glb', { type: 'model/gltf-binary' }))
    const uploaded = await POST(new NextRequest(url, {
      method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, body: form,
    }))
    expect(uploaded.status).toBe(200)
    const receipt = await uploaded.json()
    expect(receipt.recordType).toBe('model-reference')
    expect(receipt.model.joints).toBe(4)
    const download = await GET(new NextRequest(`${url}?sha=${receipt.original.sha}`))
    expect(download.headers.get('content-disposition')).toContain('.glb')
    expect(Buffer.from(await download.arrayBuffer())).toEqual(model)
  })

  it('accepts the host file shape and rejects unrelated URLs before fetching', async () => {
    const png = await fixture()
    const fetchFile = vi.fn(async () => new Response(new Uint8Array(png)))
    vi.stubGlobal('fetch', fetchFile)
    await expect(readFoundryAttachment({ file_id: 'file-1', download_url: 'https://example.com/image.png' })).rejects.toThrow('OpenAI file host')
    expect(fetchFile).not.toHaveBeenCalled()
    const file = await readFoundryAttachment({ file_id: 'file-1', download_url: 'https://files.oaiusercontent.com/image.png' })
    expect(file).toEqual({ bytes: png, fileId: 'file-1' })
    expect(fetchFile).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ redirect: 'error' }))
  })
})
