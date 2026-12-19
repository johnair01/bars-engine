/**
 * Skill-tree availability view (capability-registry-001, follow-on B). Read-only.
 * For one principal, says each operation is discovered, authorized or mastered, and why an operation is refused.
 *
 * Runtime profiles (follow-on A) have landed: the route passes the live profile, and the env allowlist behind
 * `profileOf` is only the fallback when no store is at hand.
 * Grants nothing. Counts nothing as mastery: no mastery evidence source exists yet, so `mastered` is never true.
 * Never returns a credential or the allowlist beyond operation names.
 */
type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
type Env = Record<string, string | undefined>

export type Refusal =
  | 'integration_disabled' | 'credential_missing' | 'not_oauth' | 'wrong_scope' | 'identity_missing'
  | 'player_not_steward' | 'operation_not_enabled' | 'operation_not_discovered'

export type OperationView = {
  operation: string
  discovered: boolean
  authorized: boolean
  mastered: false
  refusal: Refusal | null
  reason: string
}

const REASONS: Record<Refusal, string> = {
  integration_disabled: 'The integration is switched off.',
  credential_missing: 'No server-side credential is configured.',
  not_oauth: 'The caller did not sign in through OAuth.',
  wrong_scope: 'The caller token lacks the council scope.',
  identity_missing: 'The caller token carries no player or client identity.',
  player_not_steward: 'This player is not the steward for the integration.',
  operation_not_enabled: 'The steward has not enabled this operation.',
  operation_not_discovered: 'The operation was not in the discovered list, so it cannot be named yet.',
}

/**
 * Why the principal holds no grant, or null when it holds one. This is the Kaggle gate: kaggleGrant reads it.
 *
 * The steward is a person, not a client (Wendell, 2026-12-18: "since they would all be authenticated as me the admin
 * they would inherit the steward function"). Any OAuth session with the read-write grant that signed in as the steward
 * player (KAGGLE_MCP_PLAYER_ID, else BOX_EXECUTION_PLAYER_ID) is the steward, whichever connector it came through:
 * the claude.ai connector, the claude-team lane, ChatGPT, Claude Code. A token without a player behind it (the council
 * token, a Box lane token) is never the steward, and neither is any other player. KAGGLE_MCP_CLIENT_SHA256 is no longer read.
 */
export function grantRefusal(who: Principal, env: Env): Refusal | null {
  if (env.KAGGLE_MCP_ENABLED !== '1') return 'integration_disabled'
  if (!env.KAGGLE_API_TOKEN) return 'credential_missing'
  if (who.via !== 'oauth') return 'not_oauth'
  if (who.scope !== 'council') return 'wrong_scope'
  if (!who.playerId) return 'identity_missing'
  const steward = env.KAGGLE_MCP_PLAYER_ID || env.BOX_EXECUTION_PLAYER_ID
  if (!steward || who.playerId !== steward) return 'player_not_steward'
  return null
}

/** Fallback when no runtime profile is given: the old env allowlist. */
export function profileOf(env: Env): string[] {
  return (env.KAGGLE_MCP_ALLOWED_TOOLS || '').split(',').map(s => s.trim()).filter(Boolean)
}

/**
 * `discovered` is the operation names the upstream listed, or null when discovery was not run.
 * `enabledNow` is the runtime profile (currentProfile), which kaggle_call_tool gates on; pass it whenever a store
 * is at hand, so "authorized" here means the call will pass the profile check.
 */
export function capabilityView(who: Principal, discovered: string[] | null, env: Env = process.env, enabledNow?: string[]): OperationView[] {
  const enabled = new Set(enabledNow ?? profileOf(env))
  const found = new Set(discovered ?? [])
  const grant = grantRefusal(who, env)
  const names = [...new Set([...enabled, ...found])].sort()
  return names.map((operation): OperationView => {
    const isFound = found.has(operation)
    const refusal: Refusal | null = grant ?? (!enabled.has(operation) ? 'operation_not_enabled'
      : discovered && !isFound ? 'operation_not_discovered' : null)
    return { operation, discovered: isFound, authorized: refusal === null, mastered: false, refusal,
      reason: refusal ? REASONS[refusal] : 'Enabled by the steward for this principal.' }
  })
}
