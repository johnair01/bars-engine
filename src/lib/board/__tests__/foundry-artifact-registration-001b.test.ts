import { createHash, generateKeyPairSync, sign as signBytes, type KeyObject } from 'node:crypto'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The bridge, the reference publisher and the MCP route all reach the store, which imports 'server-only'.
vi.mock('server-only', () => ({}))

/** One in-memory registry: every write both the bridge and the MCP handlers make lands here. */
const registry = vi.hoisted(() => ({
  records: new Map<string, Record<string, unknown>>(),
  writes: [] as string[],
}))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/board/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/store')>()),
  latestDoc: async (_board: string, _collection: string, id: string) => registry.records.get(id) ?? null,
  listResearchReferences: async (researchId: string, limit: number, offset: number) =>
    [...registry.records.entries()]
      .filter(([, d]) => (d.recordType === 'visual-reference' || d.recordType === 'model-reference') && d.researchId === researchId)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(offset, offset + limit)
      .map(([id, data]) => ({ id, data })),
}))
vi.mock('@/lib/board/session-write', async (orig) => {
  const canonical = (v: unknown): string => {
    if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
    if (v && typeof v === 'object')
      return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
    return JSON.stringify(v)
  }
  return {
    ...(await orig<typeof import('@/lib/board/session-write')>()),
    canonical,
    sessionWrite: async (_db: unknown, docs: { collection: string; docId: string; data: Record<string, unknown> }[]) => {
      const written: string[] = []
      let same = 0
      for (const doc of docs) {
        const prev = registry.records.get(doc.docId)
        if (prev && canonical(prev) === canonical(doc.data)) { same += 1; continue }
        registry.records.set(doc.docId, doc.data)
        registry.writes.push(doc.docId)
        written.push(`${doc.collection}/${doc.docId}`)
      }
      return { written, same, refused: [] as string[] }
    },
  }
})

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { storeFoundryChunk } from '@/lib/board/foundry-files'
import { grantPayload, grantFingerprint, type ArtifactGrant } from '@/lib/board/foundry-artifact-authority'
import { readGlbGeometry } from '@/lib/board/foundry-models'
import {
  ingestArtifactManifest, manifestDigest, readArtifactBytes, readArtifactManifest, registerManifestReferences,
} from '@/lib/board/foundry-artifact-bridge'
import { POST as MCP } from '@/app/api/mcp/route'

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const KEY = 'artifact-registration-001b-test-key'
const STUDY = 'study'

let privateKey: KeyObject
let publicPem: string

/** A 4x3 RGB PNG with pixels we can compare byte for byte after the round trip. */
async function pngFixture() {
  const width = 4
  const height = 3
  const raw = Buffer.alloc(width * height * 3)
  for (let i = 0; i < width * height; i++) {
    raw[i * 3] = (i * 37) % 256
    raw[i * 3 + 1] = 255 - i * 5
    raw[i * 3 + 2] = (i * 11 + 3) % 256
  }
  const bytes = await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer()
  return { bytes, raw, width, height }
}

const TRIANGLE_JSON = {
  asset: { version: '2.0', generator: 'artifact-registration-001b' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 4 }] }],
  buffers: [{ byteLength: 36 }],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
  accessors: [{ bufferView: 0, byteOffset: 0, componentType: 5126, count: 3, type: 'VEC3' }],
}

function positionBytes() {
  const out = Buffer.alloc(36)
  ;[[0, 0, 0], [1, 0, 0], [0, 1, 0]].flat().forEach((v, i) => out.writeFloatLE(v, i * 4))
  return out
}

/** A GLB built from a JSON document and a BIN chunk, with every length consistent. */
function buildGlb(doc: unknown, bin: Buffer) {
  let json = JSON.stringify(doc)
  while (json.length % 4) json += ' '
  const jsonBytes = Buffer.from(json)
  const jsonHead = Buffer.alloc(8)
  jsonHead.writeUInt32LE(jsonBytes.length, 0)
  jsonHead.writeUInt32LE(0x4e4f534a, 4)
  const chunks: Buffer[] = [jsonHead, jsonBytes]
  if (bin.length) {
    const binHead = Buffer.alloc(8)
    binHead.writeUInt32LE(bin.length, 0)
    binHead.writeUInt32LE(0x004e4942, 4)
    chunks.push(binHead, bin)
  }
  const body = Buffer.concat(chunks)
  const head = Buffer.alloc(12)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + body.length, 8)
  return Buffer.concat([head, body])
}

