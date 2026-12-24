/**
 * Art inheritance gate enforcement (foundry-art-inheritance-gate-enforcement-002).
 * Pure, injectable core: no DB, no network. Mediated generation must hold a short-lived,
 * single-use authorization bound to the brief digest, the verified reference bytes and the
 * provider request. Canonical registration/qualification refuses output without a binding.
 * Scope: only paths Council mediates. Native ChatGPT image output cannot be intercepted and is refused at
 * registration, not prevented at creation.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export class ArtGateError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code) }
}

export type ResolvedReference = {
  sourceBarId: string
  sha256: string
  bytes: Buffer
  visibility: 'public' | 'private'
  approval: 'approved' | 'candidate' | 'unapproved'
  authorizedFor: string[] // principals/scopes allowed to use it
}
export type Brief = {
  briefText: string
  bibleVersion: string
  sourceBarIds: string[]
  affordance: string
  negativeConstraints: string[]
  exploratory?: { authorApproved: boolean; approvalRef: string }
}
export type Provider = { id: string; referenceCapable: boolean }
export type Resolver = (barId: string, principal: string) => ResolvedReference | null

export const briefDigest = (b: Brief) =>
  createHash('sha256').update(JSON.stringify({
    t: b.briefText, v: b.bibleVersion, s: [...b.sourceBarIds].sort(), a: b.affordance, n: b.negativeConstraints,
    x: b.exploratory ? b.exploratory.approvalRef : null,
  })).digest('hex')
const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')

export type Authorization = {
  id: string; mode: 'inherited' | 'exploratory'; briefDigest: string; providerId: string
  requestId: string; inputShas: string[]; expiresAt: number; mac: string
}
const body = (a: Omit<Authorization, 'mac'>) =>
  [a.id, a.mode, a.briefDigest, a.providerId, a.requestId, a.inputShas.join(','), a.expiresAt].join('|')
const mac = (key: Buffer, a: Omit<Authorization, 'mac'>) => createHmac('sha256', key).update(body(a)).digest('hex')

export const AUTH_TTL_MS = 5 * 60_000

export function issueAuthorization(args: {
  key: Buffer; brief: Brief; provider: Provider; requestId: string; principal: string
  resolve: Resolver; now?: number
}): Authorization {
  const { brief, provider, resolve, principal } = args
  const now = args.now ?? Date.now()
  if (!provider.referenceCapable) throw new ArtGateError('no-reference-capable-provider')
  if (!brief.bibleVersion.trim()) throw new ArtGateError('missing-bible-version')
  if (!brief.affordance.trim() || !brief.negativeConstraints.length) throw new ArtGateError('missing-affordance-or-constraints')
  if (!brief.sourceBarIds.length) throw new ArtGateError('missing-source-refs')
  if (brief.exploratory && !(brief.exploratory.authorApproved && brief.exploratory.approvalRef))
    throw new ArtGateError('exploratory-not-author-approved')
  const shas: string[] = []
  for (const id of brief.sourceBarIds) {
    const r = resolve(id, principal)
    if (!r) throw new ArtGateError('unresolved-ref', id)
    if (sha(r.bytes) !== r.sha256) throw new ArtGateError('ref-bytes-mismatch', id)
    if (r.visibility === 'private' && !r.authorizedFor.includes(principal)) throw new ArtGateError('unauthorized-private-ref', id)
    if (!brief.exploratory && r.approval !== 'approved') throw new ArtGateError('stale-or-unapproved-ref', id)
    shas.push(r.sha256)
  }
  const base = {
    id: randomBytes(12).toString('hex'), mode: brief.exploratory ? 'exploratory' as const : 'inherited' as const,
    briefDigest: briefDigest(brief), providerId: provider.id, requestId: args.requestId,
    inputShas: shas.sort(), expiresAt: now + AUTH_TTL_MS,
  }
  return { ...base, mac: mac(args.key, base) }
}

/** Provider adapter calls this with what it will actually send. Single-use via `spent`. */
export function consumeAuthorization(args: {
  key: Buffer; auth: Authorization; brief: Brief; provider: Provider; requestId: string
  sentInputs: Buffer[]; spent: Set<string>; now?: number
}) {
  const { auth, spent } = args
  const { mac: m, ...rest } = auth
  const good = Buffer.from(mac(args.key, rest)); const given = Buffer.from(m)
  if (good.length !== given.length || !timingSafeEqual(good, given)) throw new ArtGateError('bad-authorization')
  if ((args.now ?? Date.now()) > auth.expiresAt) throw new ArtGateError('authorization-expired')
  if (spent.has(auth.id)) throw new ArtGateError('authorization-replayed')
  if (auth.providerId !== args.provider.id || auth.requestId !== args.requestId) throw new ArtGateError('provider-request-mismatch')
  if (auth.briefDigest !== briefDigest(args.brief)) throw new ArtGateError('brief-mismatch')
  const sent = args.sentInputs.map(sha).sort()
  if (!sent.length || sent.join(',') !== auth.inputShas.join(',')) throw new ArtGateError('provider-input-mismatch')
  spent.add(auth.id)
  return {
    receipt: { authorizationId: auth.id, mode: auth.mode, providerId: auth.providerId, requestId: auth.requestId,
      briefDigest: auth.briefDigest, boundInputShas: sent },
  }
}

export type OutputProvenance = {
  receipt?: ReturnType<typeof consumeAuthorization>['receipt']
  outputSha: string
  comparisonEvidenceSha?: string
  qualifiedBy?: string; generatedBy?: string
}
/** Canonical registration: fail closed unless output is bound to a consumed receipt. */
export function assertRegistrable(p: OutputProvenance, purpose: 'canonical' | 'qualification') {
  if (!p.receipt) throw new ArtGateError('unbound-output', 'native or unmediated output cannot be canonical')
  if (p.receipt.mode !== 'inherited') throw new ArtGateError('exploratory-not-promotable')
  if (!p.receipt.boundInputShas.length) throw new ArtGateError('unbound-output')
  if (!p.comparisonEvidenceSha) throw new ArtGateError('missing-comparison-evidence')
  if (purpose === 'canonical' && (!p.qualifiedBy || p.qualifiedBy === p.generatedBy))
    throw new ArtGateError('independent-qualification-required')
  return true
}
