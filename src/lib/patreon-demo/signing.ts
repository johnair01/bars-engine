/**
 * Server signing for the Patreon demo's village tools (council ticket cmxmdtzfu00cb1lob0f77cdyo).
 * Wendell ruled (board rows hoe-forge-paid-tools-q-1 A, patreon-paid-tools-q-1 D, 2026-12-13) that no tool is paid yet.
 * So PAID_TOOLS is empty: the server signs nothing, and a forged return link grants nothing paid because no tool is paid.
 * A tool joins the list only when he ties it to a Patreon tier; that is a one-line edit to PAID_TOOLS below.
 * Pure functions plus node:crypto, so vitest runs them.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

/** The tools the village offers or has written. */
export const KNOWN_TOOLS = ['hoe', 'axe', 'can', 'sickle'] as const
export type ToolId = (typeof KNOWN_TOOLS)[number]

/** THE config value: tools that carry a Patreon reward. Empty by his ruling. Add a tool id here only when he ties it to a tier. */
export const PAID_TOOLS: readonly ToolId[] = []

export const isToolId = (x: unknown): x is ToolId => typeof x === 'string' && (KNOWN_TOOLS as readonly string[]).includes(x)
export const isPaidTool = (tool: string, paid: readonly string[] = PAID_TOOLS) => paid.includes(tool)

const mac = (secret: string, guest: string, tool: string) =>
  createHmac('sha256', secret).update(`patreon-demo-tool:v1:${guest}:${tool}`).digest('base64url')

/** Returns a signature for a paid tool, or null when the tool is free, unknown, or no secret is set. Never signs a free tool. */
export function signTool(secret: string | undefined, guest: string, tool: string, paid: readonly string[] = PAID_TOOLS): string | null {
  if (!secret || !isToolId(tool) || !isPaidTool(tool, paid)) return null
  return mac(secret, guest, tool)
}

/**
 * Whether a return link's claim to a paid tool holds. Free tools need no signature and are never "granted" here (they are open from the link).
 * Paid tool: granted only when the signature matches. With an empty paid list this is always false, so a forged link grants nothing.
 */
export function verifyTool(secret: string | undefined, guest: string, tool: string, sig: unknown, paid: readonly string[] = PAID_TOOLS): boolean {
  if (!secret || typeof sig !== 'string' || !isToolId(tool) || !isPaidTool(tool, paid)) return false
  const want = Buffer.from(mac(secret, guest, tool))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}
