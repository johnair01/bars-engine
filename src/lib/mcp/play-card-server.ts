/**
 * The BAR play card on the MCP transport: play_read and play_say answer with the card's structuredContent, the
 * MCP App resource uri and the durable /board/play/<game> link, and resources/list, resources/read serve the card.
 *
 * The card is a view over the same playReadFor/playSayFor engine and digest guard the plain tools use, so the card
 * and a cardless client see the same state, offers, text and refusals. Everything else goes to the board route.
 */
import { NextRequest, NextResponse } from 'next/server'
import { MCP_CORS_HEADERS } from '@/lib/mcp/cors'
import { db } from '@/lib/db'
import { authorStamp } from '@/lib/board/author'
import { LOOK_RESOURCE } from '@/lib/board/look-app/look'
import { PLAY_CARD_URI, PLAY_RESOURCE, playCardView } from '@/lib/cultivation/chat/card'
import { readPlayResource } from '@/lib/cultivation/chat/card-html'
import { workLoopGate } from '@/lib/mcp/work-gate'
import {
  CACHE, META_VERSION, MODERN_VERSIONS, authenticate, bad, byOf, rpcResult, text, toolAllowedForWho,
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
  if (typeof args.say !== 'string') return bad('play_say needs say: the number of a move play_read offered')
  if (typeof args.digest !== 'string') return bad('play_say needs digest: the state the player saw, from play_read')
  const a = await play.playSayFor(who.playerId, game, args.say, args.digest.trim(), authorStamp(who, byOf(args)))
  if ('error' in a) return bad(a.error)
  return card(a)
}

/**
 * POST /api/mcp with the play card layered on: play_read/play_say and the play card resource are answered here,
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
  const uri = typeof params.uri === 'string' ? params.uri : ''
  const wanted = (method === 'tools/call' && (toolName === 'play_read' || toolName === 'play_say'))
    || (method === 'resources/read' && uri === PLAY_CARD_URI)
    || method === 'resources/list'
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

  if (method === 'resources/read') return withCors(rpcResult(id, { ...readPlayResource(uri)!, ...CACHE }))

  if (method === 'resources/list') {
    const res = await delegate(replay())
    try {
      const json = await res.json() as Record<string, unknown>
      const result = json && typeof json === 'object' && 'result' in json
        ? (json as { result?: Record<string, unknown> }).result : undefined
      const resources = result && Array.isArray(result.resources) ? result.resources as { uri?: string }[] : null
      if (!resources || resources.some((r) => r && r.uri === PLAY_CARD_URI)) return res
      if (resources[0] && resources[0].uri === LOOK_RESOURCE.uri) resources.splice(1, 0, PLAY_RESOURCE)
      else resources.unshift(PLAY_RESOURCE)
      const headers = new Headers(res.headers)
      headers.delete('content-length')
      return new NextResponse(JSON.stringify(json), { status: res.status, headers })
    } catch {
      return res
    }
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
