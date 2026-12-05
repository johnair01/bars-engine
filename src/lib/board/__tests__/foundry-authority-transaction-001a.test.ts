import { createHash, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The bridge, the store and the session writer all import 'server-only'. Everything else is the real code,
// including sessionWrite and validateSave: the grant and assignment records below are only written if the
// board-save contract accepts their shape.
vi.mock('server-only', () => ({})).

/** One in-memory store, with the two calls sessionWrite and consumption actually make. */
const state = vi.hoisted(() => ({
  /** Every row a save would leave, in order. findFirst and latestDoc read the last one per docId. */
  saves: [] as { id: string; collection: string; docId: string; data: Record<string, unknown> }[],
  writes: [] as string[],
  /** Explicit primary keys already claimed by consumption rows. sessionWrite rows get a fresh id. */
  consumed: new Set<string>(),
  seq: 0,
  owner: false,
  failRead: null as null | ((id: string) => boolean),
}))

/** The latest stored document for one docId, as latestDoc reads it. */
const latest = (docId: string) => [...state.saves].reverse().find(s => s.docId === docId)?.data ?? null
/** Put a document straight into the store, the way an earlier session's save would have left it. */
const seed = (docId: string, data: Record<string, unknown>, collection = 'records') => {
  state.saves.push({ id: `seed-${++state.seq}`, collection, docId, data })
}

vi.mock('@/lib/db', () => ({
  db: {
    boardSave: {
      // The same two calls the real sessionWrite makes: findFirst for the latest document, then create.
      // BoardSave.id is a primary key in Postgres; a duplicate explicit id is Prisma's P2002, which is the
      // whole atomic guard for consumption. Rows sessionWrite creates are given a fresh id, as cuid() would.
      findFirst: async ({ where }: { where: { collection: string; docId: string } }) => {
        const row = [...state.saves].reverse().find(s => s.collection === where.collection && s.docId === where.docId)
        return row ? { data: row.data } : null
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const explicit = typeof data.id === 'string' ? data.id : null
        if (explicit) {
          if (state.consumed.has(explicit)) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
          state.consumed.add(explicit)
        }
        state.saves.push({
          id: explicit ?? `save-${++state.seq}`,
          collection: String(data.collection), docId: String(data.docId),
          data: data.data as Record<string, unknown>,
        })
        state.writes.push(String(data.docId))
        return data
      },
    },
  },
}))

vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => state.owner }))

vi.mock('@/lib/board/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/board/store')>()),
  latestDoc: async (_board: string, _collection: string, id: string) => {
    if (state.failRead?.(id)) throw new Error('store unavailable')
    return latestDoc(id)
  },
  listResearchReferences: async () => [],
}))

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { storeFoundryChunk } from '@/lib/board/foundry-files'
import { ingestArtifactManifest, manifestDigest } from '@/lib/board/foundry-artifact-bridge'
import {
  approveAndIssue, ASSIGNMENT_RECORD_TYPE, consumeAndRetrieve, receiverPrincipal,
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
    state.saves.length = 0
    state.writes.length = 0
    state.consumed.clear()
    state.seq = 0
    state.owner = true
    state.failRead = null
    blobs.clear()
    setBackend(backend)
    seed(STUDY, { kind: 'research', recordType: 'research', status: 'draft', path: `council/research/${STUDY}.md`, title: 'Study', body: '# Study' })
    process.env.COUNCIL_MENU_TOKEN = 'shared-menu-token-that-is-not-an-approval'
    process.env.FOUNDRY_GRANT_ISSUER = 'council-owner'
    process.env.FOUNDRY_GRANT_PUBLIC_KEY = publicPem
    process.env.FOUNDRY_GRANT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'council-board'
  })
  afterEach(() => setBackend(undefined))

  it('issues one owner-approved assignment, consumes it once, and reads the exact artifact', async () => {
    const { bytes, digest } = await fixture()
    const { grant, assignment, grantFingerprint } = await issued(digest)

    expect(grant.principal).toBe(receiverPrincipal(claims()))
    expect(assignment.principal).toBe(grant.principal)
    expect(assignment.manifestSha).toBe(digest)

    // sessionWrite accepted both records through validateSave, so their shape is what the store holds.
    const storedGrant = latest(grant.grantId)
    const storedAssignment = latest(assignment.assignmentId)
    expect(storedGrant).toMatchObject({ kind: 'ledger', recordType: 'artifact-grant', status: 'active', path: `council/ledger/${grant.grantId}.json` })
    expect(storedGrant?.body).toBeTypeOf('string')
    expect(storedAssignment).toMatchObject({ kind: 'ledger', recordType: ASSIGNMENT_RECORD_TYPE, path: `council/ledger/${assignment.assignmentId}.json` })
    expect((storedAssignment?.assignment as { assignmentId: string }).assignmentId).toBe(assignment.assignmentId)

    const result = await consume(assignment.assignmentId, digest)
    expect(result.bytes.equals(bytes)).toBe(true)
    expect(result.row.sha).toBe(sha256(bytes))
    expect(result.principal).toBe(receiverPrincipal(claims()))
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
    seed(`artifact-revocation-${grant.grantId}`, {
      kind: 'ledger', recordType: 'artifact-revocation', grantId: grant.grantId, revokedAt: new Date().toISOString(),
    })
    await expect(consume(assignment.assignmentId, digest)).rejects.toMatchObject({ status: 'denied', message: /revoked/ })

    state.saves = state.saves.filter(row => row.docId !== `artifact-revocation-${grant.grantId}`)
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
    expect(receiverPrincipal(who)).toBe(expected)
    expect(receiverPrincipal({ ...who, via: 'council-token' })).toBeNull()
    expect(receiverPrincipal({ ...who, via: 'oauth', scope: 'execution' })).toBeNull()
    expect(process.env.BOX_EXECUTION_ENABLED).toBeUndefined()
  })
})
