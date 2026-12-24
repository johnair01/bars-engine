/**
 * @file A server-signed agent name (council ticket cmxd7yp12, answer to look agent-cred-look-1, 2026-12-07).
 * @description The `by` on a row or ticket is whatever the caller typed, so cred minted to it could be claimed by anyone.
 * The server signs the name with `AGENT_NAME_SECRET` when it stamps a save, as `name~sig`. A stamp whose signature does
 * not verify is not credited. Without the secret nothing is signed and nothing is credited, so a missing env var fails closed.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

const SIG_LEN = 12

/** Collapse whitespace and cap the length, the same cleaning `authorStamp` applies to a label. */
export const cleanAgentName = (name: string) => name.replace(/\s+/g, ' ').replace(/~/g, '-').trim().slice(0, 80)

const sigOf = (name: string, secret: string) => createHmac('sha256', secret).update(name).digest('hex').slice(0, SIG_LEN)

/** `name~sig`, or the bare cleaned name when no secret is set. */
export function signAgentName(name: string, secret?: string): string {
  const n = cleanAgentName(name)
  return secret && n ? `${n}~${sigOf(n, secret)}` : n
}

/** The name when the signature verifies against the secret, else null. */
export function verifyAgentName(signed: string, secret?: string): string | null {
  if (!secret) return null
  const i = signed.lastIndexOf('~')
  if (i < 1) return null
  const name = signed.slice(0, i)
  const given = Buffer.from(signed.slice(i + 1))
  const want = Buffer.from(sigOf(name, secret))
  return given.length === want.length && timingSafeEqual(given, want) ? name : null
}

/** Pull the signed agent name out of a stamp such as `mcp:council-token by claude/tick~ab12…`; null when absent or forged. */
export function agentFromStamp(stamp: string | null | undefined, secret?: string): string | null {
  const m = /^mcp:\S+ by (.+)$/.exec(stamp ?? '')
  return m ? verifyAgentName(m[1], secret) : null
}
