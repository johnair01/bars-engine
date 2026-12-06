import 'server-only'
import { createHash, verify as verifySignature } from 'node:crypto'
import { latestDoc } from './store'

/**
 * Artifact Registration 001B — the four authorities, kept apart.
 *
 * A Foundry artifact moves through four separate acts, and holding one never implies another:
 *
 *   deposit    write verified bytes into the private chunk store and name them in a manifest
 *   associate  attach a manifest's original to an existing Council research record
 *   retrieve   read an original back out of a manifest
 *   execute    run a job against the bytes (declared here; no route in this module grants it)
 *
 * A grant is a small document signed by the Council owner's Ed25519 key. It names one principal, one
 * audience (the deployment it is valid in), the actions it carries, the research it is scoped to, the exact
 * manifest digest when it authorises association or retrieval, and a validity window. The verifier reads the
 * grant from the store by id and checks the signature itself, so a forged record is inert: nothing in a
 * request, a hash or a manifest can mint authority.
 *
 * Fail closed. When the trusted issuer is not configured, the grant is absent, or the grant cannot be read,
 * the answer is `unknown` and the caller must refuse. A grant that exists and does not cover the request is
 * `denied`. Neither is an allow.
 *
 * The one dependency this module cannot supply is issuance: an authenticated owner path that signs grants.
 * `FOUNDRY_GRANT_ISSUER` and `FOUNDRY_GRANT_PUBLIC_KEY` name that issuer and its key. With them unset every
 * request is `unknown`, by design (see the receipt's remaining blockers).
 */

export const ARTIFACT_ACTIONS = ['deposit', 'associate', 'retrieve', 'execute'] as const
export type ArtifactAction = (typeof ARTIFACT_ACTIONS)[number]

/** The deployment a grant is valid in. Separate from the store tenant and from any caller-supplied value. */
export const DEFAULT_ARTIFACT_AUDIENCE = 'council-board'
export const GRANT_RECORD_TYPE = 'artifact-grant'
export const GRANT_ID = /^artifact-grant-[A-Za-z0-9._:-]{8,120}$/

export type ArtifactGrant = {
  grantId: string
  /** The principal the grant is issued to. A worker identity, never a shared tenant. */
  principal: string
  /** The authority that signed it; must equal the configured trusted issuer. */
  issuer: string
  audience: string
  actions: ArtifactAction[]
  researchId: string
  /** The exact manifest digest (the `foundry-manifest-<digest>` suffix), or null for a research-scoped grant. */
  manifestSha: string | null
  notBefore: string
  expiresAt: string
  revokedAt: string | null
}

export type GrantSignature = string

export type GrantRequest = {
  grantId: string | null | undefined
  action: ArtifactAction
  /** The research the act is about; the grant must name the same one. */
  researchId: string | null
  /** Required for `associate` and `retrieve`: the grant must be bound to this exact digest. */
  manifestSha?: string | null
  /** When the channel can prove an individual identity, it is checked against the grant's principal. */
  principal?: string | null
  audience?: string
  at?: Date
}

export type Entitlement =
  | { status: 'granted'; grantId: string; principal: string; action: ArtifactAction; researchId: string
      fingerprint: string; expiresAt: string }
  | { status: 'denied'; reason: string }
  | { status: 'unknown'; reason: string }

export class EntitlementError extends Error {
  readonly status: 'denied' | 'unknown'
  constructor(status: 'denied' | 'unknown', message: string) {
    super(message)
    this.name = 'EntitlementError'
    this.status = status
  }
}

export type TrustAnchor = { issuer: string; publicKey: string }

/** The trusted issuer and key, from the deployment's environment. Unset means no grant can be trusted. */
export function trustAnchor(env: NodeJS.ProcessEnv = process.env): TrustAnchor | null {
  const issuer = typeof env.FOUNDRY_GRANT_ISSUER === 'string' ? env.FOUNDRY_GRANT_ISSUER.trim() : ''
  const publicKey = typeof env.FOUNDRY_GRANT_PUBLIC_KEY === 'string'
    ? env.FOUNDRY_GRANT_PUBLIC_KEY.replace(/\\n/g, '\n').trim()
    : ''
  return issuer && publicKey ? { issuer, publicKey } : null
}

