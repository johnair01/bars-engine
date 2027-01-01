import { createHash, generateKeyPairSync, sign as signBytes, type KeyObject } from 'node:crypto'
import sharp from 'sharp'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { readGlbGeometry } from '../foundry-models'
import { setBackend } from '../content-store'
import { storeFoundryChunk } from '../foundry-files'
import { grantPayload, type ArtifactGrant } from '../foundry-artifact-authority'
import {
  ingestArtifactManifest, manifestDigest, readArtifactBytes, readArtifactManifest, registerManifestReferences,
} from '../foundry-artifact-bridge'

vi.mock('server-only', () => ({}))
const rows = vi.hoisted(() => new Map<string, { data: unknown }>())
vi.mock('@/lib/db', () => ({
  db: {
    boardSave: {
      findFirst: async ({ where }: { where: { docId: string } }) => rows.get(where.docId) ?? null,
      create: async ({ data }: { data: { docId: string; data: unknown } }) => rows.set(data.docId, { data: data.data }),
    },
    // The reference inventory the bridge reads before it writes an association.
    $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      const [researchId, limit, offset] = values as [string, number, number]
      return [...rows.entries()]
        .filter(([, row]) => {
          const data = row.data as Record<string, unknown>
          return (data.recordType === 'visual-reference' || data.recordType === 'model-reference') && data.researchId === researchId
        })
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(offset, offset + limit)
        .map(([id, row]) => ({ id, data: row.data }))
    },
  },
}))
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')

let privateKey: KeyObject
let publicPem: string
let grantSeq = 0

