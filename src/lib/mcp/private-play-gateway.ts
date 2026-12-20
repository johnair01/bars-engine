/**
 * Authenticated private player play gateway for /api/mcp. This module keeps the private BAR seam narrow: it intercepts
 * only the three play tools (and advertises them in tools/list) before the Council MCP core runs, so shared Council
 * tokens and read-only grants never reach private player state, and every other Council tool stays on the existing core.
 */
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { givenToken } from '@/lib/council/token'
import { SCOPE, verifyAccessToken } from '@/lib/mcp-oauth'
import { bad, text } from '@/lib/mcp/council-route-core-a'
import { GAME_ID } from '@/lib/cultivation/chat/play'
import { privatePlayAuthConfigured } from '@/lib/cultivation/chat/auth'

export const PLAY_TOOL_NAMES = new Set(['play_read', 'play_say', 'play_record_reading'])

type Rpc = { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> }

type Principal = { playerId: string; clientId: string; scope: string }

function playPrincipal(req: NextRequest): { who?: Principal; refusal?: string } {
  const token = givenToken(req)
  if (!token) return { refusal: 'This needs a signed-in player with full player OAuth; shared Council tokens and read-only tokens cannot access private player state.' }
  let verified: ReturnType<typeof verifyAccessToken> = null
  try { verified = verifyAccessToken(token) } catch { verified = null }
  if (!verified || !verified.playerId || verified.scope !== SCOPE)
    return { refusal: 'This needs a signed-in player with full player OAuth; shared Council tokens and read-only tokens cannot access private player state.' }
  if (!privatePlayAuthConfigured())
    return { refusal: 'Private play is unavailable until independent OAuth and player-session signing settings are configured.' }
  if (!/^[a-fA-F0-9]{64}$/.test(process.env.MCP_PRIVATE_BAR_KEY ?? ''))
    return { refusal: 'Private BAR encryption is not configured.' }
  return { who: { playerId: verified.playerId, clientId: verified.clientId, scope: verified.scope } }
}

async function playCall(req: NextRequest, name: string, args: Record<string, unknown>) {
  const gate = playPrincipal(req)
  if (!gate.who) return bad(gate.refusal ?? 'Private play refused.')
  const who = gate.who
  const game = typeof args.game === 'string' ? args.game.trim() : ''
  if (!GAME_ID.test(game)) return bad('game needs a name of lowercase letters, digits and dashes, up to 48, e.g. `dinner`')
  const play = await import('@/lib/cultivation/chat/store')
  if (name === 'play_read') {
    if (args.round !== undefined && (typeof args.round !== 'number' || !Number.isSafeInteger(args.round) || args.round < 1))
      return bad('round needs a positive integer native BAR round.')
    const a = await play.playReadStored(db, who.playerId, game, typeof args.text === 'string' ? args.text : undefined,
      typeof args.round === 'number' ? args.round : undefined)
    return { content: [text(a)], isError: !!a.refused }
  }
  if (name === 'play_record_reading') {
    if (typeof args.digest !== 'string' || (args.when !== 'before' && args.when !== 'after'))
      return bad('play_record_reading needs digest and when: before or after')
    const a = await play.recordPlayReading(db, who.playerId, game, args.digest.trim(), args.when, args.reading)
    return { content: [text(a)], isError: !!a.refused }
  }
  if (typeof args.say !== 'string') return bad('play_say needs say: the number of a move play_read offered')
  if (typeof args.digest !== 'string') return bad('play_say needs digest: the state the player saw, from play_read')
  const a = await play.playSayStored(db, who.playerId, game, args.say, args.digest.trim(), {
    by: `mcp:oauth:${who.playerId}@${who.clientId}`,
    ...(typeof args.goalId === 'string' && args.goalId.trim() ? { goalId: args.goalId.trim() } : {}),
    ...(typeof args.campaignId === 'string' && args.campaignId.trim() ? { campaignId: args.campaignId.trim() } : {}),
  })
  return { content: [text(a)], isError: !!a.refused }
}

function rpcAnswer(id: unknown, result: unknown): NextResponse {
  return NextResponse.json({ jsonrpc: '2.0', id: id ?? null, result })
}

