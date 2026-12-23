import { createHash, generateKeyPairSync } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Real Prisma against an ephemeral Postgres (FOUNDRY_TEST_DATABASE_URL). Skipped when none is given, so the
// default suite never touches a database. Only 'server-only' and the owner sign-in are replaced.
vi.mock('server-only', () => ({}))
const owner = vi.hoisted(() => ({ is: false }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => owner.is }))

const URL = process.env.FOUNDRY_TEST_DATABASE_URL
if (URL) process.env.DATABASE_URL = URL

import { setBackend, type ContentBackend } from '@/lib/board/content-store'
import { storeFoundryChunk } from '@/lib/board/foundry-files'
import { ingestArtifactManifest, manifestDigest } from '@/lib/board/foundry-artifact-bridge'
import { approveAndIssue, receiverPrincipal } from '@/lib/board/foundry-authority-transaction'
import { createCode, exchangeCode } from '@/lib/mcp-oauth'

const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
const STUDY = 'foundry-001b-study'
const blobs = new Map<string, { bytes: Uint8Array; type: string }>()
const backend: ContentBackend = {
  name: 'memory',
  read: async (key) => {
    const b = blobs.get(key); if (!b) return null
    return { type: b.type, body: new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(b.bytes)); c.close() } }) }
  },
  write: async (key, bytes, type) => { blobs.set(key, { bytes, type }) },
}

function accessToken(playerId: string, clientId: string, grant: 'council' | 'council:read' = 'council') {
  const verifier = 'v'.repeat(50)
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const code = createCode({ clientId, redirectUri: 'https://x.example/cb', codeChallenge: challenge } as never, playerId, grant)
  const out = exchangeCode(code, verifier, clientId, 'https://x.example/cb')
  if (!out.ok) throw new Error(out.error)
  return out.tokens.access_token
}
const post = (path: string, body: unknown, token?: string) => new NextRequest(`http://localhost${path}`, {
  method: 'POST', body: JSON.stringify(body),
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
})

