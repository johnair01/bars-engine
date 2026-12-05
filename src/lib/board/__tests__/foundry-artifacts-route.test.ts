import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../content-store'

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

describe('/api/board/foundry-artifacts and the chunk ingress it rests on (VRP-001B, HTTP level)', () => {
  const blobs = new Map<string, { bytes: Uint8Array; type: string }>()
  beforeEach(() => {
    rows.clear(); blobs.clear(); owner.signedIn = false
    process.env.COUNCIL_MENU_TOKEN = TOKEN
    rows.set('study', { data: { kind: 'research', path: 'council/research/study.md', body: '# S', status: 'draft' } })
    setBackend({
      name: 'memory',
      read: async key => { const b = blobs.get(key); return b ? { body: new ReadableStream({ start(c) { c.enqueue(b.bytes); c.close() } }), type: b.type } : null },
      write: async (key, bytes, type) => { blobs.set(key, { bytes, type }) },
    })
  })
  afterEach(() => setBackend(undefined))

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
    const made = await POST(call('POST', '', { token: TOKEN, body: { researchId: 'study', title: 't', artifacts: [art] } }))
    expect(made.status).toBe(200)
    const { manifestId } = await made.json()
    const back = await GET(call('GET', `?manifest=${manifestId}&name=a.bin`, { token: TOKEN }))
    expect(back.status).toBe(200)
    expect(hash(Buffer.from(await back.arrayBuffer()))).toBe(hash(bytes))
    expect(back.headers.get('X-Artifact-Sha256')).toBe(hash(bytes))
    expect((await GET(call('GET', `?manifest=${manifestId}&name=nope`, { token: TOKEN }))).status).toBe(404)
    // the board owner is a different tenant and does not see the council's manifest
    owner.signedIn = true
    expect((await GET(call('GET', `?manifest=${manifestId}`))).status).toBe(404)
    owner.signedIn = false
    expect((await POST(call('POST', '', { token: TOKEN, body: '{not json' }))).status).toBe(400)
    expect((await POST(call('POST', '', { token: TOKEN, body: [] }))).status).toBe(400)
    expect((await POST(call('POST', '', { token: TOKEN, body: { researchId: { x: 1 }, title: 't', artifacts: [art] } }))).status).toBe(400)
    expect((await POST(call('POST', '', { token: TOKEN, body: { researchId: 'study', title: 't', artifacts: 'x' } }))).status).toBe(400)
    for (const body of [{ classification: 'c', approval: 'approved', decisions: 'yes' }, { classification: 'c', approval: 5 }, { classification: 9 }, { classification: 'c', decisions: {} }]) {
      expect((await POST(call('POST', `?register=1&manifest=${manifestId}`, { token: TOKEN, body }))).status).toBe(400)
    }
    expect((await POST(call('POST', `?register=1&manifest=${manifestId}`, { token: TOKEN, body: { classification: 'c' } }))).status).toBe(200)
  })
})
