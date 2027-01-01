import { createHash, generateKeyPairSync, sign as signBytes, type KeyObject } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../content-store'
import { grantPayload, type ArtifactGrant } from '../foundry-artifact-authority'

vi.mock('server-only', () => ({}))
const owner = vi.hoisted(() => ({ signedIn: false }))
vi.mock('@/lib/board/owner', () => ({ isBoardOwner: async () => owner.signedIn }))
const rows = vi.hoisted(() => new Map<string, { data: unknown }>())
vi.mock('@/lib/db', () => ({
  db: {
    boardSave: {
      findFirst: async ({ where }: { where: { docId: string } }) => rows.get(where.docId) ?? null,
      create: async ({ data }: { data: { docId: string; data: unknown } }) => rows.set(data.docId, { data: data.data }),
    },
  },
}))

import { GET, POST } from '@/app/api/board/foundry-artifacts/route'
import { POST as CHUNK, GET as CHUNK_GET } from '@/app/api/board/foundry-files/route'

const TOKEN = 'test-council-token'
const url = (q = '') => `http://localhost/api/board/foundry-artifacts${q}`
const call = (method: 'GET' | 'POST', q: string, opts: { token?: string; body?: unknown } = {}) =>
  new NextRequest(url(q), { method, headers: opts.token ? { Authorization: `Bearer ${opts.token}` } : {},
    ...(opts.body === undefined ? {} : { body: typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body) }) })
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex')

let privateKey: KeyObject
let publicPem: string
let grantSeq = 0
function issueGrant(overrides: Partial<ArtifactGrant> = {}) {
  grantSeq += 1
  const grant: ArtifactGrant = {
    grantId: `artifact-grant-route-${String(grantSeq).padStart(4, '0')}`,
    principal: 'worker-ash', issuer: 'council-owner', audience: 'council-board',
    actions: ['deposit', 'associate', 'retrieve'], researchId: 'study', manifestSha: null,
    notBefore: '2026-01-01T00:00:00.000Z', expiresAt: '2027-01-01T00:00:00.000Z', revokedAt: null,
    ...overrides,
  }
  const signature = signBytes(null, grantPayload(grant), privateKey).toString('base64')
  rows.set(grant.grantId, { data: { kind: 'ledger', recordType: 'artifact-grant', grantId: grant.grantId, grant, signature,
    path: `council/ledger/${grant.grantId}.json`, body: 'grant' } })
  return grant.grantId
}

