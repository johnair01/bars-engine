import 'server-only'
import { db } from '@/lib/db'
import { authorStamp, type Author } from '@/lib/board/author'
import { importSubmission, openRound, readEvidence, type Store } from '@/lib/board/review-receiver'
import { prismaReviewStore } from '@/lib/board/review-store'

type Result = { content: { type: 'text'; text: string }[]; isError: boolean }
const out = (v: unknown, isError = false): Result => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }], isError })
const obj = (extra: Record<string, unknown> = {}) => ({ type: 'object', additionalProperties: false, ...extra })

export const REVIEW_MCP_TOOLS = [
  { name: 'review_round_open', title: 'Open a review round', description: 'Operator-only. Binds a round to one published specimen revision, a versioned rubric and assigned reviewers (opaque refs, no invite urls). Idempotent: identical reopen returns already_present; a different binding under the same id is refused. Returns a machine-readable receipt.',
    inputSchema: obj({ properties: { round: { type: 'object' }, by: { type: 'string' } }, required: ['round'] }), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
  { name: 'review_evidence_import', title: 'Import a finalized review submission', description: 'Operator-only. Validates round, artifact/version, revision, rubric, assignment and criteria, then writes candidate evidence atomically under a deterministic id. Replay is already_present with zero writes; a conflicting reuse of a submission id is refused. Never promotes, qualifies or files tickets.',
    inputSchema: obj({ properties: { submission: { type: 'object' }, by: { type: 'string' } }, required: ['submission'] }), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
  { name: 'review_evidence_read', title: 'Read imported review evidence', description: 'Operator-only readback of one imported submission by its submission id, with the digest re-derived.',
    inputSchema: obj({ properties: { submissionId: { type: 'string' } }, required: ['submissionId'] }), annotations: { openWorldHint: false } },  // no readOnlyHint: it reads operator-only evidence, so it stays off the council:read list (route.test keeps hints and list in step)
] as const

export async function callReviewTool(name: string, args: Record<string, unknown>, who: Author, store: Store = prismaReviewStore(db)): Promise<Result | null> {
  if (!REVIEW_MCP_TOOLS.some(t => t.name === name)) return null
  // Operator import only: the council bearer. OAuth player identities (reviewers or any connector) are refused.
  if (who.via !== 'council-token') return out({ ok: false, result: 'rejected', code: 'OPERATOR_ONLY', detail: 'review receiver tools need the council operator key', rowsWritten: 0 }, true)
  const by = typeof args.by === 'string' && args.by.trim() ? args.by.trim().slice(0, 80) : undefined
  const source = authorStamp(who, by)
  if (name === 'review_round_open') { const r = await openRound(store, args.round, source); return out(r, !r.ok) }
  if (name === 'review_evidence_import') { const r = await importSubmission(store, args.submission, source); return out(r, !r.ok) }
  const id = typeof args.submissionId === 'string' ? args.submissionId : ''
  return out(await readEvidence(store, id))
}
