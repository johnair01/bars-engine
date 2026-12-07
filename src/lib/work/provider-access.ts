import { createHash } from 'node:crypto'

type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
type Env = Record<string, string | undefined>
export const providerTools = [{
  name: 'tripo_capabilities',
  description: 'Read shared Tripo connection readiness and discovered capability status. No paid operations.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true },
}]

export function providerPrincipal(who: Principal): string | null {
  if (who.via !== 'oauth' || !['council', 'council:read'].includes(who.scope ?? '') ||
      !who.playerId?.trim() || !who.clientId?.trim()) return null
  const clientHash = createHash('sha256').update(who.clientId).digest('hex')
  return createHash('sha256').update(JSON.stringify([who.playerId, clientHash])).digest('hex')
}

export function providerReadGrant(who: Principal, env: Env = process.env): boolean {
  if (env.TRIPO_READ_ENABLED !== '1') return false
  const principal = providerPrincipal(who)
  const allowed = (env.TRIPO_READ_PRINCIPALS ?? '').split(',').filter(Boolean)
  if (!principal || !allowed.length || allowed.some(x => !/^[a-f0-9]{64}$/.test(x))) return false
  return allowed.includes(principal)
}

// Deliberately no external transport or credentials in this first increment.
// Discovery is not asserted until a separate, qualified OAuth client exists.
export function providerTool(who: Principal, name: string, args: Record<string, unknown>, env: Env = process.env) {
  if (!providerReadGrant(who, env) || name !== 'tripo_capabilities' || Object.keys(args).length !== 0)
    throw new Error('Provider request refused')
  return {
    provider: 'tripo-studio',
    connection: 'authorization_required',
    discovery: 'not_attempted',
    capabilities: [],
    manufacturingEnabled: false,
    creditsConsumed: 0,
  }
}
