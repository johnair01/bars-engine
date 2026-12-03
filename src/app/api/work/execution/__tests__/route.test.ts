import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

/** The lib behind the route is faked, so every authorization answer here is what the route itself rules. */
const fake = vi.hoisted(() => ({
  submit: vi.fn(), claim: vi.fn(), heartbeat: vi.fn(), complete: vi.fn(),
  status: vi.fn(), logs: vi.fn(), cancel: vi.fn(), caps: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/work/execution', () => ({
  submitExecution: fake.submit, claimNextExecution: fake.claim, heartbeatExecution: fake.heartbeat,
  completeExecution: fake.complete, executionStatus: fake.status, executionLogs: fake.logs,
  cancelExecution: fake.cancel, executionCapabilities: fake.caps, LOG_CHUNK_BYTES: 16384,
}))
import { POST } from '../route'

const call = (token: string | null, body: unknown) => POST(
  new NextRequest('http://localhost/api/work/execution', {
    method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
  }))

const REQ = { repository: 'johnair01/bars-engine', commit: 'a'.repeat(40), profile: 'foundry-proof',
  argv: ['python3', 'proof_runner.py'], cwd: '.', timeout: 120, idempotencyKey: 'idempotency-key-0001' }

beforeEach(() => {
  process.env.COUNCIL_MENU_TOKEN = 'k'
  process.env.EXECUTION_BROKER_TOKEN = 'd'
  for (const fn of Object.values(fake)) fn.mockReset()
  fake.caps.mockReturnValue({ profiles: {}, limits: {} })
})

describe('POST /api/work/execution', () => {
  it('turns away an unauthenticated submitter and commands no execution', async () => {
    const r = await call(null, { action: 'submit', request: REQ })
    expect(r.status).toBe(401)
    expect(fake.submit).not.toHaveBeenCalled()
  })

  it('accepts an authenticated submit and answers the durable job id', async () => {
    fake.submit.mockResolvedValue({ job: { id: 'exec-1', state: 'queued' }, created: true })
    const r = await call('k', { action: 'submit', principal: 'thread:bridge', request: REQ })
    expect(r.status).toBe(201)
    const j = await r.json()
    expect(j.jobId).toBe('exec-1')
    expect(j.created).toBe(true)
    expect(fake.submit).toHaveBeenCalledWith({}, { principal: 'thread:bridge', raw: REQ, undertaking: undefined })
  })

  it('answers capabilities to any authenticated reader', async () => {
    fake.caps.mockReturnValue({ repository: 'x' })
    const r = await call('k', { action: 'capabilities' })
    expect(r.status).toBe(200)
    expect((await r.json()).repository).toBe('x')
  })

  it('fail-closes the drawer: no drawer token configured, no claim', async () => {
    delete process.env.EXECUTION_BROKER_TOKEN
    // even the council token counts for nothing here
    const r = await call('k', { action: 'claim' })
    expect(r.status).toBe(401)
    expect(fake.claim).not.toHaveBeenCalled()
  })

  it('the drawer claims, heartbeats and completes', async () => {
    fake.claim.mockResolvedValue({ id: 'exec-1', basis: {} })
    const c = await call('d', { action: 'claim' })
    expect((await c.json()).ok).toBe(true)
    fake.heartbeat.mockResolvedValue({ ok: true, cancelled: false })
    const h = await call('d', { action: 'heartbeat', id: 'exec-1', claimedBy: 'box', attempts: 1 })
    expect((await h.json()).ok).toBe(true)
    fake.complete.mockResolvedValue({ ok: true })
    const f = await call('d', { action: 'complete', id: 'exec-1', claimedBy: 'box', attempts: 1, receipt: {} })
    expect((await f.json()).ok).toBe(true)
  })

  it('a principal cannot pose as the drawer', async () => {
    const r = await call('k', { action: 'claim' })
    expect(r.status).toBe(401)
    expect(fake.claim).not.toHaveBeenCalled()
  })

  it('status and logs answer bounded slices and 404 a foreign job', async () => {
    fake.status.mockResolvedValue({ job: { state: 'terminal' }, request: REQ, receipt: null, receiptError: null })
    const s = await call('k', { action: 'status', id: 'exec-1' })
    expect(s.status).toBe(200)
    fake.status.mockResolvedValue(null)
    const m = await call('k', { action: 'status', id: 'exec-nope' })
    expect(m.status).toBe(404)
    fake.logs.mockResolvedValue({ text: 'abc', nextOffset: 3 })
    const l = await call('k', { action: 'logs', id: 'exec-1', stream: 'stderr', offset: 0, limit: 3 })
    expect((await l.json()).text).toBe('abc')
  })

  it('an unknown action is refused with the sentence', async () => {
    const r = await call('k', { action: 'root_shell' })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toMatch(/unknown action/)
  })
})
