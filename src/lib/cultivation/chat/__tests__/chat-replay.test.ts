import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('server-only', () => ({}))
const h = vi.hoisted(() => ({
  rows: new Map<string, { id: string; creatorId: string; rootId: string; type: string; visibility: string; inputs: string }>(),
  marks: new Map<string, { vibulonId: string }>(),
  born: 0,
  settled: 0,
  council: [] as unknown[],
}))
const boardAuth = vi.hoisted(() => ({ playerId: 'player-a' as string | null }))
vi.mock('@/lib/auth', () => ({ getCurrentPlayer: async () => boardAuth.playerId ? { id: boardAuth.playerId } : null }))
vi.mock('@/lib/vault-limits', () => ({ assertCanCreatePrivateDraft: async () => ({ ok: true }) }))
vi.mock('@/lib/economy/bar-mint', () => ({
  mintBarVibulon: async (_tx: unknown, { barId, playerId, source }: { barId: string; playerId: string; source?: string }) => {
    const src = source ?? 'bar_mint'
    if (src === 'cultivation_settlement') h.settled += 1; else h.born += 1
    const coinId = `${src}-coin-${barId}`
    h.marks.set(`${playerId}|${barId}|${src}`, { vibulonId: coinId })
    return coinId
  },
}))
vi.mock('@/lib/db', () => {
  const api = {
    boardSave: {},
    player: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, roles: [{ role: { key: 'admin' } }] }) },
    councilMember: { findUnique: async () => null },
    lensGoal: { findUnique: async () => null },
    customBar: {
      findUnique: async ({ where: { id } }: { where: { id: string } }) => h.rows.get(id) ?? null,
      findMany: async ({ where }: { where: { creatorId: string; rootId: string; id: { startsWith: string } } }) =>
        [...h.rows.values()].filter(r => r.creatorId === where.creatorId && r.rootId === where.rootId && r.id.startsWith(where.id.startsWith)),
      createMany: async ({ data: [r] }: { data: [typeof h.rows extends Map<string, infer R> ? R : never] }) => {
        if (h.rows.has(r.id)) return { count: 0 }
        h.rows.set(r.id, { ...r }); return { count: 1 }
      },
      updateMany: async ({ where, data }: { where: { id: string; creatorId: string; type: string; visibility: string; inputs: string }; data: { inputs: string } }) => {
        const r = h.rows.get(where.id)
        if (!r || r.creatorId !== where.creatorId || r.type !== where.type || r.visibility !== where.visibility || r.inputs !== where.inputs) return { count: 0 }
        h.rows.set(r.id, { ...r, ...data }); return { count: 1 }
      },
    },
    vibulonMark: {
      findFirst: async ({ where }: { where: { playerId: string; originId: string; originSource: string } }) =>
        h.marks.get(`${where.playerId}|${where.originId}|${where.originSource}`) ?? null,
    },
    async $transaction<T>(fn: (tx: unknown) => Promise<T>) { return fn(api) },
  }
  return { db: api }
})
vi.mock('@/lib/board/store', () => ({ latestDoc: async () => null }))
vi.mock('@/lib/board/session-write', () => ({
  sessionWrite: async (_db: unknown, ds: unknown[]) => { h.council.push(...ds); return { written: [], same: 0, refused: [] } },
}))

import { POST } from '@/app/api/mcp/route'
import { GET as playPageGet, POST as playPagePost } from '@/app/board/play/[game]/route'
import { createCode, exchangeCode, SCOPE, SCOPE_READ } from '@/lib/mcp-oauth'
import { db } from '@/lib/db'
import { playReadStored, playSayStored } from '../store'
import { PLAY_CARD_URI } from '../card'

const ORIGIN = 'https://bars-engine.vercel.app'
const MENU = 'menu-shared-council-token'
const OAUTH = 'independent-mcp-oauth-secret-for-tests-32plus'
const KEY = 'ab'.repeat(32)

