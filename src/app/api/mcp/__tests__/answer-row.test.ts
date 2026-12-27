import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))

// A dynamically registered OAuth client: its id is a JWT, far longer than a `via` may be.
const jwt = vi.hoisted(() => ({ id: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${'eyJ0eXAiOiJjbGllbnQi'.repeat(20)}.sig` }))

// One open question with two options; `answered-1` already carries his answer, `settled-1` is resolved.
const store = vi.hoisted(() => ({ latestDoc: vi.fn() }))
vi.mock('@/lib/board/store', async (orig) => ({ ...(await orig<typeof import('@/lib/board/store')>()), latestDoc: store.latestDoc }))
const saves = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('@/lib/db', () => ({
  db: {
    boardSave: { create: saves.create },
    player: { findUnique: vi.fn(async () => ({ id: 'player-2', roles: [{ role: { key: 'admin' } }] })) },
    councilMember: { findUnique: vi.fn(async () => null) },
  },
}))
const work = vi.hoisted(() => ({ ticketFromSave: vi.fn(), wakePickupAfter: vi.fn(), readyDraftsAfterSave: vi.fn(), planFromStore: vi.fn() }))
vi.mock('@/lib/work/from-save', () => ({ ticketFromSave: work.ticketFromSave }))
vi.mock('@/lib/work/wake', () => ({ wakePickupAfter: work.wakePickupAfter }))
vi.mock('@/lib/board/ready-drafts', () => ({ readyDraftsAfterSave: work.readyDraftsAfterSave }))
vi.mock('@/lib/board/look-group-db', () => ({ planFromStore: work.planFromStore, carryAnswer: vi.fn(), groupTicket: vi.fn(), rehomeTickets: vi.fn() }))
vi.mock('@/lib/mcp-oauth', async (orig) => ({
  ...(await orig<typeof import('@/lib/mcp-oauth')>()),
  oauthConfigured: () => true,
  verifyAccessToken: (t: string) =>
    t === 'owner-token' ? { playerId: 'owner-1', clientId: 'claude.ai', scope: 'council' }
      : t === 'owner-read' ? { playerId: 'owner-1', clientId: 'claude.ai', scope: 'council:read' }
      : t === 'jwt-token' ? { playerId: 'owner-1', clientId: jwt.id, scope: 'council' }
      : t === 'other-token' ? { playerId: 'player-2', clientId: 'claude.ai', scope: 'council' } : null,
}))

import { createHash } from 'node:crypto'
import { POST } from '../route'

const KEY = 'test-council-key'
async function call(token: string, args: Record<string, unknown>) {
  const req = new NextRequest('http://localhost/api/mcp', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'answer_row', arguments: args } }),
  })
  const r = (await (await POST(req)).json()) as { result?: { content?: { text?: string }[]; isError?: boolean }; error?: { message: string } }
  const text = r.result?.content?.[0]?.text ?? r.error?.message ?? ''
  const isError = !!r.result?.isError || !!r.error
  return { isError, body: (isError ? {} : JSON.parse(text || '{}')) as Record<string, unknown>, text }
}

const PROOF = { artifactShown: true, quotedAuthority: 'Yes, take the box.' }
const QUESTION = { kind: 'questions', q: 'Where should the checks run?', options: [{ v: 'A', label: 'The box' }, { v: 'B', label: 'Railway' }] }

describe('answer_row', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    process.env.COUNCIL_MENU_TOKEN = KEY
    process.env.BOARD_OWNER_PLAYER_ID = 'owner-1'
    store.latestDoc.mockImplementation(async (_b: string, collection: string, docId: string) => {
      if (collection === 'rows') return docId === 'missing-1' ? null : QUESTION
      if (collection === 'questions') return docId === 'answered-1' ? { choice: 'B' } : null
      if (collection === 'resolved') return docId === 'questions--settled-1' ? { decision: 'composted' } : null
      return null
    })
    saves.create.mockResolvedValue({ receivedAt: new Date('2026-12-18T18:00:00.000Z') })
    work.planFromStore.mockResolvedValue(null)
    work.ticketFromSave.mockResolvedValue({ id: 't1', created: true, lane: 'claude', state: 'ready' })
  })

  it('saves his listed choice as a chat answer and starts the same work a board tap starts', async () => {
    const r = await call('owner-token', { id: 'open-1', choice: 'A', steer: 'The box already does Foundry checks.', ...PROOF })
    expect(r.isError).toBe(false)
    expect(r.body).toMatchObject({ id: 'open-1', choice: 'A', label: 'The box', via: 'chat:claude.ai', dry: false })
    expect(saves.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      board: 'council', collection: 'questions', docId: 'open-1', source: 'mcp:oauth:owner-1@claude.ai',
      data: expect.objectContaining({ choice: 'A', steer: 'The box already does Foundry checks.', via: 'chat:claude.ai' }),
    }) }))
    expect(work.ticketFromSave).toHaveBeenCalledWith(expect.anything(), 'council', 'questions', 'open-1', expect.objectContaining({ choice: 'A' }))
    expect(work.wakePickupAfter).toHaveBeenCalledWith('answer to open-1')
  })

  it('saves from an enrolled lane with a JWT client id as chat:<lane>', async () => {
    vi.stubEnv('GEMINI_LANE_PLAYER_ID', 'owner-1')
    vi.stubEnv('GEMINI_LANE_CLIENT_SHA256', createHash('sha256').update(jwt.id).digest('hex'))
    const r = await call('jwt-token', { id: 'open-1', choice: 'A', ...PROOF })
    vi.unstubAllEnvs()
    expect(r.isError).toBe(false)
    expect(r.body).toMatchObject({ via: 'chat:gemini', choice: 'A', dry: false })
    expect(saves.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      data: expect.objectContaining({ via: 'chat:gemini' }),
    }) }))
  })

  it('saves from a JWT client with no lane under a short label checkChatAnswer accepts', async () => {
    const r = await call('jwt-token', { id: 'open-1', choice: 'A', ...PROOF })
    expect(r.isError).toBe(false)
    expect(r.body.via).toBe(`chat:client-${createHash('sha256').update(jwt.id).digest('hex').slice(0, 12)}`)
  })

  it('a dry run checks the answer and writes nothing', async () => {
    const r = await call('owner-token', { id: 'open-1', choice: 'B', dry: true })
    expect(r.body).toMatchObject({ dry: true, choice: 'B', label: 'Railway' })
    expect(saves.create).not.toHaveBeenCalled()
  })

  it('refuses an agent token, another player and a read-only grant', async () => {
    for (const token of [KEY, 'other-token']) {
      const r = await call(token, { id: 'open-1', choice: 'A', ...PROOF })
      expect(r.isError).toBe(true)
      expect(r.text).toMatch(/board owner's own/)
    }
    expect((await call('owner-read', { id: 'open-1', choice: 'A', ...PROOF })).isError).toBe(true)
    expect(saves.create).not.toHaveBeenCalled()
  })

  it('refuses an invented option, an answered row, a settled row, a missing row and an empty answer', async () => {
    expect((await call('owner-token', { id: 'open-1', choice: 'Z', ...PROOF })).text).toMatch(/option not found/)
    expect((await call('owner-token', { id: 'answered-1', choice: 'A', ...PROOF })).text).toMatch(/already answered/)
    expect((await call('owner-token', { id: 'settled-1', choice: 'A', ...PROOF })).text).toMatch(/already settled/)
    expect((await call('owner-token', { id: 'missing-1', choice: 'A', ...PROOF })).text).toMatch(/not found/)
    expect((await call('owner-token', { id: 'open-1', ...PROOF })).isError).toBe(true)
    expect(saves.create).not.toHaveBeenCalled()
  })

  it('saves his quoted words, the shown attestation and a given via beside the answer', async () => {
    const r = await call('owner-token', { id: 'open-1', choice: 'A', via: 'chat:claude-code', ...PROOF })
    expect(r.body).toMatchObject({ via: 'chat:claude-code', dry: false })
    expect(saves.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      source: 'mcp:oauth:owner-1@claude.ai',
      data: expect.objectContaining({ via: 'chat:claude-code', quotedAuthority: 'Yes, take the box.', artifactShown: true }),
    }) }))
  })

  it('refuses his own sign-in without his words, without the card shown, or with a via that is not a chat', async () => {
    expect((await call('owner-token', { id: 'open-1', choice: 'A', artifactShown: true })).text).toMatch(/quotedAuthority/)
    expect((await call('owner-token', { id: 'open-1', choice: 'A', artifactShown: true, quotedAuthority: '  ' })).text).toMatch(/quotedAuthority/)
    expect((await call('owner-token', { id: 'open-1', choice: 'A', quotedAuthority: 'Yes' })).text).toMatch(/artifactShown/)
    expect((await call('owner-token', { id: 'open-1', choice: 'A', ...PROOF, via: 'board' })).text).toMatch(/via is chat/)
    expect(saves.create).not.toHaveBeenCalled()
  })
})
