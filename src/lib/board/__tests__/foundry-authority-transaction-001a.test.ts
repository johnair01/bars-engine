import { createHash, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The bridge, the store and the session writer all import 'server-only'.
vi.mock('server-only', () => ({}))

/** One in-memory store: records, writes and the one-use primary keys consumption relies on. */
const state = vi.hoisted(() => ({
  records: new Map<string, Record<string, unknown>>(),
  writes: [] as string[],
  consumed: new Set<string>(),
  owner: false,
  failRead: null as null | ((id: string) => boolean),
}))

vi.mock('@/lib/db', () => ({
  db: {
    boardSave: {
      // The real BoardSave.id is a primary key. A duplicate insert is Prisma's P2002, which is the whole
      // atomic guard: two racing consumptions cannot both land.
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = String(data.id)
        if (state.consumed.has(id)) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
        state.consumed.add(id)
        state.writes.push(id)
        return data
      },
      findFirst: async () => null,
    },
  },
}))

vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => state.owner }))

vi.mock('@/lib/board/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/store')>()),
  latestDoc: async (_board: string, _collection: string, id: string) => {
    if (state.failRead?.(id)) throw new Error('store unavailable')
    return state.records.get(id) ?? null
  },
  listResearchReferences: async () => [],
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
        const prev = state.records.get(doc.docId)
        if (prev && canonical(prev) === canonical(doc.data)) { same += 1; continue }
        state.records.set(doc.docId, doc.data)
        state.writes.push(doc.docId)
        written.push(`${doc.collection}/${doc.docId}`)
      }
      return { written, same, refused: [] as string[] }
    },
  }
})

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { storeFoundryChunk } from '@/lib/board/foundry-files'
import { ingestArtifactManifest, manifestDigest } from '@/lib/board/foundry-artifact-bridge'
import {
  approveAndIssue, assignmentFingerprint, consumeAndRetrieve, receiverPrincipal,
  type OAuthClaims,
} from '@/lib/board/foundry-authority-transaction'

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const STUDY = 'foundry-001a-study'

const claims = (over: Partial<OAuthClaims> = {}): OAuthClaims => ({
  via: 'oauth', playerId: 'worker-player', clientId: 'worker-client', scope: 'council', ...over,
})

let privateKey: KeyObject
let publicPem: string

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

async function fixture() {
  const bytes = Buffer.from('one synthetic artifact, exact bytes, 001A', 'utf8')
  const part = await storeFoundryChunk(bytes)
  const deposit = await approveAndIssue({ receiver: claims(), action: 'deposit', researchId: STUDY })
  const manifest = await ingestArtifactManifest('council', {
    researchId: STUDY, title: 'Trusted Authority 001A synthetic transaction',
    artifacts: [{ name: 'evidence.txt', type: 'application/octet-stream', sha: sha256(bytes), size: bytes.length, parts: [part.sha] }],
  }, { grantId: deposit.grant.grantId })
  return { bytes, manifest, digest: manifestDigest(manifest.manifestId) }
}

const issued = async (digest: string, over: { ttlSeconds?: number; now?: Date; action?: 'retrieve' | 'deposit' } = {}) =>
  approveAndIssue({
    receiver: claims(), action: over.action ?? 'retrieve', researchId: STUDY,
    manifestSha: over.action === 'deposit' ? null : digest, ttlSeconds: over.ttlSeconds, now: over.now,
  })

const consume = (assignmentId: string, digest: string, over: { at?: Date; who?: OAuthClaims } = {}) =>
  consumeAndRetrieve({
    assignmentId, claims: over.who ?? claims(), manifestId: `foundry-manifest-${digest}`, name: 'evidence.txt', at: over.at,
  })

