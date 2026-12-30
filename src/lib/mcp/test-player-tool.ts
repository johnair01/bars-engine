/**
 * test_player: the owner's connection spawns a test player with no password, calls board tools as that player under
 * the newcomer grant, and makes one-use links that sign a browser in as that player (src/lib/live/test-players.ts).
 *
 * Only the owner's connection reaches this tool: it is on no read, member, newcomer or lane list (toolAllowedForWho).
 * A call made as a test player goes through the same grant check, steward hold and work gate a newcomer's own
 * connection meets, so what it answers is what a newcomer would see.
 */
import { bad, ok, toolAllowedForWho, type Principal, type ToolResult } from '@/lib/mcp/council-route-core-a'
import { publicOrigin, SCOPE_NEWCOMER } from '@/lib/mcp-oauth'
import { stewardWorldsFor } from '@/lib/live/world-stewards'
import { isSafeAppPath } from '@/lib/safe-return-to'
import { createSignInLink, listTestPlayers, spawnTestPlayer, testPlayerOf, testPlayerView } from '@/lib/live/test-players'

/** Runs one tool for a principal the way the MCP route does after its grant check (steward hold, work gate, handler). */
export type RunAs = (tool: string, args: Record<string, unknown>, who: Principal) => Promise<ToolResult>

export const TEST_PLAYER_CLIENT = 'test-player'

/** The principal a test player's newcomer connection would have. */
export async function newcomerPrincipalOf(player: string): Promise<Principal> {
  const stewardWorlds = await stewardWorldsFor(player)
  return { via: 'oauth', playerId: player, clientId: TEST_PLAYER_CLIENT, scope: SCOPE_NEWCOMER, access: 'newcomer', ...(stewardWorlds.length ? { stewardWorlds } : {}) }
}

const answerOf = (r: ToolResult): unknown => {
  const first = r.content[0]
  const raw = first && first.type === 'text' ? first.text : ''
  try { return JSON.parse(raw) } catch { return raw }
}

export async function testPlayerTool(args: Record<string, unknown>, who: Principal, runAs: RunAs): Promise<ToolResult> {
  const by = who.via === 'oauth' ? `player:${who.playerId}` : who.via
  const action = typeof args.action === 'string' ? args.action.trim() : 'list'
  const player = typeof args.player === 'string' ? args.player.trim() : ''

  if (action === 'list') return ok({ board: 'council', testPlayers: (await listTestPlayers()).map(testPlayerView) })

  if (action === 'spawn') {
    const r = await spawnTestPlayer(args, by)
    if (!r.ok) return bad(r.error)
    return ok({ board: 'council', ...testPlayerView(r.doc),
      note: 'This test player has no password, so no sign-in form can open it. Call tools as it with action call, or make a one-use sign-in link with action link.' })
  }

  if (!player) return bad(`test_player ${action} needs player: an id that action spawn answered`)
  const doc = await testPlayerOf(player)
  if (!doc) return bad(`${player} is not a test player; test_player acts only as a player it spawned`)

  if (action === 'call') {
    const tool = typeof args.tool === 'string' ? args.tool.trim() : ''
    if (!tool) return bad('test_player call needs tool: the board tool to call as the test player, e.g. orientation_status')
    if (tool === 'test_player') return bad('a test player cannot call test_player')
    const toolArgs = args.args && typeof args.args === 'object' && !Array.isArray(args.args) ? args.args as Record<string, unknown> : {}
    const as = await newcomerPrincipalOf(player)
    if (!toolAllowedForWho(as, tool))
      return ok({ board: 'council', as: player, tool, refused: true,
        answer: `${tool} is not open to a newcomer connection (scope ${SCOPE_NEWCOMER}); it reaches whoami and create_custom_bar, and reading the board opens after orientation` })
    const r = await runAs(tool, toolArgs, as)
    return ok({ board: 'council', as: player, tool, refused: false, isError: r.isError, answer: answerOf(r) })
  }

  if (action === 'link') {
    const r = await createSignInLink(player, args, by, isSafeAppPath)
    if (!r.ok) return bad(r.error)
    return ok({ board: 'council', as: player, name: doc.name,
      link: `${publicOrigin()}/api/auth/test-player-link?p=${encodeURIComponent(player)}&t=${r.token}`, signInLink: r.link,
      note: 'This link is shown once. Opening it shows one button; pressing it signs that browser in as the test player and spends the link.' })
  }

  return bad(`test_player action is list, spawn, call or link, not ${action}`)
}
