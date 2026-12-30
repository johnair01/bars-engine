import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'

// The ticket's contract (cmxp4cqax05szkv9nyci2but5) and Wendell's qualification on PR #1452 (2026-12-16):
// one recorded chat gives byte-identical answers on two clients; the same player resumes across clients; another
// player is denied; the Council's shared store never holds the play; a stale or concurrent pick is refused.
vi.mock('server-only', () => ({}))

/** The player's private rows (BetweenPrivate), with the unique key and the JSON-path compare the store relies on. */
const rows = vi.hoisted(() => new Map<string, { data: Record<string, unknown> }>())
const k = (w: { gardenId: string; playerId: string; key: string }) => `${w.gardenId}|${w.playerId}|${w.key}`
/** Postgres jsonb hands objects back with its own key order; the mock does the same (sorted) so a digest must not care. */
const jsonb = <T,>(v: T): T => JSON.parse(JSON.stringify(v), (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x)
vi.mock('@/lib/db', () => ({
  db: {
    boardSave: {},
    /** The board MCP now resolves council access for the signed-in player: these players are site admins. */
    player: { findUnique: async ({ where }: { where: { id: string } }) => ({ id: where.id, roles: [{ role: { key: 'admin' } }] }) },
    councilMember: { findUnique: async () => null },
    betweenPrivate: {
      findUnique: async ({ where }: { where: { gardenId_playerId_key: { gardenId: string; playerId: string; key: string } } }) => {
        const r = rows.get(k(where.gardenId_playerId_key)); return r ? { ...r, data: structuredClone(r.data) } : null
      },
      create: async ({ data }: { data: { gardenId: string; playerId: string; key: string; data: Record<string, unknown> } }) => {
        if (rows.has(k(data))) throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' })
        rows.set(k(data), { data: jsonb(data.data) }); return data
      },
      updateMany: async ({ where, data }: { where: { gardenId: string; playerId: string; key: string; data: { path: string[]; equals: string } }; data: { data: Record<string, unknown> } }) => {
        const r = rows.get(k(where))
        if (!r || r.data[where.data.path[0]] !== where.data.equals) return { count: 0 }
        r.data = jsonb(data.data); return { count: 1 }
      },
    },
  },
}))
vi.mock('@/lib/between/store', () => ({ ensureHome: async (playerId: string) => ({ home: { id: `home-${playerId}` } }) }))

/** The Council's shared store: the play must never reach it. */
const council = vi.hoisted(() => ({ writes: [] as unknown[] }))
vi.mock('@/lib/board/store', () => ({ latestDoc: async () => null }))
vi.mock('@/lib/board/session-write', () => ({
  sessionWrite: async (_db: unknown, ds: unknown[]) => { council.writes.push(...ds); return { written: [], same: 0, refused: [] } },
}))

import { POST } from '@/app/api/mcp/route'
import { createCode, exchangeCode } from '@/lib/mcp-oauth'
import { playSayFor, playReadFor } from '../store'
import { PLAY_CARD_URI } from '../card'
import { db } from '@/lib/db'

const ORIGIN = 'https://bars-engine.vercel.app'

/** The recorded chat: what the player said, and which tool the chatting model sent it to. */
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

function grant(playerId: string, clientId: string): string {
  const verifier = 'v'.repeat(43)
  const codeChallenge = createHash('sha256').update(verifier).digest('base64url')
  const redirectUri = `${clientId}/oauth/callback`
  const ex = exchangeCode(createCode({ clientId, redirectUri, codeChallenge }, playerId), verifier, clientId, redirectUri)
  if (!ex.ok) throw new Error(ex.description)
  return `Bearer ${ex.tokens.access_token}`
}

type RawResult = {
  content: { type?: string; text?: string }[]; isError: boolean
  structuredContent?: { kind?: string; game?: string; phase?: string; digest: string; refused?: string | null; link?: string; moves: { id: string }[]; changed?: boolean }
  _meta?: { ui?: { resourceUri?: string } }
}

async function rpc(authorization: string, method: string, params: Record<string, unknown> = {}) {
  const res = await POST(new NextRequest(`${ORIGIN}/api/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  }))
  return await res.json() as { result: RawResult & { contents?: { mimeType: string; text: string }[] }; error?: { message: string } }
}

async function call(authorization: string, tool: string, args: Record<string, unknown>) {
  const body = await rpc(authorization, 'tools/call', { name: tool, arguments: args })
  const raw = body.result
  const text = raw.content[0]?.text ?? ''
  return { line: `${raw.isError ? 'refused' : 'ok'} ${text}`, isError: raw.isError, text, raw }
}

/** Play the recorded chat, turn i going to clients[i % clients.length]; each pick carries the digest last seen. */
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

describe('the recorded chat, private to its player', () => {
  let gpt: string, claude: string, other: string
  beforeEach(() => {
    process.env.COUNCIL_MENU_TOKEN = 'menu'
    rows.clear(); council.writes.length = 0
    gpt = grant('player-a', 'https://chatgpt.com')
    claude = grant('player-a', 'https://claude.ai')
    other = grant('player-b', 'https://chatgpt.com')
  })

  it('gives byte-identical answers on two clients, and the same bytes when one player alternates clients', async () => {
    const onGpt = await replay([gpt]); rows.clear()
    const onClaude = await replay([claude]); rows.clear()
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

  it('denies another player: same game name, their own empty BAR, and the first player\'s digest is refused', async () => {
    const mine = await replay([gpt])
    const theirs = await call(other, 'play_read', { game: 'dinner' })
    expect(parse(theirs.line).phase).toBe('seed')
    expect(theirs.text).not.toContain('neighbours')
    const steal = await call(other, 'play_say', { game: 'dinner', say: '1', digest: parse(mine[9]).digest })
    expect(steal.isError).toBe(true)
    expect(parse(steal.line).refused).toContain('This BAR changed since you last saw it')
    expect(parse((await call(gpt, 'play_read', { game: 'dinner' })).line).phase).toBe('refined')
  })

  it('keeps the play out of the Council store and refuses the shared council token', async () => {
    await replay([gpt])
    expect(council.writes).toEqual([])
    expect([...rows.keys()]).toEqual(['home-player-a|player-a|play-dinner'])
    const shared = await call('Bearer menu', 'play_read', { game: 'dinner' })
    expect(shared.isError).toBe(true)
    expect(shared.text).toContain('needs a signed-in player')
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
    const unscoped = await call('Bearer menu', 'play_watch', { game: 'dinner' })
    expect(unscoped.isError).toBe(true)
    expect(unscoped.text).toContain('needs a signed-in player')
    const res = await rpc(gpt, 'resources/read', { uri: PLAY_CARD_URI })
    expect(res.result.contents?.[0]).toMatchObject({ mimeType: 'text/html;profile=mcp-app' })
    expect(res.result.contents?.[0].text).toContain('play_say')
  })

  it('declares MCP Apps metadata on UI tools and serves both ui:// cards with CSP through resources/list and resources/read', async () => {
    const listed = await rpc('Bearer menu', 'tools/list') as unknown as { result: { tools: { name: string; _meta?: Record<string, any> }[] } }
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

    const init = await rpc('Bearer menu', 'initialize', { protocolVersion: '2025-06-18' }) as unknown as { result: { capabilities: Record<string, any> } }
    expect(init.result.capabilities.extensions['io.modelcontextprotocol/ui']).toEqual({ mimeTypes: ['text/html;profile=mcp-app'] })

    const listedRes = await rpc('Bearer menu', 'resources/list') as unknown as { result: { resources: { uri: string; mimeType?: string; _meta?: Record<string, any> }[] } }
    const ui = listedRes.result.resources.filter((r) => r.uri.startsWith('ui://'))
    expect(ui.map((r) => r.uri)).toEqual(['ui://council-board/look-card.html', PLAY_CARD_URI, 'ui://council-board/board-view.html'])
    for (const resource of ui) {
      expect(resource.mimeType).toBe('text/html;profile=mcp-app')
      expect(resource._meta?.ui?.csp?.resourceDomains).toEqual(['https://bars-engine.vercel.app', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'])
      const body = await rpc('Bearer menu', 'resources/read', { uri: resource.uri }) as unknown as { result: { contents: { mimeType: string; text: string; _meta?: Record<string, any> }[] } }
      expect(body.result.contents[0].mimeType).toBe('text/html;profile=mcp-app')
      expect(body.result.contents[0]._meta?.ui?.csp?.resourceDomains).toEqual(['https://bars-engine.vercel.app', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'])
      expect(body.result.contents[0].text).toContain('window.McpExtApps=')
      expect(body.result.contents[0].text).toContain('new PostMessageTransport(window.parent, window.parent)')
      expect(body.result.contents[0].text).toContain('app.connect(transport)')
    }
    const play = await rpc('Bearer menu', 'resources/read', { uri: PLAY_CARD_URI }) as unknown as { result: { contents: { text: string }[] } }
    expect(play.result.contents[0].text).toContain("'play_say'")
  })

  it('refuses the second of two concurrent picks on the same state, and a stale pick', async () => {
    const deps = { db: db as never, home: async (p: string) => `home-${p}` }
    const start = await playReadFor('player-a', 'race', undefined, deps)
    if ('error' in start) throw new Error(start.error)
    const both = await Promise.all([
      playSayFor('player-a', 'race', '1', start.digest, 'gpt', deps),
      playSayFor('player-a', 'race', 'plant', start.digest, 'claude', deps),
    ])
    const won = both.filter((a) => !('error' in a) && !a.refused)
    expect(won).toHaveLength(1)
    const lost = both.find((a) => !('error' in a) && a.refused)!
    expect('refused' in lost && lost.refused).toContain('This BAR changed since you last saw it')
    const planted = await playReadFor('player-a', 'race', undefined, deps)
    if ('error' in planted) throw new Error(planted.error)
    expect(planted.phase).toBe('planted')
    const r1 = await playSayFor('player-a', 'race', '1: a walk', planted.digest, 'gpt', deps)
    const r2 = await playSayFor('player-a', 'race', '1: a swim', planted.digest, 'claude', deps)
    expect('refused' in r1 && r1.refused).toBeFalsy()
    expect('refused' in r2 && r2.refused).toContain('This BAR changed since you last saw it')
  })
})