const CHAT: { tool: 'play_read' | 'play_say'; text?: string; say?: string }[] = [
  { tool: 'play_read', text: "Hi, what's next? I'm frustrated with my week and I want some peace." },
  { tool: 'play_say', say: '1' },
  { tool: 'play_read', text: 'ok, what now?' },
  { tool: 'play_say', say: '1: a dinner where my neighbours finally meet' },
  { tool: 'play_say', say: '1: peace' },
  { tool: 'play_say', say: '2: frustrated' },
  { tool: 'play_say', say: 'I guess the integrating one?' },
  { tool: 'play_say', say: '5' },
  { tool: 'play_say', say: '1: my shoulders dropped when I listed what I already did' },
  { tool: 'play_say', say: '1' },
  { tool: 'play_read', text: "what's next?" },
]

function grant(playerId: string, clientId: string, scope: Parameters<typeof createCode>[2] = SCOPE): string {
  const verifier = 'v'.repeat(43)
  const codeChallenge = createHash('sha256').update(verifier).digest('base64url')
  const redirectUri = `${clientId}/oauth/callback`
  const ex = exchangeCode(createCode({ clientId, redirectUri, codeChallenge }, playerId, scope), verifier, clientId, redirectUri)
  if (!ex.ok) throw new Error(ex.description)
  return `Bearer ${ex.tokens.access_token}`
}

async function rpc(authorization: string, method: string, params: Record<string, unknown> = {}) {
  const res = await POST(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }))
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

type RawResult = {
  content: { type?: string; text?: string }[]; isError: boolean
  structuredContent?: { kind?: string; game?: string; phase?: string; digest: string; refused?: string | null; link?: string; moves: { id: string }[]; text?: string; changed?: boolean }
  _meta?: { ui?: { resourceUri?: string } }
}

async function call(authorization: string, tool: string, args: Record<string, unknown>) {
  const { body } = await rpc(authorization, 'tools/call', { name: tool, arguments: args })
  const raw = (body as { result: RawResult }).result
  const text = raw.content[0]?.text ?? ''
  return { line: `${raw.isError ? 'refused' : 'ok'} ${text}`, isError: raw.isError, text, raw }
}

async function replay(clients: string[], game = 'dinner'): Promise<string[]> {
  const seen: string[] = []
  let digest = ''
  for (const [i, turn] of CHAT.entries()) {
    const args = turn.tool === 'play_read' ? { game, text: turn.text } : { game, say: turn.say, digest }
    const r = await call(clients[i % clients.length], turn.tool, args)
    seen.push(r.line)
    digest = (JSON.parse(r.text) as { digest: string }).digest
  }
  return seen
}
const parse = (line: string) => JSON.parse(line.slice(line.indexOf(' ') + 1)) as { text: string; refused?: string; moves: { id: string }[]; phase: string; digest: string }

