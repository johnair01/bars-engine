import { createHash } from 'node:crypto'
type Principal = { via: string; playerId?: string; clientId?: string; scope?: string }
export function nativeWorkerGrant(who: Principal, env: Record<string, string | undefined> = process.env) {
  if (env.NATIVE_WORKER_ENABLED !== '1' || who.via !== 'oauth' || who.scope !== 'council' || !who.playerId || !who.clientId) return null
  const clientHash = createHash('sha256').update(who.clientId).digest('hex')
  const matches = (['chatgpt','freemilk'] as const).filter(lane => {
    const prefix = lane === 'chatgpt' ? 'NATIVE_WORKER' : 'FREEMILK_WORKER'
    return who.playerId === env[prefix+'_PLAYER_ID'] && clientHash === env[prefix+'_CLIENT_SHA256']
  })
  if (matches.length !== 1) return null
  return { lane: matches[0], claimant: createHash('sha256').update(JSON.stringify(['native-worker-v1',who.playerId,clientHash])).digest('hex') }
}