export function audienceOf(env: NodeJS.ProcessEnv = process.env): string {
  const value = typeof env.FOUNDRY_ARTIFACT_AUDIENCE === 'string' ? env.FOUNDRY_ARTIFACT_AUDIENCE.trim() : ''
  return value || DEFAULT_ARTIFACT_AUDIENCE
}

/**
 * The exact bytes an issuer signs. A fixed field order, sorted actions, nulls written as empty strings, so
 * two signers produce the same payload and a verifier never depends on object key order.
 */
export function grantPayload(grant: ArtifactGrant): Buffer {
  const fields = [
    grant.grantId, grant.principal, grant.issuer, grant.audience,
    [...grant.actions].sort().join(','), grant.researchId, grant.manifestSha ?? '',
    grant.notBefore, grant.expiresAt, grant.revokedAt ?? '',
  ]
  return Buffer.from(JSON.stringify(fields), 'utf8')
}

export const grantFingerprint = (grant: ArtifactGrant) =>
  createHash('sha256').update(grantPayload(grant)).digest('hex')

export function isArtifactGrant(value: unknown): value is ArtifactGrant {
  const g = value as Partial<ArtifactGrant> | null
  return !!g && typeof g === 'object' &&
    typeof g.grantId === 'string' && GRANT_ID.test(g.grantId) &&
    typeof g.principal === 'string' && g.principal.length > 0 &&
    typeof g.issuer === 'string' && g.issuer.length > 0 &&
    typeof g.audience === 'string' && g.audience.length > 0 &&
    Array.isArray(g.actions) && g.actions.length > 0 &&
    g.actions.every(a => (ARTIFACT_ACTIONS as readonly string[]).includes(a as string)) &&
    typeof g.researchId === 'string' && g.researchId.length > 0 &&
    (g.manifestSha === null || (typeof g.manifestSha === 'string' && /^[a-f0-9]{64}$/.test(g.manifestSha))) &&
    typeof g.notBefore === 'string' && !Number.isNaN(Date.parse(g.notBefore)) &&
    typeof g.expiresAt === 'string' && !Number.isNaN(Date.parse(g.expiresAt)) &&
    (g.revokedAt === null || (typeof g.revokedAt === 'string' && !Number.isNaN(Date.parse(g.revokedAt))))
}

function signatureVerifies(grant: ArtifactGrant, signature: GrantSignature, publicKey: string): boolean {
  if (typeof signature !== 'string' || !signature) return false
  let raw: Buffer
  try { raw = Buffer.from(signature, 'base64') } catch { return false }
  if (!raw.length) return false
  for (const key of [publicKey, publicKey.replace(/\\n/g, '\n')]) {
    try { if (verifySignature(null, grantPayload(grant), key, raw)) return true } catch { /* try the next form */ }
  }
  return false
}

