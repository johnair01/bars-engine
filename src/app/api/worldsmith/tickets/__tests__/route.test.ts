import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const dbm = vi.hoisted(() => ({ workTicket: { findUnique: vi.fn(), findFirst: vi.fn() } }))
vi.mock('@/lib/db', () => ({ db: dbm }))
const push = vi.hoisted(() => vi.fn())
vi.mock('@/lib/work/queue', () => ({ pushTicket: push }))

import { GET, POST, OPTIONS } from '../route'
import { signWorldsmithKey } from '@/lib/worldsmith/token'

const SHA = 'a'.repeat(64)
const proposal = (over: Record<string, unknown> = {}) => ({
  submissionId: 'sub-0123456789abcdef',
  parent: { workshop: 'steven-architecture-workshop-003', family: 'Heaven 019', key: 'hearth-hall', label: 'Heaven 019 hearth-hall', revision: { galleryJsSha: SHA } },
  dimensions: { scale: [1.2, 1, 1], envelopeM: [6, 4, 5] },
  components: [{ index: 2, name: 'roof', visible: false }],
  references: [{ id: 'cpic:0123456789abcdef', sha: SHA, label: 'heaven r29', kind: 'picture' }, { id: 'abar:la1a-bar-tea-timber', sha: SHA, label: 'tea timber' }],
  tags: ['museum'], proposedChanges: 'Open the front.', authorRuling: 'Keep the roofline.', generationBrief: '', ...over })
const req = (body: unknown, token: string | null) => ({ headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}), json: async () => body }) as never
const get = (q: string, token: string | null) => ({ headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}), nextUrl: { searchParams: new URLSearchParams(q) } }) as never

describe('/api/worldsmith/tickets', () => {
  let key: string
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.COUNCIL_MENU_TOKEN = 'a-long-enough-test-secret'
    key = signWorldsmithKey('admin-1')
    dbm.workTicket.findUnique.mockResolvedValue(null)
    push.mockImplementation(async (_db, t) => ({ created: true, ticket: { id: 'cmxticket1', state: t.state, lane: 'claude', title: t.title, createdAt: new Date('2026-12-10T20:00:00Z'), basis: t.basis } }))
  })

  it('answers the preflight for a sandboxed page', async () => {
    const r = await OPTIONS(); expect(r.status).toBe(204); expect(r.headers.get('access-control-allow-headers')).toMatch(/authorization/)
  })
  it('refuses a request with no key, and a Council token is not a key', async () => {
    expect((await POST(req(proposal(), null))).status).toBe(401)
    expect((await POST(req(proposal(), 'a-long-enough-test-secret'))).status).toBe(401)
    expect(push).not.toHaveBeenCalled()
  })
  it('files a held claude-lane ticket and answers its id, with the parent revision, references and ruling in the brief', async () => {
    const r = await POST(req(proposal(), key)); const b = await r.json()
    expect(r.status).toBe(201); expect(b.ticketId).toBe('cmxticket1'); expect(b.created).toBe(true)
    const t = push.mock.calls[0][1]
    expect(t.state).toBe('held'); expect(t.lanes).toEqual(['claude']); expect(t.sourceKey).toBe('worldsmith/arch/sub-0123456789abcdef')
    expect(t.brief).toContain(SHA); expect(t.brief).toContain('cpic:0123456789abcdef'); expect(t.brief).toContain('Keep the roofline.')
    expect(t.brief).toContain('cmxhw9rmm02782oehbx3n6e43')
    expect(t.basis.worldsmith.submittedBy).toBe('admin-1')
  })
  it('answers a retry with the ticket it already made', async () => {
    await POST(req(proposal(), key))
    const made = push.mock.calls[0][1]
    dbm.workTicket.findUnique.mockResolvedValue({ id: 'cmxticket1', state: 'held', lane: 'claude', title: made.title, basis: made.basis })
    const r = await POST(req(proposal(), key)); const b = await r.json()
    expect(r.status).toBe(200); expect(b.created).toBe(false); expect(b.ticketId).toBe('cmxticket1'); expect(push).toHaveBeenCalledTimes(1)
  })
  it('refuses the same submissionId with a different proposal', async () => {
    await POST(req(proposal(), key)); const made = push.mock.calls[0][1]
    dbm.workTicket.findUnique.mockResolvedValue({ id: 'cmxticket1', state: 'held', lane: 'claude', title: made.title, basis: made.basis })
    expect((await POST(req(proposal({ proposedChanges: 'Something else.' }), key))).status).toBe(409)
  })
  it('refuses a malformed reference id, a missing sha, and an empty proposal', async () => {
    expect((await POST(req(proposal({ references: [{ id: 'https://evil.example/x.png', sha: SHA }] }), key))).status).toBe(400)
    expect((await POST(req(proposal({ references: [{ id: 'cpic:0123456789abcdef', sha: 'x' }] }), key))).status).toBe(400)
    expect((await POST(req(proposal({ references: [], proposedChanges: '', authorRuling: '' }), key))).status).toBe(400)
    expect(push).not.toHaveBeenCalled()
  })
  it('reads back only tickets the workshop filed, by id', async () => {
    dbm.workTicket.findFirst.mockResolvedValue({ id: 'cmxticket1', state: 'held', lane: 'claude', title: 't', basis: { worldsmith: { digest: 'd', proposal: { a: 1 }, submittedBy: 'admin-1' } } })
    const r = await GET(get('id=cmxticket1', key)); const b = await r.json()
    expect(b.ticketId).toBe('cmxticket1'); expect(b.proposal).toEqual({ a: 1 })
    expect(dbm.workTicket.findFirst.mock.calls[0][0].where).toEqual({ id: 'cmxticket1', sourceKey: { startsWith: 'worldsmith/arch/' } })
    expect((await GET(get('id=cmxticket1', null))).status).toBe(401)
  })
})