describe.skipIf(!URL)('Trusted Authority 001B — owner issue and OAuth receiver routes on real Postgres', () => {
  let issue: typeof import('@/app/api/board/foundry-authority/issue/route').POST
  let consume: typeof import('@/app/api/board/foundry-authority/consume/route').POST
  let db: typeof import('@/lib/db').db
  let bytes: Buffer
  let digest: string
  let manifestId: string
  const RECV = { playerId: 'recv-player', clientId: 'recv-client' }
  const SHARED = 'shared-council-token-for-test'

  beforeAll(async () => {
    const pair = generateKeyPairSync('ed25519')
    process.env.COUNCIL_MENU_TOKEN = SHARED
    process.env.FOUNDRY_GRANT_ISSUER = 'council-owner'
    process.env.FOUNDRY_GRANT_PUBLIC_KEY = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    process.env.FOUNDRY_GRANT_PRIVATE_KEY = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'council-board'
    setBackend(backend)
    ;({ POST: issue } = await import('@/app/api/board/foundry-authority/issue/route'))
    ;({ POST: consume } = await import('@/app/api/board/foundry-authority/consume/route'))
    ;({ db } = await import('@/lib/db'))
    await db.boardSave.deleteMany({})
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: STUDY, source: 'test',
      data: { kind: 'research', recordType: 'research', status: 'draft', path: `council/research/${STUDY}.md`, title: 'Study', body: '# Study' } } })
    bytes = Buffer.from('synthetic 001B artifact', 'utf8')
    const part = await storeFoundryChunk(bytes)
    const dep = await approveAndIssue({ receiver: { via: 'oauth', scope: 'council', ...RECV }, action: 'deposit', researchId: STUDY }, { owner: async () => true })
    const m = await ingestArtifactManifest('council', { researchId: STUDY, title: 'synthetic',
      artifacts: [{ name: 'a.txt', type: 'application/octet-stream', sha: sha256(bytes), size: bytes.length, parts: [part.sha] }] },
      { grantId: dep.grant.grantId })
    manifestId = m.manifestId
    digest = manifestDigest(manifestId)!
  })
  afterAll(async () => { setBackend(undefined); await db?.$disconnect() })
  beforeEach(() => { owner.is = true })

  const issueBody = (over: Record<string, unknown> = {}) => ({
    receiverPlayerId: RECV.playerId, receiverClientId: RECV.clientId, researchId: STUDY, manifestSha: digest, ...over,
  })
  const principal = () => receiverPrincipal({ via: 'oauth', scope: 'council', ...RECV })!
  async function issueConfirmed(over: Record<string, unknown> = {}) {
    const res = await issue(post('/x', issueBody({ confirmAssignment: principal(), ...over })))
    return { res, json: await res.json() as { assignment?: { assignmentId: string; grantId: string }; error?: string } }
  }
  const consumeBody = (assignmentId: string) => ({ assignmentId, manifest: manifestId, name: 'a.txt' })

  it('issue: requires owner session, previews without confirmation, ignores shared token', async () => {
    owner.is = false
    const denied = await issue(post('/x', issueBody({ confirmAssignment: principal() }), SHARED))
    expect(denied.status).toBe(401)
    owner.is = true
    const preview = await issue(post('/x', issueBody()))
    expect(await preview.json()).toMatchObject({ preview: true, issued: false, receiverPrincipal: principal() })
    const wrong = await issue(post('/x', issueBody({ confirmAssignment: 'nope' })))
    expect((await wrong.json()).preview).toBe(true)
    // the action cannot be chosen from the body
    const { json } = await issueConfirmed({ action: 'execute' })
    expect(json.assignment).toMatchObject({ action: 'retrieve' })
  })

  it('consume: happy path, then replay refused (real unique key)', async () => {
    const { json } = await issueConfirmed()
    const tok = accessToken(RECV.playerId, RECV.clientId)
    const ok = await consume(post('/c', consumeBody(json.assignment!.assignmentId), tok))
    expect(ok.status).toBe(200)
    expect(Buffer.from(await ok.arrayBuffer()).equals(bytes)).toBe(true)
    const again = await consume(post('/c', consumeBody(json.assignment!.assignmentId), tok))
    expect(again.status).toBe(403)
  })

  it('consume: 8 concurrent consumers, exactly one wins', async () => {
    const { json } = await issueConfirmed()
    const tok = accessToken(RECV.playerId, RECV.clientId)
    const rs = await Promise.all(Array.from({ length: 8 }, () => consume(post('/c', consumeBody(json.assignment!.assignmentId), tok))))
    expect(rs.filter(r => r.status === 200)).toHaveLength(1)
    expect(rs.filter(r => r.status === 403)).toHaveLength(7)
    const rows = await db.boardSave.count({ where: { id: `assignment-consumed-${json.assignment!.grantId}` } })
    expect(rows).toBe(1)
  })

  it('consume: shared token, no token, read scope, wrong principal and body-claimed principal all fail closed', async () => {
    const { json } = await issueConfirmed()
    const id = json.assignment!.assignmentId
    expect((await consume(post('/c', consumeBody(id), SHARED))).status).toBe(401)
    expect((await consume(post('/c', consumeBody(id)))).status).toBe(401)
    expect((await consume(post('/c', consumeBody(id), accessToken(RECV.playerId, RECV.clientId, 'council:read')))).status).toBe(401)
    const other = accessToken('other-player', RECV.clientId)
    expect((await consume(post('/c', { ...consumeBody(id), principal: principal(), playerId: RECV.playerId }, other))).status).toBe(403)
    const otherClient = accessToken(RECV.playerId, 'other-client')
    expect((await consume(post('/c', consumeBody(id), otherClient))).status).toBe(403)
    // none of the refusals spent the assignment
    expect((await consume(post('/c', consumeBody(id), accessToken(RECV.playerId, RECV.clientId)))).status).toBe(200)
  })

  it('consume: revoked, expired, wrong digest, missing anchor, invalid signature', async () => {
    const tok = accessToken(RECV.playerId, RECV.clientId)
    // revoked
    const a = (await issueConfirmed()).json.assignment!
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: `artifact-revocation-${a.grantId}`, source: 'test',
      data: { kind: 'ledger', recordType: 'artifact-revocation', status: 'active', grantId: a.grantId } } })
    expect((await consume(post('/c', consumeBody(a.assignmentId), tok))).status).toBe(403)
    // expired (issued in the past)
    const past = await approveAndIssue({ receiver: { via: 'oauth', scope: 'council', ...RECV }, action: 'retrieve', researchId: STUDY,
      manifestSha: digest, ttlSeconds: 60, now: new Date(Date.now() - 3600_000) }, { owner: async () => true })
    expect((await consume(post('/c', consumeBody(past.assignment.assignmentId), tok))).status).toBe(403)
    // wrong digest
    const wrong = await issueConfirmed({ manifestSha: 'a'.repeat(64) })
    expect((await consume(post('/c', consumeBody(wrong.json.assignment!.assignmentId), tok))).status).toBe(403)
    // invalid signature: tamper the stored grant's signature
    const g = (await issueConfirmed()).json.assignment!
    const row = await db.boardSave.findFirst({ where: { docId: g.grantId }, orderBy: { seq: 'desc' } })
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: g.grantId, source: 'test',
      data: { ...(row!.data as object), signature: Buffer.alloc(64, 1).toString('base64') } } })
    expect((await consume(post('/c', consumeBody(g.assignmentId), tok))).status).toBe(403)
    // missing trust anchor
    const h = (await issueConfirmed()).json.assignment!
    const saved = process.env.FOUNDRY_GRANT_PUBLIC_KEY
    delete process.env.FOUNDRY_GRANT_PUBLIC_KEY
    const miss = await consume(post('/c', consumeBody(h.assignmentId), tok))
    process.env.FOUNDRY_GRANT_PUBLIC_KEY = saved
    expect([403, 503]).toContain(miss.status)
    expect((await consume(post('/c', consumeBody(h.assignmentId), tok))).status).toBe(200)
  })

  it('a forged second assignment naming a consumed grant cannot buy a second use', async () => {
    const a = (await issueConfirmed()).json.assignment!
    const tok = accessToken(RECV.playerId, RECV.clientId)
    expect((await consume(post('/c', consumeBody(a.assignmentId), tok))).status).toBe(200)
    const src = await db.boardSave.findFirst({ where: { docId: a.assignmentId }, orderBy: { seq: 'desc' } })
    const forgedId = 'artifact-assignment-001a-forgedforged01'
    const d = src!.data as Record<string, any>
    await db.boardSave.create({ data: { board: 'council', collection: 'records', docId: forgedId, source: 'test',
      data: { ...d, assignmentId: forgedId, assignment: { ...d.assignment, assignmentId: forgedId } } } })
    expect((await consume(post('/c', consumeBody(forgedId), tok))).status).toBe(403)
  })
})