describe('/api/board/foundry-artifacts and the chunk ingress it rests on (VRP-001B, HTTP level)', () => {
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
    rows.clear(); blobs.clear(); owner.signedIn = false; grantSeq = 0
    process.env.COUNCIL_MENU_TOKEN = TOKEN
    process.env.FOUNDRY_GRANT_ISSUER = 'council-owner'
    process.env.FOUNDRY_GRANT_PUBLIC_KEY = publicPem
    process.env.FOUNDRY_ARTIFACT_AUDIENCE = 'council-board'
    rows.set('study', { data: { kind: 'research', path: 'council/research/study.md', body: '# S', status: 'draft' } })
    setBackend({
      name: 'memory',
      read: async key => { const b = blobs.get(key); return b ? { body: new ReadableStream({ start(c) { c.enqueue(b.bytes); c.close() } }), type: b.type } : null },
      write: async (key, bytes, type) => { blobs.set(key, { bytes, type }) },
    })
  })
  afterEach(() => {
    setBackend(undefined)
    vi.useRealTimers()
  })

  it('answers 401 to every verb with no token, a wrong token, or no sign-in', async () => {
    for (const [fn, req] of [
      [POST, call('POST', '', { body: {} })], [POST, call('POST', '', { token: 'wrong', body: {} })],
      [POST, call('POST', '?register=1&manifest=x', { body: {} })], [GET, call('GET', '?manifest=x')], [GET, call('GET', '?manifest=x&name=a')],
    ] as const) expect((await fn(req)).status).toBe(401)
    expect((await CHUNK(new NextRequest('http://localhost/api/board/foundry-files?chunk=1', { method: 'POST', body: 'abc' }))).status).toBe(401)
    expect((await CHUNK_GET(new NextRequest('http://localhost/api/board/foundry-files?file=x'))).status).toBe(401)
  })

  it('carries original bytes over HTTP: chunk deposit, manifest, byte readback, and 400 (not 503) for malformed input', async () => {
    const bytes = Buffer.from('original-bytes-'.repeat(50))
    const dep = await CHUNK(new NextRequest(`http://localhost/api/board/foundry-files?chunk=1&sha=${hash(bytes)}`, {
      method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: new Uint8Array(bytes) }))
    expect(dep.status).toBe(200)
    const art = { name: 'a.bin', type: 'application/octet-stream', sha: hash(bytes), size: bytes.length, parts: [hash(bytes)] }
    const depositGrant = issueGrant({ actions: ['deposit'] })
    // Possession of the token and a well-formed manifest is not deposit authority.
    expect((await POST(call('POST', '', { token: TOKEN, body: { researchId: 'study', title: 't', artifacts: [art] } }))).status).toBe(403)
    const made = await POST(call('POST', '', { token: TOKEN, body: { researchId: 'study', title: 't', artifacts: [art], grantId: depositGrant } }))
    expect(made.status).toBe(200)
    const { manifestId } = await made.json()
    const digest = manifestId.slice('foundry-manifest-'.length)
    const retrieveGrant = issueGrant({ actions: ['retrieve'], manifestSha: digest })
    const back = await GET(call('GET', `?manifest=${manifestId}&name=a.bin&grant=${retrieveGrant}`, { token: TOKEN }))
    expect(back.status).toBe(200)
    expect(hash(Buffer.from(await back.arrayBuffer()))).toBe(hash(bytes))
    expect(back.headers.get('X-Artifact-Sha256')).toBe(hash(bytes))
    expect((await GET(call('GET', `?manifest=${manifestId}&name=a.bin`, { token: TOKEN }))).status).toBe(403)
    expect((await GET(call('GET', `?manifest=${manifestId}&name=nope&grant=${retrieveGrant}`, { token: TOKEN }))).status).toBe(404)
    // the board owner is a different tenant and does not see the council's manifest
    owner.signedIn = true
    expect((await GET(call('GET', `?manifest=${manifestId}&grant=${retrieveGrant}`))).status).toBe(404)
    owner.signedIn = false
    expect((await POST(call('POST', '', { token: TOKEN, body: '{not json' }))).status).toBe(400)
    expect((await POST(call('POST', '', { token: TOKEN, body: [] }))).status).toBe(400)
    expect((await POST(call('POST', '', { token: TOKEN, body: { researchId: { x: 1 }, title: 't', artifacts: [art], grantId: depositGrant } }))).status).toBe(400)
    expect((await POST(call('POST', '', { token: TOKEN, body: { researchId: 'study', title: 't', artifacts: 'x', grantId: depositGrant } }))).status).toBe(400)
    const associateGrant = issueGrant({ actions: ['associate'], manifestSha: digest })
    for (const body of [{ classification: 'c', approval: 'approved', decisions: 'yes' }, { classification: 'c', approval: 5 }, { classification: 9 }, { classification: 'c', decisions: {} }]) {
      expect((await POST(call('POST', `?register=1&manifest=${manifestId}`, { token: TOKEN, body: { ...body, grantId: associateGrant } }))).status).toBe(400)
    }
    expect((await POST(call('POST', `?register=1&manifest=${manifestId}`, { token: TOKEN, body: { classification: 'c' } }))).status).toBe(403)
    expect((await POST(call('POST', `?register=1&manifest=${manifestId}`, { token: TOKEN, body: { classification: 'c', grantId: associateGrant } }))).status).toBe(200)
  })
})