describe('Foundry artifact bridge (VRP-001B)', () => {
  const blobs = new Map<string, { bytes: Uint8Array; type: string }>()
  beforeAll(() => {
    const pair = generateKeyPairSync('ed25519')
    privateKey = pair.privateKey
    publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  })
  beforeEach(() => {
    // The signed fixture windows below are fixed. Freeze Date only, not the real grant verifier
    // or async timers, so the expired / future / revoked controls remain meaningful every year.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-01T00:00:00.000Z'))
    rows.clear(); blobs.clear(); grantSeq = 0
    process.env.FOUNDRY_GRANT_ISSUER = 'council-owner'
    process.env.FOUNDRY_GRANT_PUBLIC_KEY = publicPem
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'council-board'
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
  afterEach(() => {
    setBackend(undefined)
    vi.useRealTimers()
  })

  const issueGrant = (overrides: Partial<ArtifactGrant> = {}) => {
    grantSeq += 1
    const grant: ArtifactGrant = {
      grantId: `artifact-grant-bridge-${String(grantSeq).padStart(4, '0')}`,
      principal: 'worker-ash', issuer: 'council-owner', audience: 'council-board',
      actions: ['deposit', 'associate', 'retrieve'], researchId: 'study', manifestSha: null,
      notBefore: '2026-01-01T00:00:00.000Z', expiresAt: '2027-01-01T00:00:00.000Z', revokedAt: null,
      ...overrides,
    }
    const signature = signBytes(null, grantPayload(grant), privateKey).toString('base64')
    rows.set(grant.grantId, { data: { kind: 'ledger', recordType: 'artifact-grant', grantId: grant.grantId, grant, signature,
      path: `council/ledger/${grant.grantId}.json`, body: 'grant' } })
    return grant
  }
  const depositAuth = () => ({ grantId: issueGrant({ actions: ['deposit'] }).grantId })
  const associateAuth = (manifestId: string) =>
    ({ grantId: issueGrant({ actions: ['associate'], manifestSha: manifestDigest(manifestId) }).grantId })
  const retrieveAuth = (manifestId: string) =>
    ({ grantId: issueGrant({ actions: ['retrieve'], manifestSha: manifestDigest(manifestId) }).grantId })
  const ingest = (tenant: string, input: Parameters<typeof ingestArtifactManifest>[1]) =>
    ingestArtifactManifest(tenant, input, depositAuth())
  const register = (tenant: string, manifestId: string, input: Parameters<typeof registerManifestReferences>[2], dry: boolean) =>
    registerManifestReferences(tenant, manifestId, input, dry, associateAuth(manifestId))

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
    const first = await ingest('council', input)
    expect(first).toMatchObject({ verified: true, duplicate: false, principal: 'worker-ash' })
    expect(first.artifacts.filter(a => a.role === 'original')).toHaveLength(5)
    expect(first.artifacts[5]).toMatchObject({ role: 'derivative', derivativeOf: 'mp-0.png' })
    const again = await ingest('council', input)
    expect(again.manifestId).toBe(first.manifestId)
    expect(again.duplicate).toBe(true)
    const back = await readArtifactBytes('council', first.manifestId, 'mp-2.png', retrieveAuth(first.manifestId))
    expect(hash(back!.bytes)).toBe(artifacts[2].sha)
  })

  it('refuses a wrong whole hash, wrong size, wrong part order and a missing part', async () => {
    const a = Buffer.alloc(3000, 7)
    const d = await deposit(a)
    const base = { researchId: 'study', title: 't' }
    const art = { name: 'a.bin', type: 'application/octet-stream', ...d }
    await expect(ingest('council', { ...base, artifacts: [{ ...art, sha: '0'.repeat(64) }] })).rejects.toThrow(/whole-file/)
    await expect(ingest('council', { ...base, artifacts: [{ ...art, size: 1 }] })).rejects.toThrow(/size/)
    const mixed = Buffer.concat([Buffer.alloc(1024, 1), Buffer.alloc(1024, 2)])
    const m = await deposit(mixed)
    await expect(ingest('council', { ...base, artifacts: [{ ...art, ...m, parts: [...m.parts].reverse() }] })).rejects.toThrow(/whole-file/)
    await expect(ingest('council', { ...base, artifacts: [{ ...art, parts: ['f'.repeat(64)] }] })).rejects.toThrow(/not been deposited/)
  })

  it('rejects a bad derivative and a bad tenant', async () => {
    const d = await deposit(Buffer.alloc(10, 1))
    const art = { name: 'a.bin', type: 'application/octet-stream', ...d }
    const base = { researchId: 'study', title: 't' }
    await expect(ingest('council', { ...base, artifacts: [art, { ...art, name: 'b.bin', derivativeOf: 'a.bin' }] })).rejects.toThrow(/hash differently/)
    await expect(ingest('council', { ...base, artifacts: [{ ...art, derivativeOf: 'nope' }] })).rejects.toThrow(/derivativeOf/)
    await expect(ingest('Bad Tenant', { ...base, artifacts: [art] })).rejects.toThrow(/tenant/i)
  })

  it('keeps one tenant out of another tenant manifest', async () => {
    const d = await deposit(Buffer.alloc(10, 3))
    const input = { researchId: 'study', title: 't', artifacts: [{ name: 'a.bin', type: 'application/octet-stream', ...d }] }
    const mine = await ingest('council', input)
    const theirs = await ingest('owner', input)
    expect(theirs.manifestId).not.toBe(mine.manifestId)
    expect(await readArtifactManifest('owner', mine.manifestId)).toBeNull()
    expect(await readArtifactBytes('owner', mine.manifestId, 'a.bin')).toBeNull()
    expect(await readArtifactManifest('council', mine.manifestId, retrieveAuth(mine.manifestId))).not.toBeNull()
  })

  it('registers original images privately, unapproved by default, and skips the rest', async () => {
    const img = await png(2)
    const zip = Buffer.alloc(20, 9)
    const m = await ingest('council', { researchId: 'study', title: 'Passage', artifacts: [
      { name: 'one.png', type: 'image/png', ...(await deposit(img, 100)) },
      { name: 'pack.zip', type: 'application/zip', ...(await deposit(zip)) },
    ] })
    const dry = await register('council', m.manifestId, { classification: 'environment' }, true)
    expect(dry.results.map(r => r.status)).toEqual(['verified-eligible', 'skipped'])
    const live = await register('council', m.manifestId, { classification: 'environment' }, false)
    expect(live.results[0].status).toBe('registered')
    expect(JSON.stringify(live.results[0].receipt)).toMatch(/unapproved/)
    await expect(registerManifestReferences('owner', m.manifestId, { classification: 'x' })).rejects.toThrow(/No manifest/)
    await expect(register('council', m.manifestId, { classification: 'x', approval: 'approved' }, true)).rejects.toThrow(/review/)
    await expect(register('council', m.manifestId, { classification: 'x', approval: 'approved', decisions: 'ok' }, true)).rejects.toThrow(/unapproved or candidate/)
    await expect(register('council', m.manifestId, { classification: 'x', approval: 7 }, true)).rejects.toThrow(/approval must be text/)
    await expect(register('council', m.manifestId, { classification: { a: 1 } }, true)).rejects.toThrow(/classification/)
    await expect(register('council', m.manifestId, { classification: 'x', decisions: ['a'] }, true)).rejects.toThrow(/decisions must be text/)
  })

  it('a dry run decodes the image and rejects bytes that are not what the manifest says', async () => {
    const m = await ingest('council', { researchId: 'study', title: 'Fake', artifacts: [
      { name: 'fake.png', type: 'image/png', ...(await deposit(Buffer.alloc(300, 5))) },
    ] })
    const dry = await register('council', m.manifestId, { classification: 'x' }, true)
    expect(dry.results[0]).toMatchObject({ status: 'rejected' })
    const live = await register('council', m.manifestId, { classification: 'x' }, false)
    expect(live.results[0].status).toBe('rejected')
  })

  it('bounds one manifest in total and rejects malformed artifact fields', async () => {
    const d = await deposit(Buffer.alloc(10, 4))
    const art = { name: 'a.bin', type: 'application/octet-stream', ...d }
    const base = { researchId: 'study', title: 't' }
    const big = (n: string) => ({ name: n, type: 'application/octet-stream', sha: 'a'.repeat(64), size: 30 * 1024 * 1024, parts: ['b'.repeat(64)] })
    await expect(ingest('council', { ...base, artifacts: [big('x1'), big('x2'), big('x3')] })).rejects.toThrow(/64 MiB/)
    const many = Array.from({ length: 12 }, (_, i) => ({ ...art, name: `p${i}`, parts: Array(5).fill('c'.repeat(64)), size: 10 }))
    await expect(ingest('council', { ...base, artifacts: many })).rejects.toThrow(/parts in all/)
    await expect(ingest('council', { ...base, artifacts: [{ ...art, derivativeOf: 5 as never }] })).rejects.toThrow(/derivativeOf/)
    await expect(ingest('council', { researchId: 7 as never, title: 't', artifacts: [art] })).rejects.toThrow(/research ID/)
  })

  // Minimal valid binary glTF: one triangle (3 POSITION vertices), no extras.
  const triangleGlb = () => {
    const pos = Buffer.alloc(36); [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => pos.writeFloatLE(v, i * 4))
    let json = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ byteLength: 36 }],
      bufferViews: [{ buffer: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }] })
    while (json.length % 4) json += ' '
    const js = Buffer.from(json)
    const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + 36, 8)
    const c1 = Buffer.alloc(8); c1.writeUInt32LE(js.length, 0); c1.writeUInt32LE(0x4e4f534a, 4)
    const c2 = Buffer.alloc(8); c2.writeUInt32LE(36, 0); c2.writeUInt32LE(0x004e4942, 4)
    return Buffer.concat([head, c1, js, c2, pos])
  }

  it('registers a synthetic PNG and triangle GLB as candidates, reads both back by hash, and is idempotent', async () => {
    const img = await png(3)
    const glb = triangleGlb()
    const m = await ingest('council', { researchId: 'study', title: 'Qualification', artifacts: [
      { name: 'synthetic.png', type: 'image/png', ...(await deposit(img, 60)) },
      { name: 'triangle.glb', type: 'model/gltf-binary', ...(await deposit(glb, 100)) },
    ] })
    const dry = await register('council', m.manifestId, { classification: 'qualification', approval: 'candidate' }, true)
    expect(dry.results.map(r => r.status)).toEqual(['verified-eligible', 'verified-eligible'])
    const live = await register('council', m.manifestId, { classification: 'qualification', approval: 'candidate' }, false)
    expect(live.results.map(r => r.status)).toEqual(['registered', 'registered'])
    expect(JSON.stringify(live.results[1].receipt)).toMatch(/model-reference/)
    expect(JSON.stringify(live.results[1].receipt)).toMatch(/candidate/)
    for (const [name, bytes] of [['synthetic.png', img], ['triangle.glb', glb]] as const) {
      const back = await readArtifactBytes('council', m.manifestId, name, retrieveAuth(m.manifestId))
      expect(hash(back!.bytes)).toBe(hash(bytes))
    }
    expect(readGlbGeometry(glb).triangles).toBe(1)
    const again = await register('council', m.manifestId, { classification: 'qualification', approval: 'candidate' }, false)
    expect(again.results.map(r => r.status)).toEqual(['existing', 'existing'])
    expect(again.results.map(r => r.referenceId)).toEqual(live.results.map(r => r.referenceId))
    const dup = await ingest('council', { researchId: 'study', title: 'Qualification', artifacts: m.artifacts.map(a => ({ name: a.name, type: a.type, sha: a.sha, size: a.size, parts: a.parts.map(p => p.sha) })) })
    expect(dup).toMatchObject({ manifestId: m.manifestId, duplicate: true })
  })

  it('refuses a GLB with a wrong digest, malformed bytes, a lying type, an unknown principal and approval escalation', async () => {
    const glb = triangleGlb()
    const d = await deposit(glb)
    const base = { researchId: 'study', title: 't' }
    await expect(ingest('council', { ...base, artifacts: [{ name: 'x.glb', type: 'model/gltf-binary', ...d, sha: 'e'.repeat(64) }] })).rejects.toThrow(/whole-file/)
    const truncated = glb.subarray(0, glb.length - 10)
    const badLen = Buffer.from(glb); badLen.writeUInt32LE(9999, 8)
    const badMagic = Buffer.from(glb); badMagic.write('XXXX', 0)
    const notJson = Buffer.concat([glb.subarray(0, 20), Buffer.from('{{{{'), glb.subarray(24)])
    for (const [i, bad] of [truncated, badLen, badMagic, notJson].entries()) {
      const m = await ingest('council', { ...base, artifacts: [{ name: `bad${i}.glb`, type: 'model/gltf-binary', ...(await deposit(bad)) }] })
      const live = await register('council', m.manifestId, { classification: 'q' }, false)
      expect(live.results[0].status).toBe('rejected')
    }
    const lying = await ingest('council', { ...base, artifacts: [{ name: 'lie.png', type: 'image/png', ...d }] })
    expect((await register('council', lying.manifestId, { classification: 'q' }, false)).results[0].status).toBe('rejected')
    const ok = await ingest('council', { ...base, artifacts: [{ name: 'ok.glb', type: 'model/gltf-binary', ...d }] })
    await expect(registerManifestReferences('stranger', ok.manifestId, { classification: 'q' }, false)).rejects.toThrow(/No manifest/)
    await expect(registerManifestReferences('Not A Tenant', ok.manifestId, { classification: 'q' }, false)).rejects.toThrow(/tenant/i)
    await expect(register('council', ok.manifestId, { classification: 'q', approval: 'approved', decisions: 'self-approve' }, false)).rejects.toThrow(/unapproved or candidate/)
  })
})
