/**
 * The BAR play card on the MCP transport: play_read, play_say and play_watch answer with the card's structuredContent, the
 * MCP App resource uri and the durable /board/play/<game> link. The card's resources/list and resources/read are served
 * by the route's MCP Apps registration (src/lib/mcp/apps-resources.ts).
 *
 * The card is a view over the same playReadFor/playSayFor engine and digest guard the plain tools use, so the card
 * and a cardless client see the same state, offers, text and refusals. Everything else goes to the board route.
 */
import { NextRequest, NextResponse } from 'next/server'
import { MCP_CORS_HEADERS } from '@/lib/mcp/cors'
import { db } from '@/lib/db'
import { authorStamp } from '@/lib/board/author'
import { PLAY_CARD_URI, playCardView } from '@/lib/cultivation/chat/card'
import { workLoopGate } from '@/lib/mcp/work-gate'
import {
  META_VERSION, MODERN_VERSIONS, authenticate, bad, byOf, rpcResult, text, toolAllowedForWho,
  type Principal, type RpcId, type ToolResult,
} from '@/lib/mcp/council-route-core'

type Delegate = (req: NextRequest) => Promise<NextResponse>
type CardToolResult = {
  content: ToolResult['content']
  isError: boolean
  structuredContent?: Record<string, unknown>
  _meta?: Record<string, unknown>
}

const withCors = (res: NextResponse): NextResponse => {
  for (const [k, v] of Object.entries(MCP_CORS_HEADERS)) res.headers.set(k, v)
  return res
}

/** play_read / play_say with the card view, exact text, digest guard and durable link. */
async function playCardTool(name: string, args: Record<string, unknown>, who: Principal): Promise<CardToolResult> {
  if (who.via !== 'oauth' || !who.playerId) {
    return bad(`${name} needs a signed-in player: connect with your own account, so your BAR stays private to you`)
  }
  const game = typeof args.game === 'string' ? args.game.trim() : ''
  const { GAME_ID } = await import('@/lib/cultivation/chat/play')
  if (!GAME_ID.test(game)) return bad('game needs a name of lowercase letters, digits and dashes, up to 48, e.g. `dinner`')
  const play = await import('@/lib/cultivation/chat/store')
  const card = (a: Parameters<typeof playCardView>[0]): CardToolResult => {
    const view = playCardView(a)
    return {
      content: [text(a), { type: 'text', text: `Open this card on the board: ${view.link}` }],
      isError: !!a.refused,
      structuredContent: view as unknown as Record<string, unknown>,
      _meta: { ui: { resourceUri: PLAY_CARD_URI } },
    }
  }
  if (name === 'play_read') {
    const a = await play.playReadFor(who.playerId, game, typeof args.text === 'string' ? args.text : undefined)
    return 'error' in a ? bad(a.error) : card(a)
  }
  if (name === 'play_watch') {
    // The play card checks for changes another player or the engine made; it answers the current card and says
    // whether the digest moved. Read only: it saves nothing and uses the same private row as play_read.
    const a = await play.playReadFor(who.playerId, game)
    if ('error' in a) return bad(a.error)
    const view = playCardView(a)
    const seen = typeof args.digest === 'string' ? args.digest.trim() : ''
    return {
      content: [text(a)], isError: false,
      structuredContent: { ...(view as unknown as Record<string, unknown>), changed: !seen || view.digest !== seen },
      _meta: { ui: { resourceUri: PLAY_CARD_URI } },
    }
  }
  if (typeof args.say !== 'string') return bad('play_say needs say: the number of a move play_read offered')
  if (typeof args.digest !== 'string') return bad('play_say needs digest: the state the player saw, from play_read')
  const a = await play.playSayFor(who.playerId, game, args.say, args.digest.trim(), authorStamp(who, byOf(args)))
  if ('error' in a) return bad(a.error)
  return card(a)
}

/**
 * POST /api/mcp with the play card layered on: play_read/play_say are answered here with the card view,
 * and every other request is handed to the board route unchanged.
 */
export async function postWithPlayCard(req: NextRequest, delegate: Delegate): Promise<NextResponse> {
  let parsed = false
  let body: unknown
  let parseError: unknown
  try { body = await req.json(); parsed = true } catch (e) { parseError = e }

  // The board route reads only headers, nextUrl and json from the request, so a request rebuilt with the same body
  // keeps the original unchanged while the wrapper has read it once.
  const replay = (): NextRequest => ({
    ...(req as unknown as Record<string, unknown>), headers: req.headers, nextUrl: req.nextUrl,
    json: async () => { if (!parsed) throw parseError; return body },
  } as unknown as NextRequest)

  if (!parsed || !body || typeof body !== 'object' || Array.isArray(body)) return delegate(replay())
  const message = body as Record<string, unknown>
  const method = typeof message.method === 'string' ? message.method : ''
  const params = message.params && typeof message.params === 'object' && !Array.isArray(message.params)
    ? (message.params as Record<string, unknown>)
    : {}
  const toolName = typeof params.name === 'string' ? params.name : ''
  const wanted = method === 'tools/call' && (toolName === 'play_read' || toolName === 'play_say' || toolName === 'play_watch')
  if (!wanted) return delegate(replay())

  const rawId = message.id
  const id: RpcId = typeof rawId === 'string' || typeof rawId === 'number' ? rawId : null
  const who = await authenticate(req)
  if (who instanceof NextResponse) return delegate(replay())

  // The same protocol checks the board route makes, so a bad modern request is answered the same way.
  const meta = params._meta && typeof params._meta === 'object' ? (params._meta as Record<string, unknown>) : {}
  const bodyVersion = typeof meta[META_VERSION] === 'string' ? (meta[META_VERSION] as string) : ''
  if (bodyVersion !== '') {
    const headerVersion = req.headers.get('mcp-protocol-version') ?? ''
    const headerMethod = req.headers.get('mcp-method')
    if ((headerVersion && headerVersion !== bodyVersion) || !MODERN_VERSIONS.includes(bodyVersion)
      || (headerMethod && headerMethod !== method)) return delegate(replay())
  }

  if (!toolAllowedForWho(who, toolName)) return delegate(replay())
  const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
    ? (params.arguments as Record<string, unknown>)
    : {}
  const gate = await workLoopGate({ name: toolName, args, db, actor: who.via === 'lane-token' ? `lane:${who.lane}` : who.via })
  if (gate) return withCors(rpcResult(id, { content: gate.content, isError: gate.isError }))

  const result = await playCardTool(toolName, args, who)
  return withCors(rpcResult(id, {
    content: result.content,
    isError: result.isError,
    ...(result.structuredContent ? { structuredContent: result.structuredContent } : {}),
    ...(result._meta ? { _meta: result._meta } : {}),
  }))
}
