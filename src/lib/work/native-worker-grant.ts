import { createHash } from 'node:crypto'
type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
export function nativeWorkerGrant(who: Principal, env: Record<string, string | undefined> = process.env) {
  if (env.NATIVE_WORKER_ENABLED !== '1' || who.via !== 'oauth' || who.scope !== 'council' || !who.playerId || !who.clientId) return null
  const clientHash = createHash('sha256').update(who.clientId).digest('hex')
  if (who.playerId !== env.NATIVE_WORKER_PLAYER_ID || clientHash !== env.NATIVE_WORKER_CLIENT_SHA256) return null
  return { lane: 'chatgpt' as const, claimant: createHash('sha256').update(JSON.stringify(['native-worker-v1',who.playerId,clientHash])).digest('hex') }
}
