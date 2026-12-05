import 'server-only'
import { createHash, createPrivateKey, createPublicKey, randomBytes, sign as signBytes, type KeyObject } from 'node:crypto'
import { db } from '@/lib/db'
import { isBoardOwner } from './owner'
import {
  audienceOf, grantFingerprint, grantPayload, requireEntitlement, trustAnchor,
  type ArtifactAction, type ArtifactGrant, type Entitlement,
} from './foundry-artifact-authority'
import { manifestDigest, readArtifactBytes } from './foundry-artifact-bridge'
import { latestDoc } from './store'
import { sessionWrite } from './session-write'

/**
 * Trusted Authority Foundry 001A — one bounded, one-use authorization transaction.
 *
 * This module adds the issue-and-consume side the 001B verifier deliberately left out. It adds no identity
 * system: a receiver is the OAuth principal bars-engine already derives, an approval is the board owner's
 * existing sign-in, and every authority check stays in `foundry-artifact-authority.ts`.
 *
 *   approve   the board owner signs in. The shared council token is not an approval and is refused here.
 *   issue     the owner's Ed25519 key signs the existing grant payload for one receiver, one action, one
 *             research record, one exact manifest digest, one audience and at most one hour.
 *   consume   the receiver presents the assignment with its OAuth claims. Assignment, grant, current
 *             revocation and manifest digest are checked, then one row with a deterministic primary key is
 *             written. The primary key is the atomic guard: a second consumption cannot land.
 *   retrieve  the existing bridge reads the exact artifact with the grant already verified.
 *
 * The shared council token can read the council manifest as it always could; that is existing access, not a
 * worker entitlement. Nothing here widens it.
 */

export class AuthorityTransactionError extends Error {
  readonly status: 'denied' | 'unknown'
  constructor(status: 'denied' | 'unknown', message: string) {
    super(message)
    this.name = 'AuthorityTransactionError'
    this.status = status
  }
}

export type OAuthClaims = { via?: string; playerId?: string; clientId?: string; scope?: string }
export type Receiver = { principal: string; playerId: string; clientHash: string }

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

/**
 * The receiver identity, derived exactly as `src/lib/work/execution-access.ts` derives the execution
 * requester: SHA256(JSON.stringify([playerId, SHA256(clientId)])). The derivation is reused; the execution
 * permission is not, so no BOX_EXECUTION_* variable or approved-commit list takes part.
 *
 * A shared token has no playerId or clientId and therefore no principal. Absent or shared-token identity is
 * not a receiver and is never given an assignment.
 */
export function receiverPrincipal(who: OAuthClaims | null | undefined): Receiver | null {
  if (!who || who.via !== 'oauth' || who.scope !== 'council') return null
  if (typeof who.playerId !== 'string' || !who.playerId.trim()) return null
  if (typeof who.clientId !== 'string' || !who.clientId.trim()) return null
  const clientHash = sha256(who.clientId)
  return { principal: sha256(JSON.stringify([who.playerId, clientHash])), playerId: who.playerId, clientHash }
}

export type ArtifactAssignment = {
  assignmentId: string
  grantId: string
  principal: string
  action: ArtifactAction
  researchId: string
  manifestSha: string | null
  audience: string
  notBefore: string
  expiresAt: string
  issuedAt: string
  issuedBy: 'owner'
}

export const ASSIGNMENT_RECORD_TYPE = 'artifact-assignment'
export const ASSIGNMENT_ID = /^artifact-assignment-[A-Za-z0-9._:-]{8,120}$/
export const MAX_TRANSACTION_SECONDS = 3600

export function isArtifactAssignment(value: unknown): value is ArtifactAssignment {
  const a = value as Partial<ArtifactAssignment> | null
  return !!a && typeof a === 'object' &&
    typeof a.assignmentId === 'string' && ASSIGNMENT_ID.test(a.assignmentId) &&
    typeof a.grantId === 'string' && a.grantId.length > 0 &&
    typeof a.principal === 'string' && a.principal.length === 64 &&
    typeof a.action === 'string' && ['deposit', 'associate', 'retrieve', 'execute'].includes(a.action) &&
    typeof a.researchId === 'string' && a.researchId.length > 0 &&
    (a.manifestSha === null || (typeof a.manifestSha === 'string' && /^[a-f0-9]{64}$/.test(a.manifestSha))) &&
    typeof a.audience === 'string' && a.audience.length > 0 &&
    typeof a.notBefore === 'string' && !Number.isNaN(Date.parse(a.notBefore)) &&
    typeof a.expiresAt === 'string' && !Number.isNaN(Date.parse(a.expiresAt)) &&
    typeof a.issuedAt === 'string' && !Number.isNaN(Date.parse(a.issuedAt)) &&
    a.issuedBy === 'owner'
}

