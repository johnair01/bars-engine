/**
 * The tools one caller is shown: the only place that list is built. tools/list answers these entries whole and whoami
 * answers their names, so the two cannot disagree (they did after NPG-15: next_move was added to tools/list alone).
 * A new tool family joins here, never at either caller.
 *
 * This decides what is listed, not what is allowed. tools/call checks authority itself, and this list never widens it.
 */
import { BOX_TOOLS, type Principal, extensionAllowed, isNewcomerGrant, toolAllowedForWho } from '@/lib/mcp/council-route-core'
import { PLAY_CARD_URI } from '@/lib/cultivation/chat/card'
import { PLAY_TOOL_NAMES, TOOLS } from '@/lib/mcp/council-tools'
import { withMoveBarTools, type ToolMeta } from '@/lib/mcp/move-bar-tools'
import { laneGrant, laneOfTool } from '@/lib/work/chatgpt-lane'
import { executionGrant } from '@/lib/work/execution-access'
import { KAGGLE_TOOLS, kaggleGrant } from '@/lib/work/kaggle-mcp'
import { INVEST_CHARGE_TOOL } from '@/lib/mcp/invest-charge'
import { SERVER_VERSION } from '@/lib/mcp/council-route-core-a'
import { createHash } from 'node:crypto'
import { publishedTypes, type PublishedTypes } from '@/lib/mcp/stale-args'
import { OPEN_CAMPAIGN_TOOL } from '@/lib/mcp/open-campaign'
import { ORIENTATION_TOOLS } from '@/lib/orientation/checks'
import { COMPUTER_MCP_TOOLS } from '@/lib/computer/commons-computer'
import { TEST_PLAYER_CHECKOUT_TOOL, TEST_PLAYER_PLAY_TOOL, TEST_PLAYER_RECHECKOUT_TOOL, TEST_PLAYER_RELEASE_TOOL, mayCheckoutTestPlayer } from '@/lib/mcp/test-player-checkout'

/** Orientation is a signed-in person's own, so a council or lane token is not shown it (and its list stays its size). */
const ORIENTATION_NAMES = new Set<string>([...ORIENTATION_TOOLS, ...COMPUTER_MCP_TOOLS].map((t) => t.name))

/** The play card's note for the tool list; the card resource is the same one play_read and play_say answer with. */
const PLAY_CARD_LIST_NOTE = ' In a client that draws MCP Apps, a card draws beside the chat; every answer also carries a durable '
  + '/board/play/<game> link for a client that prints no card.'
const withPlayCardMeta = <T extends { name: string; description?: string; _meta?: Record<string, unknown> }>(tool: T): T =>
  tool.name === 'play_read' || tool.name === 'play_say'
    ? { ...tool, description: `${tool.description ?? ''}${PLAY_CARD_LIST_NOTE}`, _meta: { ...tool._meta, ui: { resourceUri: PLAY_CARD_URI }, 'ui/resourceUri': PLAY_CARD_URI } }
    : tool

/** The board's own tools, before a caller's authority narrows them. */
export const boardTools = (): ToolMeta[] => [...withMoveBarTools(TOOLS).map(withPlayCardMeta), INVEST_CHARGE_TOOL as unknown as ToolMeta, OPEN_CAMPAIGN_TOOL as unknown as ToolMeta, ...(ORIENTATION_TOOLS as unknown as ToolMeta[]), ...(COMPUTER_MCP_TOOLS as unknown as ToolMeta[]), TEST_PLAYER_CHECKOUT_TOOL as unknown as ToolMeta, TEST_PLAYER_RECHECKOUT_TOOL as unknown as ToolMeta, TEST_PLAYER_RELEASE_TOOL as unknown as ToolMeta, TEST_PLAYER_PLAY_TOOL as unknown as ToolMeta]
/** Every tool the server can publish to anyone, the granted extensions included. */
export const allTools = (): ToolMeta[] => [...boardTools(), ...BOX_TOOLS, ...KAGGLE_TOOLS]

/** An interactive lane's claim tools refuse every caller its allowlist does not admit, so only that lane is shown them. */
const laneShown = (who: Principal, tool: string): boolean => {
  const lane = laneOfTool(tool)
  return !lane || laneGrant(lane, who) !== null
}

/**
 * The Model Context Protocol's own defaults for tool annotations (schema 2025-06-18, ToolAnnotations): a client reads a
 * missing hint as this value, so sending it says nothing and costs every chat that loads the list. destructiveHint
 * (default true) is not listed here: no tool sends true, and a tool's false must stay.
 */
const ANNOTATION_DEFAULTS: Record<string, boolean> = { readOnlyHint: false, idempotentHint: false, openWorldHint: true }

/** Drop hints that restate the protocol default. A tool whose every hint is a default keeps them, so it is never left without annotations. */
function lean<T extends ToolMeta>(tool: T): T {
  const hints = (tool as { annotations?: Record<string, unknown> }).annotations
  if (!hints) return tool
  const kept = Object.fromEntries(Object.entries(hints).filter(([k, v]) => ANNOTATION_DEFAULTS[k] !== v))
  return Object.keys(kept).length && Object.keys(kept).length < Object.keys(hints).length ? { ...tool, annotations: kept } : tool
}

export function toolsFor(who: Principal): ToolMeta[] {
  return [
    ...boardTools().filter((t) => (!['satchel_insight_grant', 'attach_private_bar_photo'].includes(t.name) || (who.via === 'oauth' && who.scope === 'council')) &&
      ((toolAllowedForWho(who, t.name) && laneShown(who, t.name)) || (PLAY_TOOL_NAMES.has(t.name) && !isNewcomerGrant(who))) &&
      (t.name !== OPEN_CAMPAIGN_TOOL.name || who.via === 'oauth') && (!ORIENTATION_NAMES.has(t.name) || who.via === 'oauth') &&
      (t.name !== TEST_PLAYER_CHECKOUT_TOOL.name && t.name !== TEST_PLAYER_RECHECKOUT_TOOL.name && t.name !== TEST_PLAYER_RELEASE_TOOL.name && t.name !== TEST_PLAYER_PLAY_TOOL.name || mayCheckoutTestPlayer(who))),
    ...(extensionAllowed(who) && executionGrant(who) ? BOX_TOOLS : []),
    ...(extensionAllowed(who) && kaggleGrant(who) ? KAGGLE_TOOLS : []),
  ].map(lean)
}

let listHash: string | null = null
/**
 * The first twelve hex digits of the SHA-256 of every tool the server can publish. A client that keeps the tool list it
 * read on connecting can see from the version below that the list changed, which listChanged cannot say: this server is
 * stateless and sends no notifications. One deploy builds one list, so it is hashed once per process.
 */
export function toolListHash(): string {
  listHash ??= createHash('sha256').update(JSON.stringify(allTools())).digest('hex').slice(0, 12)
  return listHash
}

/** The version the server reports: the release, then the tool list's hash as semver build metadata (1.11.0+tools.ab12cd34ef56). */
export const serverVersion = (): string => `${SERVER_VERSION}+tools.${toolListHash()}`

let typesByTool: Map<string, PublishedTypes> | null = null
/** The argument types a tool publishes, for reading a stale chat's old-form fields (stale-args.ts). Empty for an unknown tool. */
export function publishedTypesOf(name: string): PublishedTypes {
  typesByTool ??= new Map(allTools().map(t => [t.name, publishedTypes(t)]))
  return typesByTool.get(name) ?? {}
}