describe('Trusted Authority Foundry 001A — one synthetic authorization transaction', () => {
  beforeAll(() => {
    const pair = generateKeyPairSync('ed25519')
    privateKey = pair.privateKey
    publicPem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  })
  beforeEach(() => {
    state.records.clear()
    state.writes.length = 0
    state.consumed.clear()
    state.owner = true
    state.failRead = null
    blobs.clear()
    setBackend(backend)
    state.records.set(STUDY, { kind: 'research', recordType: 'research', status: 'draft', path: `council/research/${STUDY}.md`, title: 'Study', body: '# Study' })
    process.env.COUNCIL_MENU_TOKEN = 'shared-menu-token-that-is-not-an-approval'
    process.env.FOUNDRY_GRANT_ISSUER = 'council-owner'
    process.env.FOUNDRY_GRANT_PUBLIC_KEY = publicPem
    process.env.FOUNDRY_GRANT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'council-board'
  })
  afterEach(() => setBackend(undefined))

  it('issues one owner-approved assignment, consumes it once, and reads the exact artifact', async () => {
    const { bytes, digest } = await fixture()
    const { grant, assignment, grantFingerprint, assignmentFingerprint: fingerprint } = await issued(digest)

    expect(grant.principal).toBe(receiverPrincipal(claims())!.principal)
    expect(assignment.principal).toBe(grant.principal)
    expect(assignment.manifestSha).toBe(digest)
    expect(fingerprint).toBe(assignmentFingerprint(assignment))

    const result = await consume(assignment.assignmentId, digest)
    expect(result.bytes.equals(bytes)).toBe(true)
    expect(result.row.sha).toBe(sha256(bytes))
    expect(result.principal).toBe(receiverPrincipal(claims())!.principal)
    expect(result.entitlement.status).toBe('granted')
    expect(result.entitlement.fingerprint).toBe(grantFingerprint)
    expect(state.consumed.has(`assignment-consumed-${assignment.assignmentId}`)).toBe(true)

    // The assignment is one use. The second attempt is refused, and no second row lands.
    await expect(consume(assignment.assignmentId, digest)).rejects.toMatchObject({ status: 'denied', message: /already consumed/ })
    expect([...state.consumed].filter(id => id.includes(assignment.assignmentId))).toHaveLength(1)
  })

  it('refuses to issue without the owner sign-in, even when the shared menu token is set', async () => {
    const { digest } = await fixture()
    state.owner = false
    await expect(issued(digest)).rejects.toMatchObject({ status: 'denied', message: /owner must sign in/ })
    expect(state.writes.filter(id => id.startsWith('artifact-grant-'))).toHaveLength(1) // the setup deposit only
  })

  it('refuses a shared-token or absent principal as a receiver', async () => {
    const { digest } = await fixture()
    await expect(approveAndIssue({ receiver: { via: 'council-token' }, action: 'retrieve', researchId: STUDY, manifestSha: digest }))
      .rejects.toMatchObject({ status: 'denied', message: /no distinct OAuth principal/ })
    await expect(approveAndIssue({ receiver: { via: 'oauth', playerId: 'p', scope: 'council' }, action: 'retrieve', researchId: STUDY, manifestSha: digest }))
      .rejects.toMatchObject({ status: 'denied', message: /no distinct OAuth principal/ })
    expect(receiverPrincipal({ via: 'council-token' })).toBeNull()
    expect(receiverPrincipal(claims({ scope: 'worker' }))).toBeNull()
  })

  it('binds the assignment to its receiver, its digest, its audience and its clock', async () => {
    const { digest } = await fixture()
    const { assignment } = await issued(digest)

    // Another receiver with the same lane label is not the receiver.
    await expect(consume(assignment.assignmentId, digest, { who: claims({ clientId: 'another-client' }) }))
      .rejects.toMatchObject({ status: 'denied', message: /another receiver/ })

    // Another manifest digest, though the ID is well formed.
    await expect(consume(assignment.assignmentId, 'b'.repeat(64)))
      .rejects.toMatchObject({ status: 'denied', message: /another artifact digest/ })

    // Another audience.
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'another-deployment'
    await expect(consume(assignment.assignmentId, digest))
      .rejects.toMatchObject({ status: 'denied', message: /another audience/ })
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'council-board'

    // Expired and not-yet-valid.
    const short = await issued(digest, { ttlSeconds: 60 })
    await expect(consume(short.assignment.assignmentId, digest, { at: new Date(Date.parse(short.assignment.expiresAt) + 1) }))
      .rejects.toMatchObject({ status: 'denied', message: /expired/ })
    const future = await issued(digest, { now: new Date(Date.now() + 3600_000) })
    await expect(consume(future.assignment.assignmentId, digest))
      .rejects.toMatchObject({ status: 'denied', message: /not valid yet/ })

    // A deposit assignment cannot retrieve.
    const deposit = await approveAndIssue({ receiver: claims(), action: 'deposit', researchId: STUDY })
    await expect(consume(deposit.assignment.assignmentId, digest))
      .rejects.toMatchObject({ status: 'denied', message: /no retrieve authority/ })

    // Nothing above consumed the one good assignment.
    expect((await consume(assignment.assignmentId, digest)).bytes.length).toBeGreaterThan(0)
  })

  it('refuses a revoked grant and fails closed when revocation state is unavailable', async () => {
    const { digest } = await fixture()
    const { assignment, grant } = await issued(digest)
    state.records.set(`artifact-revocation-${grant.grantId}`, {
      kind: 'ledger', recordType: 'artifact-revocation', grantId: grant.grantId, revokedAt: new Date().toISOString(),
    })
    await expect(consume(assignment.assignmentId, digest)).rejects.toMatchObject({ status: 'denied', message: /revoked/ })

    state.records.delete(`artifact-revocation-${grant.grantId}`)
    state.failRead = (id) => id.startsWith('artifact-revocation-')
    await expect(consume(assignment.assignmentId, digest)).rejects.toMatchObject({ status: 'unknown', message: /revocation state is unavailable/ })
    state.failRead = null

    // The grant was never consumed by the refusals above.
    expect((await consume(assignment.assignmentId, digest)).bytes.length).toBeGreaterThan(0)
  })

  it('lets exactly one of two racing consumers win, and refuses the replay', async () => {
    const { digest } = await fixture()
    const { assignment } = await issued(digest)
    const raced = await Promise.allSettled([
      consume(assignment.assignmentId, digest),
      consume(assignment.assignmentId, digest),
    ])
    expect(raced.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const refused = raced.find(r => r.status === 'rejected') as PromiseRejectedResult
    expect(refused.reason).toMatchObject({ status: 'denied', message: /already consumed/ })
    expect([...state.consumed].filter(id => id.includes(assignment.assignmentId))).toHaveLength(1)
  })

  it('fails closed when the trusted issuer, signing key or store is unavailable', async () => {
    const { digest } = await fixture()
    const { assignment } = await issued(digest)

    delete process.env.FOUNDRY_GRANT_ISSUER
    await expect(consume(assignment.assignmentId, digest)).rejects.toMatchObject({ status: 'unknown', message: /no trusted grant issuer/ })
    process.env.FOUNDRY_GRANT_ISSUER = 'council-owner'

    const stranger = generateKeyPairSync('ed25519')
    process.env.FOUNDRY_GRANT_PRIVATE_KEY = stranger.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    await expect(issued(digest)).rejects.toMatchObject({ status: 'unknown', message: /does not match the trusted public key/ })
    process.env.FOUNDRY_GRANT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

    state.failRead = (id) => id === assignment.assignmentId
    await expect(consume(assignment.assignmentId, digest)).rejects.toMatchObject({ status: 'unknown', message: /could not be read/ })
    state.failRead = null
  })

  it('reuses the 001B principal derivation without the execution permission', async () => {
    const who = claims()
    const expected = createHash('sha256')
      .update(JSON.stringify([who.playerId, createHash('sha256').update(who.clientId!).digest('hex')]))
      .digest('hex')
    expect(receiverPrincipal(who)!.principal).toBe(expected)
    expect(receiverPrincipal({ ...who, via: 'council-token' })).toBeNull()
    expect(receiverPrincipal({ ...who, via: 'oauth', scope: 'execution' })).toBeNull()
    expect(process.env.BOX_EXECUTION_ENABLED).toBeUndefined()
  })
})