const triangleGlb = () => buildGlb(TRIANGLE_JSON, positionBytes())

const blobs = new Map<string, { bytes: Uint8Array; type: string }>()
const backend: ContentBackend = {
  name: 'memory',
  read: async (key) => {
    const blob = blobs.get(key)
    if (!blob) return null
    return {
      type: blob.type,
      body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(blob.bytes)); c.close() } }),
    }
  },
  write: async (key, bytes, type) => { blobs.set(key, { bytes, type }) },
}

async function deposit(bytes: Buffer, partSize = 1024) {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += partSize) parts.push((await storeFoundryChunk(bytes.subarray(i, i + partSize))).sha)
  return { sha: sha256(bytes), size: bytes.length, parts }
}

let grantSeq = 0
/** Issue a grant the way the owner's issuer would: sign the canonical payload and store it as a ledger record. */
function issueGrant(overrides: Partial<ArtifactGrant> = {}) {
  grantSeq += 1
  const grant: ArtifactGrant = {
    grantId: `artifact-grant-001b-${String(grantSeq).padStart(4, '0')}`,
    principal: 'worker-ash',
    issuer: 'council-owner',
    audience: 'council-board',
    actions: ['deposit', 'associate', 'retrieve'],
    researchId: STUDY,
    manifestSha: null,
    notBefore: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    revokedAt: null,
    ...overrides,
  }
  const signature = signBytes(null, grantPayload(grant), privateKey).toString('base64')
  registry.records.set(grant.grantId, {
    kind: 'ledger', recordType: 'artifact-grant', status: 'active',
    path: `council/ledger/${grant.grantId}.json`, body: grantPayload(grant).toString('utf8'),
    grantId: grant.grantId, grant, signature,
  })
  return grant
}

async function lifecycle() {
  const image = await pngFixture()
  const model = triangleGlb()
  const depositGrant = issueGrant({ actions: ['deposit'] })
  const manifest = await ingestArtifactManifest('council', {
    researchId: STUDY, title: 'Artifact Registration 001B qualification',
    artifacts: [
      { name: 'synthetic.png', type: 'image/png', ...(await deposit(image.bytes, 60)) },
      { name: 'triangle.glb', type: 'model/gltf-binary', ...(await deposit(model, 100)) },
    ],
  }, { grantId: depositGrant.grantId })
  const associateGrant = issueGrant({ actions: ['associate'], manifestSha: manifestDigest(manifest.manifestId) })
  const registered = await registerManifestReferences('council', manifest.manifestId,
    { classification: 'qualification', approval: 'candidate' }, false, { grantId: associateGrant.grantId })
  return { image, model, manifest, associateGrant, registered }
}

const rpc = async (name: string, args: Record<string, unknown>) => {
  const request = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  })
  return (await (await MCP(request)).json()) as {
    result?: { content?: { type?: string; text?: string; data?: string; mimeType?: string
      resource?: { uri: string; mimeType: string; blob: string } }[]; isError?: boolean }
  }
}
const payload = (r: Awaited<ReturnType<typeof rpc>>) => JSON.parse(r.result?.content?.[0]?.text ?? '{}') as Record<string, unknown>

