/**
 * Steven MVP (ticket cmy94xdzc0106jidjwxnji9zo): a fresh non-admin signs in through the board's OAuth flow, gets the
 * newcomer scope, and that token reads its own nine orientation steps with orientation_status. Each step counts only
 * when the player's own BARs show it; the walk counts only from a finished orientation quest link. list_tickets and
 * log_move stay refused.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { createHash } from 'node:crypto'

vi.mock('server-only', () => ({}))
const session = vi.hoisted(() => ({ player: null as null | Record<string, unknown> }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => session.player }))
// An in-memory customBar table: the only part of the database these tools touch.
const store = vi.hoisted(() => ({ bars: [] as Record<string, unknown>[] }))
vi.mock('@/lib/db', () => ({
  db: {
    customBar: {
      findMany: async (q: { where: { creatorId: string } }) =>
        store.bars.filter((b) => b.creatorId === q.where.creatorId && !b.archivedAt)
          .map((b) => ({ id: b.id, type: b.type ?? 'vibe', moveType: b.moveType ?? null, campaignRef: b.campaignRef ?? null, strandMetadata: b.strandMetadata ?? null })),
      create: async (q: { data: Record<string, unknown> }) => { store.bars.push({ ...q.data }); return { id: q.data.id } },
    },
  },
}))
vi.mock('@/lib/council/access', async (orig) => ({
  ...(await orig<typeof import('@/lib/council/access')>()),
  resolveCouncilAccess: async () => null,
}))

import { GET as authorizeGet, POST as authorizePost } from '@/app/api/mcp/oauth/authorize/route'
import { POST as registerPost } from '@/app/api/mcp/oauth/register/route'
import { POST as tokenPost } from '@/app/api/mcp/oauth/token/route'
import { POST as mcpPost } from '@/app/api/mcp/route'
import { ORIENTATION_STEPS } from '../steps'
import { callOrientationWalk, orientationStatus, WALK_SOURCE, type OrientationBar } from '../checks'
import { ORIENTATION_QUEST, packQuestState, readQuestWalk } from '../quest-walk'
import { NEWCOMER_TOOLS, toolAllowedFor } from '@/lib/mcp-oauth'

const ORIGIN = 'https://board.test'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'a'.repeat(43) + 'b'.repeat(20)
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')
const STEVEN = { id: 'p-steven', name: 'Steven', roles: [] }

const finished = () => packQuestState({ quest: 'orientation-ch1', version: '0.1.0', at: 'end', vars: {}, times: 0, done: [...ORIENTATION_QUEST.stops] })
const bar = (over: Partial<OrientationBar> & { id: string }): OrientationBar => ({ type: 'vibe', moveType: null, campaignRef: null, strandMetadata: null, ...over })

beforeEach(() => {
  process.env.BARS_PUBLIC_URL = ORIGIN
  process.env.COUNCIL_MENU_TOKEN = 'council-key'
  delete process.env.MCP_OAUTH_SECRET
  session.player = STEVEN
  store.bars = []
})

async function newcomerToken(): Promise<{ access_token: string; scope: string }> {
  const reg = await registerPost(new Request(`${ORIGIN}/api/mcp/oauth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT] }),
  }))
  const clientId = ((await reg.json()) as { client_id: string }).client_id
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: CHALLENGE,
    code_challenge_method: 'S256', state: 'st1', resource: `${ORIGIN}/api/mcp`,
  })
  const html = await (await authorizeGet(new NextRequest(`${ORIGIN}/api/mcp/oauth/authorize?${q}`))).text()
  const request = /name="request" value="([^"]+)"/.exec(html)![1]
  const form = (url: string, data: Record<string, string>) =>
    new NextRequest(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN }, body: new URLSearchParams(data).toString() })
  const done = await authorizePost(form(`${ORIGIN}/api/mcp/oauth/authorize`, { request, decision: 'approve_newcomer' }))
  const code = new URL(done.headers.get('location')!).searchParams.get('code')!
  const tokenRes = await tokenPost(form(`${ORIGIN}/api/mcp/oauth/token`, {
    grant_type: 'authorization_code', code, code_verifier: VERIFIER, client_id: clientId, redirect_uri: REDIRECT,
  }))
  return (await tokenRes.json()) as { access_token: string; scope: string }
}

const call = async (token: string, name: string, args: Record<string, unknown> = {}) => {
  const res = await mcpPost(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } }),
  }))
  const body = (await res.json()) as { result?: { content: { text: string }[]; isError: boolean }; error?: { code: number } }
  // A refusal answers a plain line, not JSON.
  return { status: res.status, body, value: body.result && !body.result.isError ? JSON.parse(body.result.content[0].text) : null }
}

describe('a newcomer reads their own orientation through the MCP', () => {
  it('signs in as newcomer, answers whoami as the new player and orientation_status with all nine steps', async () => {
    const token = await newcomerToken()
    expect(token.scope).toBe('newcomer')
    const me = await call(token.access_token, 'whoami')
    expect(me.status).toBe(200)
    expect(me.value.player).toBe('p-steven')
    expect(me.value.tools).toEqual(expect.arrayContaining(['orientation_status', 'orientation_walk']))
    const status = await call(token.access_token, 'orientation_status')
    expect(status.status).toBe(200)
    expect(status.value.player).toBe('p-steven')
    expect(status.value.steps.map((s: { id: string }) => s.id)).toEqual(ORIENTATION_STEPS.map((s) => s.id))
    expect(status.value.done).toBe(0)
    expect(status.value.steps.every((s: { done: boolean; how?: string }) => !s.done && s.how)).toBe(true)
  })

  it('marks a step done only when one of the player\'s own BARs shows it', async () => {
    store.bars.push(
      { id: 'b-wake', creatorId: 'p-steven', moveType: 'wakeUp' },
      { id: 'b-other', creatorId: 'p-someone', moveType: 'openUp', type: 'quest' },
    )
    const token = await newcomerToken()
    const { value } = await call(token.access_token, 'orientation_status')
    const byId = Object.fromEntries(value.steps.map((s: { id: string }) => [s.id, s]))
    expect(byId['wake-up']).toMatchObject({ done: true, bar: 'b-wake' })
    expect(byId['first-bar']).toMatchObject({ done: true, bar: 'b-wake' })
    expect(byId['open-up'].done).toBe(false)
    expect(byId['own-quest'].done).toBe(false)
    expect(value.done).toBe(2)
  })

  it('still refuses list_tickets and log_move to a newcomer token', async () => {
    const token = await newcomerToken()
    for (const name of ['list_tickets', 'log_move']) {
      const r = await call(token.access_token, name)
      expect(r.status, name).toBe(403)
      expect(r.body.error!.code).toBe(-32003)
    }
  })

  it('counts the walk from a finished quest link, once, and refuses one that stops short', async () => {
    const token = await newcomerToken()
    const short = packQuestState({ quest: 'orientation-ch1', version: '0.1.0', at: 'farm.till', vars: {}, times: 0, done: ['field', 'court'] })
    const refused = await call(token.access_token, 'orientation_walk', { link: `${ORIGIN}/live/orientation-quest-001/village.html#oq=${short}` })
    expect(refused.body.result!.isError).toBe(true)
    expect(store.bars).toHaveLength(0)
    const walked = await call(token.access_token, 'orientation_walk', { link: `${ORIGIN}/live/orientation-quest-001/village.html#oq=${finished()}` })
    expect(walked.value.recorded).toBe(true)
    expect(store.bars).toHaveLength(1)
    expect(store.bars[0].creatorId).toBe('p-steven')
    expect(walked.value.steps.find((s: { id: string }) => s.id === 'walk-the-game').done).toBe(true)
    // The walk BAR is not the player's first BAR.
    expect(walked.value.steps.find((s: { id: string }) => s.id === 'first-bar').done).toBe(false)
    const again = await call(token.access_token, 'orientation_walk', { link: `#oq=${finished()}` })
    expect(again.value.recorded).toBe(false)
    expect(store.bars).toHaveLength(1)
  })
})

describe('orientationStatus works each step out from the BARs', () => {
  it('finishes when every step has a BAR behind it', () => {
    const walk = JSON.stringify({ provenance: { source: WALK_SOURCE, orientationWalk: { link: `#oq=${finished()}` } } })
    const s = orientationStatus([
      bar({ id: 'w', moveType: 'wakeUp' }), bar({ id: 'o', moveType: 'openUp' }), bar({ id: 'c', moveType: 'cleanUp' }),
      bar({ id: 'g', moveType: 'growUp' }), bar({ id: 's', moveType: 'showUp' }), bar({ id: 'q', type: 'quest', campaignRef: 'q' }),
      bar({ id: 'walk', strandMetadata: walk }),
    ])
    expect(s.finished).toBe(true)
    expect(s.done).toBe(9)
  })

  it('does not count a campaign that names someone else\'s BAR, or a walk BAR whose link does not reach the end', () => {
    const fake = JSON.stringify({ provenance: { source: WALK_SOURCE, orientationWalk: { link: '#oq=nope' } } })
    const s = orientationStatus([bar({ id: 'x', campaignRef: 'someone-elses-bar' }), bar({ id: 'y', strandMetadata: fake })])
    const byId = Object.fromEntries(s.steps.map((x) => [x.id, x]))
    expect(byId['own-campaign'].done).toBe(false)
    expect(byId['walk-the-game'].done).toBe(false)
  })
})

describe('readQuestWalk reads the quest page\'s saved link', () => {
  it('takes a whole address, the #oq= part or the packed state alone', () => {
    for (const link of [`https://x.test/live/orientation-quest-001/village.html#oq=${finished()}`, `#oq=${finished()}`, finished()])
      expect(readQuestWalk(link).ok, link).toBe(true)
  })

  it('refuses another quest, an unknown version, an unfinished walk and a skipped stop', () => {
    const p = (over: Record<string, unknown>) => packQuestState({ quest: 'orientation-ch1', version: '0.1.0', at: 'end', vars: {}, times: 0, done: [...ORIENTATION_QUEST.stops], ...over })
    expect(readQuestWalk(p({ quest: 'other' })).ok).toBe(false)
    expect(readQuestWalk(p({ version: '9.9.9' })).ok).toBe(false)
    expect(readQuestWalk(p({ at: 'stone.feel' })).ok).toBe(false)
    expect(readQuestWalk(p({ done: ['field', 'court', 'gate', 'bell', 'farm', 'hollow'] })).ok).toBe(false)
    expect(readQuestWalk('').ok).toBe(false)
  })
})

describe('the newcomer tool list', () => {
  it('holds the orientation tools and leaves log_move and board reads out', () => {
    expect(NEWCOMER_TOOLS).toEqual(expect.arrayContaining(['whoami', 'create_custom_bar', 'orientation_status', 'orientation_walk']))
    for (const tool of ['log_move', 'list_tickets', 'read_ticket']) expect(toolAllowedFor('newcomer', tool), tool).toBe(false)
  })

  it('refuses orientation_walk to a token with no player behind it', async () => {
    const r = await callOrientationWalk({ link: finished() }, { via: 'council-token' })
    expect(r.isError).toBe(true)
  })
})