function toolSchema(name: string): Record<string, unknown> | null {
  if (name === 'play_read') return {
    name: 'play_read', title: 'Read my private BAR', description: 'Answer the private BAR state and its numbered next moves. Pass the player\'s own words as text. Writes nothing.',
    inputSchema: { type: 'object', properties: {
      game: { type: 'string', description: 'The BAR\'s game name: lowercase letters, digits and dashes, e.g. `dinner`.' },
      text: { type: 'string', description: 'Optional: what the player said, in their own words.' },
      round: { type: 'integer', description: 'Optional completed native BAR round to read back privately.', minimum: 1 },
    }, required: ['game'] },
    annotations: { readOnlyHint: true },
  }
  if (name === 'play_say') return {
    name: 'play_say', title: 'Pick a move in my private BAR', description: 'Apply one pick with the digest from the answer the player saw. Optional goalId must name a native LensGoal owned by the player; optional campaignId binds on the first plant.',
    inputSchema: { type: 'object', properties: {
      game: { type: 'string', description: 'The BAR\'s game name.' },
      say: { type: 'string', description: 'The player\'s pick: a number from the list, then their words if asked.' },
      digest: { type: 'string', description: 'The digest from the answer the player saw.' },
      goalId: { type: 'string', description: 'Optional native LensGoal this BAR serves; it must belong to the signed-in player.' },
      campaignId: { type: 'string', description: 'Optional campaign reference to bind on the first plant.' },
    }, required: ['game', 'say', 'digest'] },
    annotations: { readOnlyHint: false },
  }
  if (name === 'play_record_reading') return {
    name: 'play_record_reading', title: 'Confirm my private energetic reading',
    description: 'Save an explicit human-confirmed five-element before or after reading on the native private BAR. Never infer or fill missing ratings, and never write a simulated dice specimen as a human reading. The paired reading stays persisted independently of settlement; an eligible confirmed shift is reconciled once through the existing issuance resolver, separate from the BAR\'s one birth coin.',
    inputSchema: { type: 'object', properties: {
      game: { type: 'string', description: 'The BAR\'s game name.' },
      digest: { type: 'string', description: 'The digest from the answer the player saw.' },
      when: { type: 'string', enum: ['before', 'after'], description: 'Before practice or after the confirmed outcome.' },
      reading: { type: 'object', description: 'satisfied and dissatisfied objects, each keyed wood, fire, earth, metal, water with integer ratings 0-5.' },
    }, required: ['game', 'digest', 'when', 'reading'] },
    annotations: { readOnlyHint: false },
  }
  return null
}

function augmentToolsList(body: Record<string, unknown>, fullPlayer: boolean): Record<string, unknown> {
  const result = body.result as { tools?: Record<string, unknown>[] } | undefined
  if (!result || !Array.isArray(result.tools)) return body
  const tools = result.tools.map((t) => {
    const name = typeof t.name === 'string' ? t.name : ''
    return PLAY_TOOL_NAMES.has(name) ? (toolSchema(name) ?? t) : t
  })
  if (fullPlayer && !tools.some(t => t.name === 'play_record_reading')) tools.push(toolSchema('play_record_reading')!)
  return { ...body, result: { ...result, tools } }
}

/** Intercept private play calls and tool advertisement; return null to delegate every other request unchanged. */
export async function handlePrivatePlay(req: NextRequest, raw: string, body: Rpc | null): Promise<NextResponse | null> {
  if (!body || typeof body !== 'object') return null
  if (body.method === 'tools/call') {
    const params = body.params ?? {}
    const name = typeof params.name === 'string' ? params.name : ''
    if (!PLAY_TOOL_NAMES.has(name)) return null
    const args = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
      ? (params.arguments as Record<string, unknown>) : {}
    return rpcAnswer(body.id, await playCall(req, name, args))
  }
  if (body.method === 'tools/list') {
    // Only augment lists for OAuth callers; shared Council tokens and read-only lists stay byte-identical to the core.
    const token = givenToken(req)
    let fullPlayer = false
    try {
      const v = token ? verifyAccessToken(token) : null
      fullPlayer = !!v && !!v.playerId && v.scope === SCOPE && privatePlayAuthConfigured()
    } catch { fullPlayer = false }
    if (!fullPlayer) return null
    const res = await import('@/lib/mcp/council-route-api').then(m => m.POST(
      new NextRequest(req.url, { method: 'POST', headers: req.headers, body: raw }),
    ))
    const data = await res.json() as Record<string, unknown>
    const augmented = augmentToolsList(data, true)
    const headers = new Headers(res.headers)
    return new NextResponse(JSON.stringify(augmented), { status: res.status, headers })
  }
  return null
}
