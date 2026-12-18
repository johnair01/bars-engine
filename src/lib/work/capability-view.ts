import { createHash } from 'node:crypto'

/**
 * Skill-tree availability view (capability-registry-001, follow-on B). Read-only.
 * For one principal, says each operation is discovered, authorized or mastered, and why an operation is refused.
 *
 * Adapter note: follow-on A (runtime profiles) has not landed, so this reads the current allowlist
 * (KAGGLE_MCP_ALLOWED_TOOLS) behind `profileOf`. When A lands, replace only `profileOf`.
 * Grants nothing. Counts nothing as mastery: no mastery evidence source exists yet, so `mastered` is never true.
 * Never returns a credential or the allowlist beyond operation names.
 */
type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
type Env = Record<string, string | undefined>

export type Refusal =
  | 'integration_disabled' | 'credential_missing' | 'not_oauth' | 'wrong_scope' | 'identity_missing'
  | 'player_not_steward' | 'client_not_steward' | 'operation_not_enabled' | 'operation_not_discovered'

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
  client_not_steward: 'This client is not the steward client for the integration.',
  operation_not_enabled: 'The steward has not enabled this operation.',
  operation_not_discovered: 'The operation was not in the discovered list, so it cannot be named yet.',
}

/** Why the principal holds no grant, or null when it holds one. Mirrors kaggleGrant, which stays the gate. */
export function grantRefusal(who: Principal, env: Env): Refusal | null {
  if (env.KAGGLE_MCP_ENABLED !== '1') return 'integration_disabled'
  if (!env.KAGGLE_API_TOKEN) return 'credential_missing'
  if (who.via !== 'oauth') return 'not_oauth'
  if (who.scope !== 'council') return 'wrong_scope'
  if (!who.playerId || !who.clientId) return 'identity_missing'
  if (who.playerId !== (env.KAGGLE_MCP_PLAYER_ID || env.BOX_EXECUTION_PLAYER_ID)) return 'player_not_steward'
  const shas = (env.KAGGLE_MCP_CLIENT_SHA256 || env.BOX_EXECUTION_CLIENT_SHA256 || '').split(',')
  if (!shas.includes(createHash('sha256').update(who.clientId).digest('hex'))) return 'client_not_steward'
  return null
}

/** The adapter seam: today the profile is the env allowlist. */
export function profileOf(env: Env): string[] {
  return (env.KAGGLE_MCP_ALLOWED_TOOLS || '').split(',').map(s => s.trim()).filter(Boolean)
}

/** `discovered` is the operation names the upstream listed, or null when discovery was not run. */
export function capabilityView(who: Principal, discovered: string[] | null, env: Env = process.env): OperationView[] {
  const enabled = new Set(profileOf(env))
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
