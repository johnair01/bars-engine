/**
 * invest_charge: the signed-in player who holds a colorless vibeulon gives it its charge once (NPG-13).
 * The logic lives in src/lib/economy/colorless.ts; this file publishes the MCP tool and guards the caller.
 */
import { db } from '@/lib/db'
import type { Tx } from '@/lib/economy/bar-mint'
import { investCharge } from '@/lib/economy/colorless'
import { bad, ok, type Principal, type ToolResult } from '@/lib/mcp/council-route-core-a'
import { SCOPE } from '@/lib/mcp-oauth'

export const INVEST_CHARGE_TOOL = {
  name: 'invest_charge',
  title: 'Give a colorless vibeulon its charge',
  description: 'Set a colorless vibeulon to { move, feel } once: the signed-in owner only, never an agent; a second call is refused.',
  inputSchema: {
    type: 'object',
    properties: {
      vibeulonId: { type: 'string' },
      move: { type: 'string' },
      feel: { type: 'string' },
    },
    required: ['vibeulonId', 'move', 'feel'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
} as const

export async function callInvestChargeTool(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (who.via !== 'oauth' || !who.playerId)
    return bad('invest_charge needs a signed-in player: an agent or council token cannot invest a charge')
  if (who.scope !== SCOPE)
    return bad(`invest_charge writes, so it needs the ${SCOPE} scope; a read-only connection is refused`)
  if (typeof args.agent === 'string' && args.agent.trim())
    return bad('invest_charge refused: an agent cannot invest a charge')
  const player = await db.player.findUnique({ where: { id: who.playerId }, select: { creatorType: true } })
  const result = await investCharge(db as unknown as Tx, {
    vibeulonId: typeof args.vibeulonId === 'string' ? args.vibeulonId : '',
    move: typeof args.move === 'string' ? args.move : '',
    feel: typeof args.feel === 'string' ? args.feel : '',
    playerId: who.playerId,
    agent: args.agent,
    creatorType: player?.creatorType ?? null,
  })
  return result.ok ? ok(result) : bad(`invest_charge refused: ${result.error}`)
}