describe('Artifact Registration 001B — authorized, discoverable, byte-exact inheritance', () => {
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
    registry.records.clear()
    registry.writes.length = 0
    blobs.clear()
    setBackend(backend)
    process.env.COUNCIL_MENU_TOKEN = KEY
    process.env.FOUNDRY_GRANT_ISSUER = 'council-owner'
    process.env.FOUNDRY_GRANT_PUBLIC_KEY = publicPem
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'council-board'
    registry.records.set(STUDY, { kind: 'research', path: `council/research/${STUDY}.md`, body: '# Study', status: 'draft' })
    registry.records.set('study2', { kind: 'research', path: 'council/research/study2.md', body: '# Study two', status: 'draft' })
  })
  afterEach(() => {
    setBackend(undefined)
    vi.useRealTimers()
  })

  // ── The complete lifecycle through the native receivers ────────────────────────────────────────────────
  it('deposits, registers, discovers and retrieves a PNG and a triangle GLB byte-exactly, then replays idempotently', async () => {
    const { image, model, manifest, associateGrant, registered } = await lifecycle()
    expect(registered.principal).toBe('worker-ash')
    expect(registered.grantId).toBe(associateGrant.grantId)
    expect(registered.results.map(r => r.status)).toEqual(['registered', 'registered'])
    const [imageResult, modelResult] = registered.results
    expect(imageResult.referenceId).toMatch(/^foundry-image-/)
    expect(modelResult.referenceId).toMatch(/^foundry-model-/)

    // Discovery through the native MCP tool, not the bridge's own reader.
    const listed = payload(await rpc('list_research_references', { researchId: STUDY }))
    const references = listed.references as { id: string; data: Record<string, unknown> }[]
    expect(references.map(r => r.id).sort()).toEqual([imageResult.referenceId!, modelResult.referenceId!].sort())
    const byId = new Map(references.map(r => [r.id, r.data]))
    expect((byId.get(imageResult.referenceId!)!.original as { sha: string }).sha).toBe(sha256(image.bytes))
    expect((byId.get(modelResult.referenceId!)!.original as { sha: string }).sha).toBe(sha256(model))
    expect(byId.get(modelResult.referenceId!)!.recordType).toBe('model-reference')
    expect(byId.get(modelResult.referenceId!)!.approval).toBe('candidate')

    // PNG through read_picture, then an independent pixel decode.
    const picture = await rpc('read_picture', {
      namespace: 'private-reference', docId: imageResult.referenceId, sha: sha256(image.bytes),
    })
    expect(picture.result?.isError).toBe(false)
    expect(picture.result?.content?.[0]?.mimeType).toBe('image/png')
    const pictureBytes = Buffer.from(picture.result!.content![0].data!, 'base64')
    expect(sha256(pictureBytes)).toBe(sha256(image.bytes))
    const decoded = await sharp(pictureBytes).raw().toBuffer({ resolveWithObject: true })
    expect(decoded.info.width).toBe(image.width)
    expect(decoded.info.height).toBe(image.height)
    expect(decoded.info.channels).toBe(3)
    expect(decoded.data.equals(image.raw)).toBe(true)

    // GLB through read_research_model, then an independent geometry load.
    const modelRead = await rpc('read_research_model', { docId: modelResult.referenceId, sha: sha256(model) })
    expect(modelRead.result?.isError).toBe(false)
    const modelBytes = Buffer.from(modelRead.result!.content![0].resource!.blob, 'base64')
    expect(sha256(modelBytes)).toBe(sha256(model))
    const geometry = readGlbGeometry(modelBytes)
    expect(geometry.version).toBe(2)
    expect(geometry.vertices).toBe(3)
    expect(geometry.triangles).toBe(1)
    expect(geometry.primitives).toHaveLength(1)
    expect(geometry.primitives[0].positions).toEqual([[0, 0, 0], [1, 0, 0], [0, 1, 0]])
    expect(geometry.primitives[0].indices).toEqual([0, 1, 2])

    // Idempotence: same IDs, same fingerprints, same cardinality, no new write, authority revalidated.
    const count = registry.records.size
    const writes = registry.writes.length
    const replay = await registerManifestReferences('council', manifest.manifestId,
      { classification: 'qualification', approval: 'candidate' }, false, { grantId: associateGrant.grantId })
    expect(replay.results.map(r => r.status)).toEqual(['existing', 'existing'])
    expect(replay.results.map(r => r.referenceId)).toEqual([imageResult.referenceId, modelResult.referenceId])
    expect(replay.results.map(r => r.referenceIds)).toEqual([[imageResult.referenceId!], [modelResult.referenceId!]])
    expect(registry.records.size).toBe(count)
    expect(registry.writes.length).toBe(writes)
    // The grant fingerprint is a pure function of the signed payload; the same grant keeps the same identity.
    expect(grantFingerprint(associateGrant)).toBe(grantFingerprint({ ...associateGrant }))
  })

  it('re-reads the original from the contract store on retrieval and reports a missing part', async () => {
    const { manifest } = await lifecycle()
    const retrieve = issueGrant({ actions: ['retrieve'], manifestSha: manifestDigest(manifest.manifestId) })
    const row = await readArtifactManifest('council', manifest.manifestId, { grantId: retrieve.grantId })
    const part = row!.artifacts.find(a => a.name === 'synthetic.png')!.parts[0].sha
    blobs.delete(`refs/${part}`)
    await expect(readArtifactBytes('council', manifest.manifestId, 'synthetic.png', { grantId: retrieve.grantId }))
      .rejects.toThrow(/missing or changed/)
  })

  // ── Authorization: four authorities, fail closed, no inference from possession ─────────────────────────
  it('refuses every act without a grant, with an unknown grant, or with no trusted issuer configured', async () => {
    const bytes = Buffer.from('bytes')
    const deposited = await deposit(bytes)
    const manifestInput = {
      researchId: STUDY, title: 't',
      artifacts: [{ name: 'a.bin', type: 'application/octet-stream', ...deposited }],
    }
    await expect(ingestArtifactManifest('council', manifestInput)).rejects.toMatchObject({ status: 'unknown' })
    await expect(ingestArtifactManifest('council', manifestInput, { grantId: 'artifact-grant-001b-9999' }))
      .rejects.toMatchObject({ status: 'unknown' })

    const depositGrant = issueGrant({ actions: ['deposit'] })
    const manifest = await ingestArtifactManifest('council', manifestInput, { grantId: depositGrant.grantId })
    const noIssuer = process.env.FOUNDRY_GRANT_ISSUER
    delete process.env.FOUNDRY_GRANT_ISSUER
    await expect(ingestArtifactManifest('council', manifestInput, { grantId: depositGrant.grantId }))
      .rejects.toMatchObject({ status: 'unknown' })
    process.env.FOUNDRY_GRANT_ISSUER = noIssuer

    // Possession of the manifest ID and the digest is not retrieval authority.
    await expect(readArtifactManifest('council', manifest.manifestId)).rejects.toMatchObject({ status: 'unknown' })
  })

  it('keeps deposit, association and retrieval grants apart, and checks principal, audience, research and manifest binding', async () => {
    const image = await pngFixture()
    const depositGrant = issueGrant({ actions: ['deposit'] })
    const manifest = await ingestArtifactManifest('council', {
      researchId: STUDY, title: 't',
      artifacts: [{ name: 'synthetic.png', type: 'image/png', ...(await deposit(image.bytes)) }],
    }, { grantId: depositGrant.grantId })
    const digest = manifestDigest(manifest.manifestId)
    const associate = { classification: 'q', approval: 'candidate' as const }

    // A deposit grant cannot associate.
    await expect(registerManifestReferences('council', manifest.manifestId, associate, true, { grantId: depositGrant.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
    // An association grant cannot retrieve.
    const associateGrant = issueGrant({ actions: ['associate'], manifestSha: digest })
    await expect(readArtifactBytes('council', manifest.manifestId, 'synthetic.png', { grantId: associateGrant.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
    // Another principal, another audience, another research, another manifest digest.
    await expect(registerManifestReferences('council', manifest.manifestId, associate, true,
      { grantId: associateGrant.grantId, principal: 'worker-birch' })).rejects.toMatchObject({ status: 'denied' })
    await expect(registerManifestReferences('council', manifest.manifestId, associate, true,
      { grantId: associateGrant.grantId, audience: 'another-deployment' })).rejects.toMatchObject({ status: 'denied' })
    const otherResearch = issueGrant({ actions: ['associate'], manifestSha: digest, researchId: 'study2' })
    await expect(registerManifestReferences('council', manifest.manifestId, associate, true, { grantId: otherResearch.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
    const otherManifest = issueGrant({ actions: ['associate'], manifestSha: 'a'.repeat(64) })
    await expect(registerManifestReferences('council', manifest.manifestId, associate, true, { grantId: otherManifest.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
    // A signature from a key the deployment does not trust.
    const stranger = generateKeyPairSync('ed25519')
    const forged = { ...associateGrant, grantId: 'artifact-grant-001b-9001' }
    registry.records.set(forged.grantId, {
      kind: 'ledger', recordType: 'artifact-grant', grantId: forged.grantId, grant: forged,
      signature: signBytes(null, grantPayload(forged), stranger.privateKey).toString('base64'),
      path: `council/ledger/${forged.grantId}.json`, body: 'forged',
    })
    await expect(registerManifestReferences('council', manifest.manifestId, associate, true, { grantId: forged.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
    // The real grant is accepted, so every refusal above was the authority and not the fixture.
    expect((await registerManifestReferences('council', manifest.manifestId, associate, true,
      { grantId: associateGrant.grantId })).results[0].status).toBe('verified-eligible')
  })

  it('denies an expired, revoked or not-yet-valid grant, and revalidates before replay', async () => {
    const image = await pngFixture()
    const depositGrant = issueGrant({ actions: ['deposit'] })
    const manifest = await ingestArtifactManifest('council', {
      researchId: STUDY, title: 't',
      artifacts: [{ name: 'synthetic.png', type: 'image/png', ...(await deposit(image.bytes)) }],
    }, { grantId: depositGrant.grantId })
    const digest = manifestDigest(manifest.manifestId)
    const input = { classification: 'q', approval: 'candidate' as const }

    const expired = issueGrant({ actions: ['associate'], manifestSha: digest, notBefore: '2025-01-01T00:00:00.000Z', expiresAt: '2025-06-01T00:00:00.000Z' })
    await expect(registerManifestReferences('council', manifest.manifestId, input, true, { grantId: expired.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
    const future = issueGrant({ actions: ['associate'], manifestSha: digest, notBefore: '2099-01-01T00:00:00.000Z' })
    await expect(registerManifestReferences('council', manifest.manifestId, input, true, { grantId: future.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
    const revoked = issueGrant({ actions: ['associate'], manifestSha: digest, revokedAt: '2026-06-01T00:00:00.000Z' })
    await expect(registerManifestReferences('council', manifest.manifestId, input, true, { grantId: revoked.grantId }))
      .rejects.toMatchObject({ status: 'denied' })

    // A good grant registers; revoking it before the replay refuses the replay.
    const live = issueGrant({ actions: ['associate'], manifestSha: digest })
    const first = await registerManifestReferences('council', manifest.manifestId, input, false, { grantId: live.grantId })
    expect(first.results[0].status).toBe('registered')
    const revokedLive = { ...live, revokedAt: '2026-06-02T00:00:00.000Z' }
    registry.records.set(live.grantId, {
      kind: 'ledger', recordType: 'artifact-grant', grantId: live.grantId, grant: revokedLive,
      signature: signBytes(null, grantPayload(revokedLive), privateKey).toString('base64'),
      path: `council/ledger/${live.grantId}.json`, body: 'revoked',
    })
    await expect(registerManifestReferences('council', manifest.manifestId, input, false, { grantId: live.grantId }))
      .rejects.toMatchObject({ status: 'denied' })
  })

  it('refuses approval escalation and malformed register input', async () => {
    const image = await pngFixture()
    const depositGrant = issueGrant({ actions: ['deposit'] })
    const manifest = await ingestArtifactManifest('council', {
      researchId: STUDY, title: 't',
      artifacts: [{ name: 'synthetic.png', type: 'image/png', ...(await deposit(image.bytes)) }],
    }, { grantId: depositGrant.grantId })
    const grant = issueGrant({ actions: ['associate'], manifestSha: manifestDigest(manifest.manifestId) })
    await expect(registerManifestReferences('council', manifest.manifestId,
      { classification: 'q', approval: 'approved', decisions: 'self-approve' }, true, { grantId: grant.grantId }))
      .rejects.toThrow(/unapproved or candidate/)
    await expect(registerManifestReferences('council', manifest.manifestId,
      { classification: { a: 1 } as never }, true, { grantId: grant.grantId })).rejects.toThrow(/classification/)
  })

  // ── Fixtures: bad bytes, bad geometry, wrong namespace, missing bytes ─────────────────────────────────
  it('rejects a wrong digest, a malformed image, a bad GLB container and a GLB whose declared geometry has no bytes', async () => {
    await expect(ingestArtifactManifest('council', {
      researchId: STUDY, title: 't',
      artifacts: [{ name: 'x.png', type: 'image/png', ...(await deposit(Buffer.from('not a png'))), sha: 'e'.repeat(64) }],
    }, { grantId: issueGrant({ actions: ['deposit'] }).grantId })).rejects.toThrow(/whole-file/)

    const cases: { name: string; type: string; bytes: Buffer }[] = [
      { name: 'image.png', type: 'image/png', bytes: Buffer.from('this is not a PNG') },
      { name: 'truncated.glb', type: 'model/gltf-binary', bytes: triangleGlb().subarray(0, 20) },
      { name: 'bad-magic.glb', type: 'model/gltf-binary', bytes: (() => { const b = Buffer.from(triangleGlb()); b.write('XXXX', 0); return b })() },
      // A valid container that declares a 3-vertex POSITION accessor and carries no BIN bytes at all.
      { name: 'hollow.glb', type: 'model/gltf-binary', bytes: buildGlb(TRIANGLE_JSON, Buffer.alloc(0)) },
      // A BIN chunk too short for the accessor it declares.
      { name: 'short-bin.glb', type: 'model/gltf-binary', bytes: buildGlb(TRIANGLE_JSON, Buffer.alloc(12)) },
    ]
    for (const fixture of cases) {
      const depositGrant = issueGrant({ actions: ['deposit'] })
      const manifest = await ingestArtifactManifest('council', {
        researchId: STUDY, title: 't',
        artifacts: [{ name: fixture.name, type: fixture.type, ...(await deposit(fixture.bytes)) }],
      }, { grantId: depositGrant.grantId })
      const grant = issueGrant({ actions: ['associate'], manifestSha: manifestDigest(manifest.manifestId) })
      const result = await registerManifestReferences('council', manifest.manifestId,
        { classification: 'q' }, false, { grantId: grant.grantId })
      expect(result.results[0].status).toBe('rejected')
    }
  })

  it('keeps the namespaces apart and refuses a model read as a picture and a picture read as a model', async () => {
    const { image, model, registered } = await lifecycle()
    const [imageResult, modelResult] = registered.results
    const asImage = await rpc('read_picture', {
      namespace: 'private-reference', docId: modelResult.referenceId, sha: sha256(model),
    })
    expect(asImage.result?.isError).toBe(true)
    expect(String(asImage.result?.content?.[0]?.text)).toMatch(/read_research_model/)
    const asModel = await rpc('read_research_model', { docId: imageResult.referenceId, sha: sha256(image.bytes) })
    expect(asModel.result?.isError).toBe(true)
    // A private reference is not in the public sha/ namespace.
    const bare = await rpc('read_picture', { sha: sha256(image.bytes) })
    expect(bare.result?.isError).toBe(true)
    expect(String(bare.result?.content?.[0]?.text)).toMatch(/does not hold/)
  })

  it('inherits the synthetic private-reference regression from artifact-ingress-001a: refs are indexed, and read only through the reference door', async () => {
    const image = await pngFixture()
    const sha = sha256(image.bytes)
    const path = 'council/callsheets/stills/refs/artifact-registration-001b-fixture.png'
    const stored = payload(await rpc('put_picture', { data: image.bytes.toString('base64'), type: 'image/png', round: 'refs', path }))
    expect((stored as { sha: string }).sha).toBe(sha)
    expect((stored as { url: string }).url).toContain('/board/refs/')
    const listed = payload(await rpc('list_pictures', { round: 'refs' }))
    expect((listed.pictures as { sha: string; path: string }[]).some(p => p.sha === sha && p.path === path)).toBe(true)
    // The recorded limit still holds: a bare sha does not read a refs object. The supported door is a reference ID.
    const bare = await rpc('read_picture', { sha })
    expect(bare.result?.isError).toBe(true)
    expect(String(bare.result?.content?.[0]?.text)).toMatch(/does not hold/)
  })

  it('fails closed when an existing association has lost its original bytes', async () => {
    const { image, manifest, associateGrant } = await lifecycle()
    blobs.delete(`refs/${sha256(image.bytes)}`)
    await expect(registerManifestReferences('council', manifest.manifestId,
      { classification: 'qualification', approval: 'candidate' }, false, { grantId: associateGrant.grantId }))
      .rejects.toThrow(/missing original bytes|missing or changed/)
  })
})