describe('the recorded chat, private to its player over native BARs', () => {
  let gpt: string, claude: string, other: string
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = MENU
    process.env.MCP_OAUTH_SECRET = OAUTH
    process.env.PLAYER_SESSION_SECRET = OAUTH
    process.env.MCP_PRIVATE_BAR_KEY = KEY
    h.rows.clear(); h.marks.clear(); h.born = 0; h.settled = 0; h.council.length = 0
    boardAuth.playerId = 'player-a'
    gpt = grant('player-a', 'https://chatgpt.com')
    claude = grant('player-a', 'https://claude.ai')
    other = grant('player-b', 'https://chatgpt.com')
  })

  it('gives byte-identical answers on two clients, and the same bytes when one player alternates clients', async () => {
    const onGpt = await replay([gpt]); h.rows.clear(); h.marks.clear()
    const onClaude = await replay([claude]); h.rows.clear(); h.marks.clear()
    const alternating = await replay([gpt, claude])
    expect(onClaude).toEqual(onGpt)
    expect(alternating).toEqual(onGpt)
    expect(onGpt).toHaveLength(CHAT.length)
    expect(parse(onGpt[0]).text.split('\n')).toEqual([
      'BAR "dinner": not planted yet.',
      'I heard: you feel Frustration (fire); you want Peace (earth).',
      "What's next:",
      '1. Plant this BAR',
      'Reply with a number. If the move asks a question, put your answer after the number, like "1: my answer".',
      expect.stringMatching(/^State [0-9a-f]{12}\.$/),
    ])
    expect(onGpt[6].startsWith('refused ')).toBe(true)
    expect(parse(onGpt[6]).refused).toBe('"I guess the integrating one?" names no move on the list. Pick one of the numbers below.')
    expect(parse(onGpt[6]).moves.map((m) => m.id)).toEqual(parse(onGpt[5]).moves.map((m) => m.id))
    expect(parse(onGpt[7]).text).toContain('You chose Integrate Gains.')
    expect(parse(onGpt[9]).phase).toBe('refined')
    expect(parse(onGpt[10]).text).toContain('This BAR is finished. You said: Yes, something moved toward it.')
  })

  it('advertises the same three play schemas in tools/list and whoami to every caller, and gates at call time', async () => {
    const full = gpt
    const readOnly = grant('player-a', 'https://chatgpt.com', SCOPE_READ)
    const callers = [`Bearer ${MENU}`, full, readOnly]
    const lists = await Promise.all(callers.map(async (authorization) => {
      const { status, body } = await rpc(authorization, 'tools/list')
      expect(status).toBe(200)
      const tools = ((body as { result: { tools: { name: string }[] } }).result.tools)
      return tools
    }))
    const playOf = (tools: { name: string }[]) => tools.filter((t) => ['play_read', 'play_say', 'play_record_reading'].includes(t.name))
    const expected = playOf(lists[1])
    expect(expected.map((t) => t.name).sort()).toEqual(['play_read', 'play_record_reading', 'play_say'])
    for (const tools of lists) expect(playOf(tools)).toEqual(expected)

    for (const [i, authorization] of callers.entries()) {
      const { status, body } = await rpc(authorization, 'tools/call', { name: 'whoami', arguments: {} })
      expect(status).toBe(200)
      const data = JSON.parse(((body as { result: { content: { text: string }[] } }).result.content[0].text)) as { tools: string[] }
      expect(data.tools).toEqual(lists[i].map((t) => t.name))
      expect(data.tools).toEqual(expect.arrayContaining(['play_read', 'play_say', 'play_record_reading']))
    }

    for (const tool of ['play_read', 'play_say', 'play_record_reading']) {
      const shared = await call(`Bearer ${MENU}`, tool, { game: 'dinner' })
      expect(shared.isError).toBe(true)
      expect(shared.text).toContain('signed-in player')
    }
    const roRead = await call(readOnly, 'play_read', { game: 'dinner' })
    expect(roRead.isError).toBe(true)
    expect(roRead.text).toContain('full player OAuth')
    for (const tool of ['play_say', 'play_record_reading']) {
      const res = await rpc(readOnly, 'tools/call', { name: tool, arguments: { game: 'dinner' } })
      expect(res.status).toBe(403)
    }
  })

  it('denies another player and refuses their shared digest', async () => {
    const mine = await replay([gpt])
    const theirs = await call(other, 'play_read', { game: 'dinner' })
    expect(parse(theirs.line).phase).toBe('seed')
    expect(theirs.text).not.toContain('neighbours')
    const steal = await call(other, 'play_say', { game: 'dinner', say: '1', digest: parse(mine[9]).digest })
    expect(steal.isError).toBe(true)
    expect(parse(steal.line).refused).toContain('This BAR changed since you last saw it')
    expect(parse((await call(gpt, 'play_read', { game: 'dinner' })).line).phase).toBe('refined')
  })

  it('stays out of the Council store, encrypts native BAR inputs and refuses shared and read-only tokens', async () => {
    await replay([gpt])
    expect(h.council).toEqual([])
    expect(h.rows.size).toBe(1)
    const row = [...h.rows.values()][0]
    expect(row.visibility).toBe('private')
    expect(row.type).toBe('bar')
    expect(row.inputs).not.toContain('neighbours')
    expect(row.inputs).not.toContain('shoulders')
    expect(h.born).toBe(1)
    const shared = await call(`Bearer ${MENU}`, 'play_read', { game: 'dinner' })
    expect(shared.isError).toBe(true)
    expect(shared.text).toContain('signed-in player')
    const readOnly = grant('player-a', 'https://chatgpt.com', SCOPE_READ)
    const ro = await call(readOnly, 'play_read', { game: 'dinner' })
    expect(ro.isError).toBe(true)
    expect(ro.text).toContain('full player OAuth')
  })

  it('answers the MCP App card with the exact text, the durable page link, and refuses stale or unoffered picks with the refreshed card', async () => {
    const first = await call(gpt, 'play_read', { game: 'dinner' })
    expect(first.raw._meta).toEqual({ ui: { resourceUri: PLAY_CARD_URI } })
    expect(first.raw.structuredContent).toMatchObject({ kind: 'play-card', game: 'dinner', phase: 'seed', refused: null })
    expect(first.raw.structuredContent?.link).toBe('https://bars-engine.vercel.app/board/play/dinner')
    expect(first.raw.content[1]?.text).toContain('/board/play/dinner')
    expect(JSON.parse(first.text).text).toContain('Plant this BAR')
    const digest = first.raw.structuredContent!.digest
    const planted = await call(gpt, 'play_say', { game: 'dinner', say: '1', digest })
    expect(planted.isError).toBe(false)
    expect(planted.raw._meta?.ui?.resourceUri).toBe(PLAY_CARD_URI)
    const now = planted.raw.structuredContent!
    expect(now.phase).toBe('planted')
    const stale = await call(gpt, 'play_say', { game: 'dinner', say: '1: a dinner', digest })
    expect(stale.isError).toBe(true)
    expect(stale.raw.structuredContent?.refused).toContain('This BAR changed since you last saw it')
    expect(stale.raw.structuredContent?.digest).toBe(now.digest)
    expect(stale.raw.structuredContent?.moves.map((m) => m.id)).toEqual(now.moves.map((m) => m.id))
    const unoffered = await call(gpt, 'play_say', { game: 'dinner', say: '99', digest: now.digest })
    expect(unoffered.isError).toBe(true)
    expect(unoffered.raw.structuredContent?.refused).toContain('names no move')
    expect(unoffered.raw.structuredContent?.digest).toBe(now.digest)

    // play_watch: the card checks for changes without saving, and the answer says whether the digest moved.
    const watched = await call(gpt, 'play_watch', { game: 'dinner', digest: now.digest })
    expect(watched.isError).toBe(false)
    expect(watched.raw._meta?.ui?.resourceUri).toBe(PLAY_CARD_URI)
    expect(watched.raw.structuredContent).toMatchObject({ game: 'dinner', phase: 'planted', changed: false })
    expect(watched.raw.structuredContent?.digest).toBe(now.digest)
    const moved = await call(gpt, 'play_watch', { game: 'dinner', digest })
    expect(moved.isError).toBe(false)
    expect(moved.raw.structuredContent?.changed).toBe(true)
    expect(moved.raw.structuredContent?.digest).toBe(now.digest)
    const ready = await call(gpt, 'play_watch', { game: 'dinner' })
    expect(ready.raw.structuredContent?.changed).toBe(true)
    const unscoped = await call(`Bearer ${MENU}`, 'play_watch', { game: 'dinner' })
    expect(unscoped.isError).toBe(true)
    expect(unscoped.text).toContain('needs a signed-in player')
    const res = await rpc(gpt, 'resources/read', { uri: PLAY_CARD_URI })
    const contents = (res.body as { result: { contents?: { mimeType: string; text: string }[] } }).result.contents
    expect(contents?.[0]).toMatchObject({ mimeType: 'text/html;profile=mcp-app' })
    expect(contents?.[0].text).toContain('play_say')
  })

  it('draws the same card on the authenticated durable page and gates it by player', async () => {
    const game = 'dinner'
    const ctx = { params: Promise.resolve({ game }) }
    const pageGet = () => playPageGet(new NextRequest(`${ORIGIN}/board/play/${game}`), ctx)
    const pagePost = (body: unknown) => playPagePost(new NextRequest(`${ORIGIN}/board/play/${game}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }), ctx)
    const embedded = (html: string) => JSON.parse(html.match(/const D=(.*?);\n/)![1]) as RawResult['structuredContent']

    const first = await call(gpt, 'play_read', { game })
    const firstView = first.raw.structuredContent!
    const firstPage = await pageGet()
    expect(firstPage.status).toBe(200)
    expect(embedded(await firstPage.text())).toEqual(firstView)

    const planted = await call(gpt, 'play_say', { game, say: '1', digest: firstView.digest })
    expect(planted.raw.structuredContent!.phase).toBe('planted')
    const afterPlant = await call(gpt, 'play_read', { game })
    const plantedView = afterPlant.raw.structuredContent!
    expect(plantedView.phase).toBe('planted')
    expect(embedded(await (await pageGet()).text())).toEqual(plantedView)

    const pageStale = await pagePost({ say: '1: a dinner', digest: firstView.digest })
    expect(pageStale.status).toBe(200)
    const pageStaleBody = await pageStale.json() as { isError: boolean; view: RawResult['structuredContent'] }
    const mcpStale = await call(gpt, 'play_say', { game, say: '1: a dinner', digest: firstView.digest })
    expect(pageStaleBody.isError).toBe(true)
    expect(pageStaleBody.view).toEqual(mcpStale.raw.structuredContent)

    boardAuth.playerId = 'player-b'
    const otherView = embedded(await (await pageGet()).text())!
    expect(otherView.phase).toBe('seed')
    expect(otherView.text).not.toContain('neighbours')
    expect(otherView.digest).not.toBe(plantedView.digest)

    boardAuth.playerId = null
    const redirect = await pageGet()
    expect(redirect.status).toBe(307)
    expect(redirect.headers.get('location')).toContain('/login?returnTo=')
    expect((await pagePost({ say: '1', digest: plantedView.digest })).status).toBe(401)
  })

  it('declares MCP Apps metadata on UI tools and serves every ui:// view with CSP through resources/list and resources/read', async () => {
    const listed = (await rpc(`Bearer ${MENU}`, 'tools/list')).body as unknown as { result: { tools: { name: string; _meta?: Record<string, any> }[] } }
    for (const name of ['play_read', 'play_say']) {
      const tool = listed.result.tools.find((t) => t.name === name)
      expect(tool?._meta?.ui).toMatchObject({ resourceUri: PLAY_CARD_URI })
      expect(tool?._meta?.['ui/resourceUri']).toBe(PLAY_CARD_URI)
    }
    expect(listed.result.tools.find((t) => t.name === 'show_look')?._meta?.ui?.resourceUri).toBe('ui://council-board/look-card.html')
    for (const name of ['read_rows', 'read_answers', 'list_open', 'decision_queue', 'close_read', 'close_say']) {
      const tool = listed.result.tools.find((t) => t.name === name)
      expect(tool?._meta?.ui).toMatchObject({ resourceUri: 'ui://council-board/board-view.html' })
      expect(tool?._meta?.['ui/resourceUri']).toBe('ui://council-board/board-view.html')
    }
    expect(listed.result.tools.find((t) => t.name === 'play_watch')?._meta?.ui).toMatchObject({ resourceUri: PLAY_CARD_URI })

    const init = (await rpc(`Bearer ${MENU}`, 'initialize', { protocolVersion: '2025-06-18' })).body as unknown as { result: { capabilities: Record<string, any> } }
    expect(init.result.capabilities.extensions['io.modelcontextprotocol/ui']).toEqual({ mimeTypes: ['text/html;profile=mcp-app'] })

    const listedRes = (await rpc(`Bearer ${MENU}`, 'resources/list')).body as unknown as { result: { resources: { uri: string; mimeType?: string; _meta?: Record<string, any> }[] } }
    const ui = listedRes.result.resources.filter((r) => r.uri.startsWith('ui://'))
    expect(ui.map((r) => r.uri)).toEqual(['ui://council-board/look-card.html', PLAY_CARD_URI, 'ui://council-board/board-view.html'])
    for (const resource of ui) {
      expect(resource.mimeType).toBe('text/html;profile=mcp-app')
      expect(resource._meta?.ui?.csp?.resourceDomains).toEqual(['https://bars-engine.vercel.app', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'])
      const body = (await rpc(`Bearer ${MENU}`, 'resources/read', { uri: resource.uri })).body as unknown as { result: { contents: { mimeType: string; text: string; _meta?: Record<string, any> }[] } }
      expect(body.result.contents[0].mimeType).toBe('text/html;profile=mcp-app')
      expect(body.result.contents[0]._meta?.ui?.csp?.resourceDomains).toEqual(['https://bars-engine.vercel.app', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'])
      expect(body.result.contents[0].text).toContain('window.McpExtApps=')
      expect(body.result.contents[0].text).toContain('new PostMessageTransport(window.parent, window.parent)')
      expect(body.result.contents[0].text).toContain('app.connect(transport)')
    }
    const play = (await rpc(`Bearer ${MENU}`, 'resources/read', { uri: PLAY_CARD_URI })).body as unknown as { result: { contents: { text: string }[] } }
    expect(play.result.contents[0].text).toContain("'play_say'")
  })

  it('refuses the second of two concurrent picks on the same state, and a stale pick', async () => {
    const d = db as unknown as Parameters<typeof playReadStored>[0]
    const start = await playReadStored(d, 'player-a', 'race')
    const both = await Promise.all([
      playSayStored(d, 'player-a', 'race', '1', start.digest),
      playSayStored(d, 'player-a', 'race', 'plant', start.digest),
    ])
    expect(both.filter(a => !a.refused)).toHaveLength(1)
    expect(both.find(a => a.refused)!.refused).toContain('This BAR changed since you last saw it')
    const planted = await playReadStored(d, 'player-a', 'race')
    expect(planted.phase).toBe('planted')
    const r1 = await playSayStored(d, 'player-a', 'race', 'q1: a walk', planted.digest)
    const r2 = await playSayStored(d, 'player-a', 'race', 'q1: a swim', planted.digest)
    expect(r1.refused).toBeFalsy()
    expect(r2.refused).toContain('This BAR changed since you last saw it')
  })

  it('persists paired readings and settles once through the MCP route without losing resume state', async () => {
    const game = 'specimen-route'
    const ratings = { wood: 0, earth: 0, fire: 0, metal: 0, water: 0 }
    const before = { satisfied: { ...ratings, water: 1 }, dissatisfied: { ...ratings, wood: 1, fire: 1, earth: 3, metal: 1 } }
    const after = { satisfied: { ...ratings, water: 4 }, dissatisfied: { ...ratings, earth: 1 } }
    let r = await call(gpt, 'play_read', { game })
    const step = async (say: string) => {
      const d = (JSON.parse(r.text) as { digest: string }).digest
      r = await call(claude, 'play_say', { game, say, digest: d })
      expect(r.isError).toBe(false)
    }
    await call(gpt, 'play_say', { game, say: 'plant', digest: (JSON.parse(r.text) as { digest: string }).digest })
    r = await call(claude, 'play_read', { game })
    const beforeReading = await call(claude, 'play_record_reading', { game, when: 'before', reading: before, digest: (JSON.parse(r.text) as { digest: string }).digest })
    expect(beforeReading.isError).toBe(false)
    r = beforeReading
    await step('q1: a life with poignance')
    await step('q2: poignance')
    await step('q4: apathy')
    await step('earth_water')
    await step('1: noticed the practice')
    await step('1')
    expect(parse(r.line).phase).toBe('refined')
    const afterReading = await call(gpt, 'play_record_reading', { game, when: 'after', reading: after, digest: (JSON.parse(r.text) as { digest: string }).digest })
    expect(afterReading.isError).toBe(false)
    const final = JSON.parse(afterReading.text) as { recorded?: { before?: unknown; after?: unknown; settlement?: { status?: string; coins?: number } }; barId?: string }
    expect(final.recorded?.before).toEqual(before)
    expect(final.recorded?.after).toEqual(after)
    expect(final.recorded?.settlement?.status).toBe('settled')
    expect(final.recorded?.settlement?.coins).toBe(1)
    expect(h.born).toBe(1)
    expect(h.settled).toBe(1)
    const resumed = await call(claude, 'play_read', { game })
    expect(parse(resumed.line).phase).toBe('refined')
    expect(resumed.text).toContain('This BAR is finished')
  })
})
