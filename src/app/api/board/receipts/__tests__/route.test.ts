import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({ boardSave: { create: vi.fn() } }))
const store = vi.hoisted(() => ({ latestDoc: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: dbm }))
vi.mock('@/lib/board/store', () => store)

import { GET, POST } from '../route'

const SHA = '0b61617873a8e202041156a90a11062628b24d21'
const get = (authorization: string | null, query = `sha=${SHA}`) => ({
  nextUrl: { searchParams: new URLSearchParams(query) },
  headers: new Headers(authorization ? { authorization } : {}),
}) as never
const post = (authorization: string | null, body: unknown) => ({
  nextUrl: { searchParams: new URLSearchParams() },
  headers: new Headers(authorization ? { authorization } : {}),
  json: async () => body,
}) as never
const clean = { sha: SHA, passed: 101, failed: 0, skipped: 0, seconds: 151.6 }

describe('/api/board/receipts', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.COUNCIL_MENU_TOKEN = 'menu'
  })

  it('refuses a missing or wrong token, and a write with the token only in the URL', async () => {
    expect((await GET(get(null))).status).toBe(401)
    expect((await POST(post('Bearer nope', clean))).status).toBe(401)
    expect((await POST(post(null, clean))).status).toBe(401)
  })

  it('stores a receipt on its own board, so the Council Board never reads it', async () => {
    const res = await POST(post('Bearer menu', clean))
    expect(res.status).toBe(201)
    const data = dbm.boardSave.create.mock.calls[0][0].data
    expect(data.board).toBe('browser-receipts')
    expect(data.collection).toBe('receipts')
    expect(data.docId).toBe(SHA)
    expect(data.recordedAt).toBeInstanceOf(Date)
    expect(data.data).toMatchObject(clean)
  })

  it('refuses a malformed receipt', async () => {
    for (const bad of [{ ...clean, sha: 'abc' }, { ...clean, failed: -1 }, { ...clean, skipped: 'none' }, { ...clean, seconds: undefined }, null]) {
      expect((await POST(post('menu', bad))).status).toBe(400)
    }
    expect(dbm.boardSave.create).not.toHaveBeenCalled()
  })

  it('answers the receipt for a sha, 404 when none, 400 for a bad sha', async () => {
    store.latestDoc.mockResolvedValueOnce(clean)
    expect((await (await GET(get('menu'))).json()).receipt.passed).toBe(101)
    expect(store.latestDoc).toHaveBeenCalledWith('browser-receipts', 'receipts', SHA)
    store.latestDoc.mockResolvedValueOnce(null)
    expect((await GET(get('menu'))).status).toBe(404)
    expect((await GET(get('menu', 'sha=zzz'))).status).toBe(400)
  })

  /* Foundry Bridge 003: the same door, with the fields a browser run adds. The four numbers above stay where
     council/tools/browser_gate.py reads them. */
  const rich = {
    ...clean,
    operation: 'browser-verify',
    verdict: 'pass',
    exitCode: 0,
    ticketId: 'cmx6czhv901j3i0pd3w5ikgn6',
    manifestSha256: 'a'.repeat(64),
    modelTokens: 0,
    assertions: [{ name: 'owner-farm-desktop #1 goto', status: 'pass' }],
    evidence: [{ viewport: 'desktop', sha256: 'b'.repeat(64), bytes: 1024, shot: 'shots/owner-farm-desktop.png' }],
  }

  it('stores the extended receipt a browser run posts, keeping the numbers the merge gate reads', async () => {
    const res = await POST(post('Bearer menu', rich))
    expect(res.status).toBe(201)
    const data = dbm.boardSave.create.mock.calls[0][0].data
    expect(data.board).toBe('browser-receipts')
    expect(data.data).toMatchObject({
      sha: SHA, passed: 101, failed: 0, skipped: 0, seconds: 151.6,
      operation: 'browser-verify', verdict: 'pass', exitCode: 0, modelTokens: 0,
    })
    expect(data.data.assertions).toEqual([{ name: 'owner-farm-desktop #1 goto', status: 'pass' }])
    expect(data.data.evidence[0].sha256).toBe('b'.repeat(64))
  })

  it('refuses a malformed extended field rather than storing half a receipt', async () => {
    const bad = [
      { ...rich, verdict: 'great' },
      { ...rich, exitCode: 999 },
      { ...rich, operation: '' },
      { ...rich, manifestSha256: 'nope' },
      { ...rich, modelTokens: -1 },
      { ...rich, assertions: [{ name: '', status: 'pass' }] },
      { ...rich, assertions: [{ name: 'ok', status: 'maybe' }] },
      { ...rich, evidence: [{ viewport: 'desktop', sha256: 'nope', bytes: 1, shot: 'x.png' }] },
      { ...rich, evidence: [{ viewport: 'desktop', sha256: 'c'.repeat(64), bytes: 1 }] },
    ]
    for (const body of bad) {
      vi.resetAllMocks()
      expect((await POST(post('Bearer menu', body))).status).toBe(400)
      expect(dbm.boardSave.create).not.toHaveBeenCalled()
    }
  })
})
