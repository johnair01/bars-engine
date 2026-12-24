/**
 * The tools one caller is shown: the only place that list is built. tools/list answers these entries whole and whoami
 * answers their names, so the two cannot disagree (they did after NPG-15: next_move was added to tools/list alone).
 * A new tool family joins here, never at either caller.
 *
 * This decides what is listed, not what is allowed. tools/call checks authority itself, and this list never widens it.
 */
import { BOX_TOOLS, type Principal, extensionAllowed, toolAllowedForWho } from '@/lib/mcp/council-route-core'
import { TOOLS } from '@/lib/mcp/council-tools'
import { withMoveBarTools, type ToolMeta } from '@/lib/mcp/move-bar-tools'
import { laneGrant, laneOfTool } from '@/lib/work/chatgpt-lane'
import { executionGrant } from '@/lib/work/execution-access'
import { KAGGLE_TOOLS, kaggleGrant } from '@/lib/work/kaggle-mcp'
import { INVEST_CHARGE_TOOL } from '@/lib/mcp/invest-charge'

/** The board's own tools, before a caller's authority narrows them. */
export const boardTools = (): ToolMeta[] => [...withMoveBarTools(TOOLS), INVEST_CHARGE_TOOL as unknown as ToolMeta]
/** Every tool the server can publish to anyone, the granted extensions included. */
export const allTools = (): ToolMeta[] => [...boardTools(), ...BOX_TOOLS, ...KAGGLE_TOOLS]

/** An interactive lane's claim tools refuse every caller its allowlist does not admit, so only that lane is shown them. */
const laneShown = (who: Principal, tool: string): boolean => {
  const lane = laneOfTool(tool)
  return !lane || laneGrant(lane, who) !== null
}

export function toolsFor(who: Principal): ToolMeta[] {
  return [
    ...boardTools().filter((t) => toolAllowedForWho(who, t.name) && laneShown(who, t.name)),
    ...(extensionAllowed(who) && executionGrant(who) ? BOX_TOOLS : []),
    ...(extensionAllowed(who) && kaggleGrant(who) ? KAGGLE_TOOLS : []),
  ]
}