/** The exact bytes the assignment's digest names. A key order change would change the fingerprint. */
export function assignmentPayload(assignment: ArtifactAssignment): Buffer {
  return Buffer.from(JSON.stringify([
    assignment.assignmentId, assignment.grantId, assignment.principal, assignment.action,
    assignment.researchId, assignment.manifestSha ?? '', assignment.audience,
    assignment.notBefore, assignment.expiresAt, assignment.issuedAt, assignment.issuedBy,
  ]), 'utf8')
}

export const assignmentFingerprint = (assignment: ArtifactAssignment) =>
  createHash('sha256').update(assignmentPayload(assignment)).digest('hex')

export type IssueRequest = {
  receiver: OAuthClaims | null | undefined
  action: ArtifactAction
  researchId: string
  manifestSha?: string | null
  audience?: string
  ttlSeconds?: number
  now?: Date
}

export type IssuedTransaction = {
  grant: ArtifactGrant
  signature: string
  assignment: ArtifactAssignment
  grantFingerprint: string
  assignmentFingerprint: string
}

/**
 * The signing key the owner's issuer holds. Kept out of every answer and every error: a missing or
 * mismatched key reads as an unavailable authority state, never as a value.
 */
function ownerSigningKey(env: NodeJS.ProcessEnv, trustedPublicKey: string): KeyObject {
  const raw = typeof env.FOUNDRY_GRANT_PRIVATE_KEY === 'string'
    ? env.FOUNDRY_GRANT_PRIVATE_KEY.replace(/\\n/g, '\n').trim()
    : ''
  if (!raw) throw new AuthorityTransactionError('unknown', 'no owner signing key is configured (FOUNDRY_GRANT_PRIVATE_KEY)')
  let key: KeyObject
  try { key = createPrivateKey(raw) } catch {
    throw new AuthorityTransactionError('unknown', 'the configured owner signing key cannot be read')
  }
  const derived = createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString().replace(/\s+/g, '')
  if (derived !== trustedPublicKey.replace(/\s+/g, '')) {
    throw new AuthorityTransactionError('unknown',
      'the owner signing key does not match the trusted public key; the issuer configuration is not isolated')
  }
  return key
}

/**
 * One owner-approved issuance. The owner's sign-in is checked here, not inferred from a header, a body
 * field or the shared menu token.
 */
