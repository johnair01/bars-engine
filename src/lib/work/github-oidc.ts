// Who is calling, proved by GitHub's own short-lived sign-in (OIDC) for a workflow run, so no secret is copied
// into GitHub. Only the ship queue's hourly job on main passes. Ticket cmy4rhj7t0ur39o99iu36rlto.
import { createPublicKey, createVerify, type JsonWebKey } from 'node:crypto'

export const ISSUER = 'https://token.actions.githubusercontent.com'
export const AUDIENCE = 'https://bars-engine.vercel.app/api/mcp/ci-ship-queue'
const REPOSITORY = 'johnair01/bars-engine'
const REF = 'refs/heads/main'
const WORKFLOW_REF = `${REPOSITORY}/.github/workflows/steward-queue.yml@${REF}`
const EVENTS = ['schedule', 'workflow_dispatch']

export type Keys = () => Promise<(JsonWebKey & { kid?: string })[]>

const githubKeys: Keys = async () => {
  const res = await fetch(`${ISSUER}/.well-known/jwks`, { next: { revalidate: 3600 } } as RequestInit)
  if (!res.ok) throw new Error(`GitHub keys answered ${res.status}`)
  return (await res.json()).keys
}

const decode = (part: string): Record<string, unknown> => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))

/** Why this token is refused, or null when it is the hourly ship-queue run on main. */
export async function shipQueueRefusal(token: string, keys: Keys = githubKeys, now = Date.now()): Promise<string | null> {
  const [head, body, signature, extra] = token.split('.')
  if (!head || !body || !signature || extra !== undefined) return 'not a signed token'
  let header: Record<string, unknown>, claims: Record<string, unknown>
  try { header = decode(head); claims = decode(body) } catch { return 'not a signed token' }
  if (header.alg !== 'RS256') return 'wrong algorithm'
  const jwk = (await keys()).find((k) => k.kid === header.kid)
  if (!jwk) return 'unknown signing key'
  const signed = createVerify('RSA-SHA256').update(`${head}.${body}`)
  if (!signed.verify(createPublicKey({ key: jwk, format: 'jwk' }), signature, 'base64url')) return 'bad signature'
  const seconds = now / 1000
  if (claims.iss !== ISSUER) return 'wrong issuer'
  if (claims.aud !== AUDIENCE) return 'wrong audience'
  if (typeof claims.exp !== 'number' || claims.exp < seconds) return 'expired'
  if (typeof claims.nbf === 'number' && claims.nbf > seconds + 60) return 'not yet valid'
  if (claims.repository !== REPOSITORY) return 'wrong repository'
  if (claims.ref !== REF) return 'wrong branch'
  if (claims.workflow_ref !== WORKFLOW_REF) return 'wrong workflow'
  if (!EVENTS.includes(claims.event_name as string)) return 'wrong event'
  return null
}