/** Pure verification of one grant against one request. Reads no store and never writes. */
export function verifyGrant(
  grant: ArtifactGrant,
  signature: GrantSignature,
  request: GrantRequest,
  anchor: TrustAnchor | null,
  now: Date = request.at ?? new Date(),
): Entitlement {
  if (!anchor) {
    return { status: 'unknown', reason: 'no trusted grant issuer is configured (FOUNDRY_GRANT_ISSUER and FOUNDRY_GRANT_PUBLIC_KEY)' }
  }
  if (!isArtifactGrant(grant)) return { status: 'denied', reason: 'the stored grant is malformed' }
  if (grant.grantId !== request.grantId) return { status: 'denied', reason: 'the grant names a different grant ID' }
  if (grant.issuer !== anchor.issuer) return { status: 'denied', reason: 'the grant was not issued by the trusted issuer' }
  if (!signatureVerifies(grant, signature, anchor.publicKey)) {
    return { status: 'denied', reason: 'the grant signature does not verify' }
  }
  if (request.principal !== undefined && request.principal !== null && request.principal !== grant.principal) {
    return { status: 'denied', reason: 'the grant belongs to another principal' }
  }
  const audience = request.audience ?? audienceOf()
  if (grant.audience !== audience) return { status: 'denied', reason: 'the grant is for another audience' }
  if (!grant.actions.includes(request.action)) {
    return { status: 'denied', reason: `the grant carries no ${request.action} authority` }
  }
  if (!request.researchId || grant.researchId !== request.researchId) {
    return { status: 'denied', reason: 'the grant is scoped to another research record' }
  }
  if (request.action === 'associate' || request.action === 'retrieve') {
    if (!request.manifestSha) return { status: 'denied', reason: `a ${request.action} grant must name the exact manifest digest` }
    if (grant.manifestSha !== request.manifestSha) {
      return { status: 'denied', reason: `the grant is bound to another manifest digest` }
    }
  } else if (grant.manifestSha !== null) {
    return { status: 'denied', reason: `a ${request.action} grant is research-scoped, not manifest-scoped` }
  }
  const at = now.getTime()
  if (grant.revokedAt) return { status: 'denied', reason: 'the grant was revoked' }
  if (at < Date.parse(grant.notBefore)) return { status: 'denied', reason: 'the grant is not valid yet' }
  if (at >= Date.parse(grant.expiresAt)) return { status: 'denied', reason: 'the grant has expired' }
  return {
    status: 'granted', grantId: grant.grantId, principal: grant.principal, action: request.action,
    researchId: grant.researchId, fingerprint: grantFingerprint(grant), expiresAt: grant.expiresAt,
  }
}

/** The stored grant document, read by id. Never trusted without the signature check above. */
export async function loadGrant(grantId: string): Promise<{ grant: ArtifactGrant; signature: GrantSignature } | null> {
  if (typeof grantId !== 'string' || !GRANT_ID.test(grantId)) return null
  const doc = await latestDoc('council', 'records', grantId)
  if (!doc || doc.recordType !== GRANT_RECORD_TYPE || doc.grantId !== grantId || !isArtifactGrant(doc.grant)) return null
  return { grant: doc.grant as ArtifactGrant, signature: String(doc.signature ?? '') }
}

/** Resolve one request's entitlement from the store and the configured trust anchor. Fail closed. */
export async function resolveEntitlement(request: GrantRequest, anchor: TrustAnchor | null = trustAnchor()): Promise<Entitlement> {
  try {
    if (!anchor) {
      return { status: 'unknown', reason: 'no trusted grant issuer is configured (FOUNDRY_GRANT_ISSUER and FOUNDRY_GRANT_PUBLIC_KEY)' }
    }
    if (typeof request.grantId !== 'string' || !request.grantId) {
      return { status: 'unknown', reason: `no ${request.action} grant was presented` }
    }
    if (!GRANT_ID.test(request.grantId)) {
      return { status: 'unknown', reason: 'the presented grant ID is not an artifact grant ID' }
    }
    const stored = await loadGrant(request.grantId)
    if (!stored) return { status: 'unknown', reason: 'the presented grant is not in the store' }
    return verifyGrant(stored.grant, stored.signature, request, anchor)
  } catch (cause) {
    return { status: 'unknown', reason: `the grant could not be checked: ${cause instanceof Error ? cause.message : 'unknown error'}` }
  }
}

/** The allow-or-throw form the bridge uses. Unknown and denied both refuse. */
export async function requireEntitlement(request: GrantRequest, anchor: TrustAnchor | null = trustAnchor()): Promise<Extract<Entitlement, { status: 'granted' }>> {
  const entitlement = await resolveEntitlement(request, anchor)
  if (entitlement.status !== 'granted') throw new EntitlementError(entitlement.status, entitlement.reason)
  return entitlement
}