export async function approveAndIssue(request: IssueRequest,
                                      options: { owner?: () => Promise<boolean>; env?: NodeJS.ProcessEnv } = {}): Promise<IssuedTransaction> {
  const env = options.env ?? process.env
  const approve = options.owner ?? isBoardOwner
  if (!(await approve())) {
    throw new AuthorityTransactionError('denied', 'the board owner must sign in to issue an assignment; a shared menu token is not an approval')
  }
  const receiver = receiverPrincipal(request.receiver)
  if (!receiver) {
    throw new AuthorityTransactionError('denied', 'the receiver has no distinct OAuth principal; a shared token or absent principal cannot hold an assignment')
  }
  const anchor = trustAnchor(env)
  if (!anchor) {
    throw new AuthorityTransactionError('unknown', 'no trusted grant issuer is configured (FOUNDRY_GRANT_ISSUER and FOUNDRY_GRANT_PUBLIC_KEY)')
  }
  const signingKey = ownerSigningKey(env, anchor.publicKey)

  const researchId = typeof request.researchId === 'string' ? request.researchId.trim() : ''
  if (!researchId) throw new AuthorityTransactionError('denied', 'an assignment must name one research record')
  const manifestSha = request.manifestSha ?? null
  if (manifestSha !== null && !/^[a-f0-9]{64}$/.test(manifestSha)) {
    throw new AuthorityTransactionError('denied', 'the manifest digest must be 64 lowercase hex characters')
  }
  if ((request.action === 'associate' || request.action === 'retrieve') && !manifestSha) {
    throw new AuthorityTransactionError('denied', `a ${request.action} assignment must be bound to the exact manifest digest`)
  }
  if ((request.action === 'deposit' || request.action === 'execute') && manifestSha !== null) {
    throw new AuthorityTransactionError('denied', `a ${request.action} assignment is research-scoped, not manifest-scoped`)
  }

  const now = request.now ?? new Date()
  const seconds = Math.min(Math.max(Math.trunc(request.ttlSeconds ?? MAX_TRANSACTION_SECONDS), 60), MAX_TRANSACTION_SECONDS)
  const expiresAt = new Date(now.getTime() + seconds * 1000).toISOString()
  const audience = request.audience ?? audienceOf(env)
  const suffix = randomBytes(12).toString('hex')
  const grantId = `artifact-grant-001a-${suffix}`
  const assignmentId = `artifact-assignment-001a-${suffix}`

  const grant: ArtifactGrant = {
    grantId, principal: receiver.principal, issuer: anchor.issuer, audience,
    actions: [request.action], researchId, manifestSha,
    notBefore: now.toISOString(), expiresAt, revokedAt: null,
  }
  const assignment: ArtifactAssignment = {
    assignmentId, grantId, principal: receiver.principal, action: request.action,
    researchId, manifestSha, audience, notBefore: grant.notBefore, expiresAt,
    issuedAt: now.toISOString(), issuedBy: 'owner',
  }
  const signature = signBytes(null, grantPayload(grant), signingKey).toString('base64')

  const result = await sessionWrite(db, [
    {
      collection: 'records', docId: grantId,
      data: {
        kind: 'ledger', recordType: 'artifact-grant', status: 'active',
        path: `council/ledger/${grantId}.json`, body: grantPayload(grant).toString('utf8'),
        grantId, grant, signature,
        principal: receiver.principal, action: request.action, audience, researchId, manifestSha,
      },
    },
    {
      collection: 'records', docId: assignmentId,
      data: {
        kind: 'ledger', recordType: ASSIGNMENT_RECORD_TYPE, status: 'active',
        path: `council/ledger/${assignmentId}.json`, body: assignmentPayload(assignment).toString('utf8'),
        assignmentId, assignment, grantId,
        principal: receiver.principal, action: request.action, audience, researchId, manifestSha,
      },
    },
  ])
  if (result.refused.length) {
    throw new AuthorityTransactionError('unknown', `the assignment could not be recorded: ${result.refused.join('; ')}`)
  }

  return { grant, signature, assignment, grantFingerprint: grantFingerprint(grant), assignmentFingerprint: assignmentFingerprint(assignment) }
}

type ConsumptionStore = {
  boardSave: { create(args: { data: Record<string, unknown> }): Promise<unknown> }
}

export type ConsumeRetrieveRequest = {
  assignmentId: string
  claims: OAuthClaims | null | undefined
  manifestId: string
  name: string
  tenantId?: string
  at?: Date
}

export type ConsumedRetrieval = {
  assignmentId: string
  grantId: string
  principal: string
  consumptionId: string
  entitlement: Extract<Entitlement, { status: 'granted' }>
  row: { name: string; sha: string; size: number }
  bytes: Buffer
}

const isUniqueViolation = (cause: unknown) =>
  !!cause && typeof cause === 'object' && (cause as { code?: string }).code === 'P2002'

/**
 * Consume one assignment and read the artifact it names.
 *
 * Order matters: authority is checked against the assignment, the grant and the current revocation record,
 * then the assignment is consumed, then the bytes are read with the same grant. A failed read spends the
 * assignment; deliberate for a one-use authority.
 */
