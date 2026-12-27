import type { Approval, Policy, Quote } from './types'
import { canonical, hmac, safeEqualHex, sha256 } from './canon'

const body = (a: Omit<Approval, 'sig'>) => canonical({ quoteId: a.quoteId, jobKey: a.jobKey, maxUsd: a.maxUsd, expiresAt: a.expiresAt, approver: a.approver })

// Issued by the approver (Wendell) outside the MCP caller's reach, with scripts/box-gpu-approve.ts. The secret never enters a job, receipt or log.
export function signApproval(secret: string, a: Omit<Approval, 'sig'>): Approval {
  if (!secret || secret.length < 16) throw new Error('approval secret too short')
  return { ...a, sig: hmac(secret, body(a)) }
}
export const approvalDigest = (a: Approval) => sha256(canonical(a))

// An approval covers exactly one quote and one idempotency key, up to maxUsd, until it expires.
export function verifyApproval(secret: string, a: Approval, quote: Quote, jobKey: string, policy: Policy, now: number) {
  if (!secret || secret.length < 16) throw new Error('spend approval not configured')
  if (!a || typeof a !== 'object' || typeof a.sig !== 'string') throw new Error('spend approval missing')
  if (!safeEqualHex(a.sig, hmac(secret, body(a)))) throw new Error('spend approval signature invalid')
  if (a.quoteId !== quote.quoteId) throw new Error('spend approval is for a different quote')
  if (a.jobKey !== jobKey) throw new Error('spend approval is for a different job key')
  if (!(a.expiresAt > now)) throw new Error('spend approval expired')
  if (!Number.isFinite(a.maxUsd) || a.maxUsd <= 0 || a.maxUsd > policy.maxAllInUsd) throw new Error('spend approval above policy ceiling')
  if (a.maxUsd < quote.allInCeilingUsd) throw new Error('spend approval below the quoted ceiling')
}
