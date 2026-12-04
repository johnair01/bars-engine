import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../content-store'
import { storeFoundryChunk } from '../foundry-files'
import { ingestArtifactManifest, readArtifactBytes, readArtifactManifest, registerManifestReferences } from '../foundry-artifact-bridge'

vi.mock('server-only', () => ({}))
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

describe('Foundry artifact bridge (VRP-001B)', () => {
  const blobs = new Map<string, { bytes: Uint8Array; type: string }>()
  beforeEach(() => {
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

  const png = (n: number) => sharp({ create: { width: 8 + n, height: 8, channels: 3, background: { r: n * 40, g: 10, b: 90 } } }).png().toBuffer()
  const deposit = async (bytes: Buffer, partSize = 1024) => {
    const parts: string[] = []
    for (let i = 0; i < bytes.length; i += partSize) parts.push((await storeFoundryChunk(bytes.subarray(i, i + partSize))).sha)
    return { sha: hash(bytes), size: bytes.length, parts }
  }

  it('ingests five originals plus a derivative, verifies each, and retries idempotently', async () => {
    const files = await Promise.all([1, 2, 3, 4, 5].map(png))
    const artifacts = []
    for (const [i, f] of files.entries()) artifacts.push({ name: `mp-${i}.png`, type: 'image/png', ...(await deposit(f, 200)) })
    const thumb = await sharp(files[0]).resize(4).webp().toBuffer()
    artifacts.push({ name: 'mp-0-thumb.webp', type: 'image/webp', derivativeOf: 'mp-0.png', ...(await deposit(thumb)) })
    const input = { researchId: 'study', title: 'Mountain Passage', artifacts }
    const first = await ingestArtifactManifest('council', input)
    expect(first).toMatchObject({ verified: true, duplicate: false })
    expect(first.artifacts.filter(a => a.role === 'original')).toHaveLength(5)
    expect(first.artifacts[5]).toMatchObject({ role: 'derivative', derivativeOf: 'mp-0.png' })
    const again = await ingestArtifactManifest('council', input)
    expect(again.manifestId).toBe(first.manifestId)
    expect(again.duplicate).toBe(true)
    const back = await readArtifactBytes('council', first.manifestId, 'mp-2.png')
    expect(hash(back!.bytes)).toBe(artifacts[2].sha)
  })

  it('refuses a wrong whole hash, wrong size, wrong part order and a missing part', async () => {
    const a = Buffer.alloc(3000, 7)
    const d = await deposit(a)
    const base = { researchId: 'study', title: 't' }
    const art = { name: 'a.bin', type: 'application/octet-stream', ...d }
    await expect(ingestArtifactManifest('council', { ...base, artifacts: [{ ...art, sha: '0'.repeat(64) }] })).rejects.toThrow(/whole-file/)
    await expect(ingestArtifactManifest('council', { ...base, artifacts: [{ ...art, size: 1 }] })).rejects.toThrow(/size/)
    const mixed = Buffer.concat([Buffer.alloc(1024, 1), Buffer.alloc(1024, 2)])
    const m = await deposit(mixed)
    await expect(ingestArtifactManifest('council', { ...base, artifacts: [{ ...art, ...m, parts: [...m.parts].reverse() }] })).rejects.toThrow(/whole-file/)
    await expect(ingestArtifactManifest('council', { ...base, artifacts: [{ ...art, parts: ['f'.repeat(64)] }] })).rejects.toThrow(/not been deposited/)
  })

  it('rejects a bad derivative and a bad tenant', async () => {
    const d = await deposit(Buffer.alloc(10, 1))
    const art = { name: 'a.bin', type: 'application/octet-stream', ...d }
    const base = { researchId: 'study', title: 't' }
    await expect(ingestArtifactManifest('council', { ...base, artifacts: [art, { ...art, name: 'b.bin', derivativeOf: 'a.bin' }] })).rejects.toThrow(/hash differently/)
    await expect(ingestArtifactManifest('council', { ...base, artifacts: [{ ...art, derivativeOf: 'nope' }] })).rejects.toThrow(/derivativeOf/)
    await expect(ingestArtifactManifest('Bad Tenant', { ...base, artifacts: [art] })).rejects.toThrow(/tenant/i)
  })

  it('keeps one tenant out of another tenant manifest', async () => {
    const d = await deposit(Buffer.alloc(10, 3))
    const input = { researchId: 'study', title: 't', artifacts: [{ name: 'a.bin', type: 'application/octet-stream', ...d }] }
    const mine = await ingestArtifactManifest('council', input)
    const theirs = await ingestArtifactManifest('owner', input)
    expect(theirs.manifestId).not.toBe(mine.manifestId)
    expect(await readArtifactManifest('owner', mine.manifestId)).toBeNull()
    expect(await readArtifactBytes('owner', mine.manifestId, 'a.bin')).toBeNull()
    expect(await readArtifactManifest('council', mine.manifestId)).not.toBeNull()
  })

  it('registers original images privately, unapproved by default, and skips the rest', async () => {
    const img = await png(2)
    const zip = Buffer.alloc(20, 9)
    const m = await ingestArtifactManifest('council', { researchId: 'study', title: 'Passage', artifacts: [
      { name: 'one.png', type: 'image/png', ...(await deposit(img, 100)) },
      { name: 'pack.zip', type: 'application/zip', ...(await deposit(zip)) },
    ] })
    const dry = await registerManifestReferences('council', m.manifestId, { classification: 'environment' })
    expect(dry.results.map(r => r.status)).toEqual(['resolved', 'skipped'])
    const live = await registerManifestReferences('council', m.manifestId, { classification: 'environment' }, false)
    expect(live.results[0].status).toBe('registered')
    expect(JSON.stringify(live.results[0].receipt)).toMatch(/unapproved/)
    await expect(registerManifestReferences('owner', m.manifestId, { classification: 'x' })).rejects.toThrow(/tenant/)
    await expect(registerManifestReferences('council', m.manifestId, { classification: 'x', approval: 'approved' })).rejects.toThrow(/decisions/)
  })
})