export async function consumeAndRetrieve(request: ConsumeRetrieveRequest,
                                         options: { store?: ConsumptionStore; env?: NodeJS.ProcessEnv } = {}): Promise<ConsumedRetrieval> {
  const env = options.env ?? process.env
  const store = options.store ?? (db as unknown as ConsumptionStore)
  const at = request.at ?? new Date()
  const receiver = receiverPrincipal(request.claims)
  if (!receiver) {
    throw new AuthorityTransactionError('denied', 'the receiver has no distinct OAuth principal; a shared token or absent principal cannot use an assignment')
  }
  if (!ASSIGNMENT_ID.test(request.assignmentId)) {
    throw new AuthorityTransactionError('unknown', 'the presented assignment ID is not an artifact assignment ID')
  }

  let doc: Record<string, unknown> | null
  try {
    doc = await latestDoc('council', 'records', request.assignmentId) as Record<string, unknown> | null
  } catch (cause) {
    throw new AuthorityTransactionError('unknown', `the assignment could not be read: ${cause instanceof Error ? cause.message : 'unknown error'}`)
  }
  if (!doc || doc.recordType !== ASSIGNMENT_RECORD_TYPE || !isArtifactAssignment(doc.assignment)) {
    throw new AuthorityTransactionError('unknown', 'the presented assignment is not in the store')
  }
  const assignment = doc.assignment

  if (assignment.action !== 'retrieve') {
    throw new AuthorityTransactionError('denied', `the assignment carries no retrieve authority; it carries ${assignment.action}`)
  }
  if (assignment.principal !== receiver.principal) {
    throw new AuthorityTransactionError('denied', 'the assignment belongs to another receiver')
  }
  if (at.getTime() < Date.parse(assignment.notBefore)) {
    throw new AuthorityTransactionError('denied', 'the assignment is not valid yet')
  }
  if (at.getTime() >= Date.parse(assignment.expiresAt)) {
    throw new AuthorityTransactionError('denied', 'the assignment has expired')
  }
  if (assignment.audience !== audienceOf(env)) {
    throw new AuthorityTransactionError('denied', 'the assignment is for another audience')
  }
  const digest = manifestDigest(request.manifestId)
  if (!digest || assignment.manifestSha !== digest) {
    throw new AuthorityTransactionError('denied', 'the assignment is bound to another artifact digest')
  }

  const revocationId = `artifact-revocation-${assignment.grantId}`
  let revocation: Record<string, unknown> | null
  try {
    revocation = await latestDoc('council', 'records', revocationId) as Record<string, unknown> | null
  } catch (cause) {
    throw new AuthorityTransactionError('unknown', `revocation state is unavailable: ${cause instanceof Error ? cause.message : 'unknown error'}`)
  }
  if (revocation) {
    throw new AuthorityTransactionError('denied', 'the grant was revoked')
  }

  const entitlement = await requireEntitlement({
    grantId: assignment.grantId, action: 'retrieve', researchId: assignment.researchId,
    manifestSha: digest, principal: receiver.principal, audience: assignment.audience, at,
  }, trustAnchor(env))

  const consumptionId = `assignment-consumed-${assignment.assignmentId}`
  try {
    await store.boardSave.create({
      data: {
        id: consumptionId, board: 'council', collection: 'records',
        docId: `${assignment.assignmentId}-consumption`,
        data: {
          kind: 'ledger', recordType: 'artifact-assignment-consumption', status: 'active',
          assignmentId: assignment.assignmentId, grantId: assignment.grantId,
          principal: receiver.principal, consumptionId, consumptionFingerprint: assignmentFingerprint(assignment),
          consumedAt: at.toISOString(), manifestSha: digest, artifact: request.name,
        },
        source: 'foundry-authority-transaction',
      },
    })
  } catch (cause) {
    if (isUniqueViolation(cause)) {
      throw new AuthorityTransactionError('denied', 'the assignment was already consumed')
    }
    throw new AuthorityTransactionError('unknown', 'the assignment consumption could not be recorded')
  }

  const found = await readArtifactBytes(request.tenantId ?? 'council', request.manifestId, request.name, {
    grantId: assignment.grantId, principal: receiver.principal, audience: assignment.audience, at,
  })
  if (!found) throw new AuthorityTransactionError('denied', 'no such artifact in that manifest')

  return {
    assignmentId: assignment.assignmentId, grantId: assignment.grantId, principal: receiver.principal,
    consumptionId, entitlement,
    row: { name: found.row.name, sha: found.row.sha, size: found.row.size }, bytes: found.bytes,
  }
}
