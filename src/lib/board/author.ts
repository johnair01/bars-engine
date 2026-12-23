/**
 * @file Who wrote a board document, as the server knows it (council pass mcp-graph-1, 2026-12-01, change 2).
 * @description Before this, every board-server write kept only the `by` string its caller typed, so the store could not
 * tell Wendell's answer from an agent's draft, and his rule that agent-made lines never pass as his had no machine
 * check. The server now stamps the principal its token proved (the OAuth player and client, or the council key) on
 * each save's `source`, and the caller's `by` rides beside it as a label. His own saves from the board page keep
 * `source: board`, so a save whose source starts with `mcp:` is never his hand.
 */

import { signAgentName } from './agent-name'

export type Author = { via: 'council-token' } | { via: 'lane-token'; lane: string } | { via: 'oauth'; playerId: string; clientId: string }

/** The client's host, so `https://claude.ai/oauth/...` reads as `claude.ai`; the raw id when it is not a URL. */
export function clientHost(clientId: string): string {
  try { return new URL(clientId).host || clientId } catch { return clientId }
}

/** The stamp a save carries: `mcp:oauth:<player>@<client host>` or `mcp:council-token`, then ` by <label>` if given. */
export function authorStamp(who: Author, by?: string, secret: string | undefined = process.env.AGENT_NAME_SECRET): string {
  const base = who.via === 'oauth' ? `mcp:oauth:${who.playerId}@${clientHost(who.clientId)}` : who.via === 'lane-token' ? `mcp:lane-token:${who.lane}` : 'mcp:council-token'
  const label = signAgentName(by ?? '', secret)
  return (label ? `${base} by ${label}` : base).slice(0, 200)
}

/** True when a save came through the board server, so an agent wrote it, not his own tap on the page. */
export const isServerWrite = (source: string | null | undefined) => !!source && source.startsWith('mcp:')
