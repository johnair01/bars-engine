/**
 * Implementation: bounded, recursive production inside a Show Up (records rhizomia-implementation-practice-002 and
 * implement-show-up-placement-ratchet-001). It is not a sixth move and never a Grow Up. The shape is `ImplementationRun` in
 * backend/app/contracts/practice_moves.py; both sides pass backend/tests/test_contracts/fixtures/implementation_runs.json.
 *
 * `parseRun` checks what a run says about itself. `checkRun` checks it against what the server holds: the ticket and its
 * contract, the runs checkpointed before it, the revisions checkpointed and the ticket's own move ledger. A run ends by
 * returning to its parent ticket. It accepts nothing, closes nothing and mints nothing. Usage is what the worker reports.
 */
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { MOVES, type Move } from '@/lib/board/move-rules'

const Text = z.string().trim().min(1).max(4000)
const Texts = z.array(Text).max(100)
const Units = z.number().int().min(0)
const plain = (p: string) => !p.includes('\\') && p.replace(/\/$/, '').split('/').every(part => !['', '.', '..'].includes(part))
const within = (path: string, roots: readonly string[]) =>
  plain(path) && roots.some(r => path === r || path.startsWith(r.endsWith('/') ? r : `${r}/`))

const Usage = z.strictObject({ seconds: Units, compute_units: Units, cost_minor: Units })
const Receipt = z.strictObject({
  outcome: z.enum(['success', 'partial', 'fail', 'held']), result: Text, refs: Texts.default([]), checked_by: z.string().trim().nullable().default(null),
})
const Action = z.strictObject({ move: z.enum(MOVES), receipt_id: Text, receipt: Receipt })
  .refine(a => a.receipt.refs.length > 0, 'each executed action needs evidence')
const Round = z.strictObject({ before: Text, after: Text, touched: Texts.min(1), actions: z.array(Action).min(1).max(50), usage: Usage })
  .refine(r => r.before !== r.after, 'a round that left the artifact as it was is not a production round')
  .refine(r => r.actions.some(a => a.move === 'showUp'), 'production is a Show Up: the round has a showUp action')

const DIMENSIONS = ['seconds', 'compute_units', 'cost_minor'] as const

export const ImplementationRunSchema = z.strictObject({
  parent_move: z.literal('showUp'),
  parent_ticket: Text,
  parent_target: Text,
  desired_creation: Text,
  acceptance: Texts.min(1),
  residual: Text,
  trigger: z.enum(['creation-aligned-action', 'implementation-request', 'qualification-residual']),
  qualification_receipt: Text.nullable().default(null),
  authority: Texts.min(1),
  target: z.strictObject({ repo: Text, paths: Texts.min(1).refine(ps => ps.every(plain), 'a target path is relative to the repository and has no . or .. part') }),
  inherited_capacity: Texts.default([]),
  initial_checkpoint: Text,
  budget: Usage.extend({ max_rounds: z.number().int().min(1), compute_unit: Text, currency: z.string().regex(/^[A-Z]{3}$/) }),
  previous_run_receipt: Text.nullable().default(null),
  prior_rounds: z.array(Round).max(100).default([]),
  rounds: z.array(Round).max(100).default([]),
  exit: z.enum(['ready-for-qualification', 'obstructed', 'scope-changed', 'budget-exhausted']),
  exit_detail: Text,
  exit_evidence: Texts.min(1),
  next_round_estimate: Usage.nullable().default(null),
}).superRefine((run, ctx) => {
  const say = (message: string) => ctx.addIssue({ code: 'custom', message })
  if ((run.trigger === 'qualification-residual') !== !!run.qualification_receipt) say('a qualification residual names its qualification_receipt, and nothing else does')
  if (run.prior_rounds.length && !run.previous_run_receipt) say('inherited rounds name the run they came from (previous_run_receipt)')
  const history = [...run.prior_rounds, ...run.rounds]
  if (history.length > run.budget.max_rounds) say('production round budget exceeded')
  const used = Object.fromEntries(DIMENSIONS.map(k => [k, history.reduce((n, r) => n + r.usage[k], 0)])) as Record<(typeof DIMENSIONS)[number], number>
  if (DIMENSIONS.some(k => used[k] > run.budget[k])) say('resource budget exceeded')
  let at = run.initial_checkpoint
  const seen = new Set<string>()
  for (const r of history) {
    if (r.before !== at) say('checkpoint history is discontinuous')
    at = r.after
    if (!r.touched.every(p => within(p, run.target.paths))) say('a round touched a path outside the target')
    for (const a of r.actions) {
      if (seen.has(a.receipt_id)) say('executed action receipt repeated')
      seen.add(a.receipt_id)
    }
  }
  if (run.exit === 'ready-for-qualification') {
    const last = run.rounds.at(-1)?.actions.filter(a => a.move === 'showUp').at(-1)
    if (!run.rounds.length) say('production readiness requires a new executed round')
    else if (last && last.receipt.outcome !== 'success') say('production readiness requires the last showUp to have succeeded')
  }
  if (run.exit === 'budget-exhausted') {
    const overrun = run.next_round_estimate !== null && DIMENSIONS.some(k => used[k] + run.next_round_estimate![k] > run.budget[k])
    if (history.length !== run.budget.max_rounds && !overrun) say('budget exhaustion requires a reached cap or next-round overrun')
  }
})
export type ImplementationRun = z.infer<typeof ImplementationRunSchema>

export function parseRun(raw: unknown): { ok: true; run: ImplementationRun } | { ok: false; reasons: string[] } {
  const r = ImplementationRunSchema.safeParse(raw)
  return r.success ? { ok: true, run: r.data }
    : { ok: false, reasons: r.error.issues.map(i => i.code === 'unrecognized_keys' ? `${i.keys.join(', ')}: ${i.message}` : i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message) }
}

export type RunRule = 'invalid-implementation' | 'implementation-out-of-scope' | 'implementation-no-authority'
  | 'implementation-reset' | 'implementation-budget-exhausted' | 'implementation-fabricated' | 'implementation-unverified'
export interface RunFinding { rule: RunRule; severity: 'reject' | 'flag'; message: string }

/** What the server holds about the undertaking. A field left out was not looked up, and the verdict says so. */
export interface RunContext {
  ticketId?: string
  contract?: { repo?: string; files?: string[] }
  /** Runs already checkpointed on this ticket, oldest first, across every claim. `receipt` is `checkpoint:<n>`. */
  prior: { receipt: string; run: ImplementationRun }[]
  knownRevisions?: string[]
  /** The basic move a log_move record on this ticket holds, or null when there is no such record. */
  moveOf?: (receiptId: string) => Move | null
}

/** The undertaking a ticket holds. These stay as the first run bound them. */
const BOUND = ['parent_ticket', 'parent_target', 'desired_creation', 'acceptance', 'target', 'budget', 'initial_checkpoint'] as const
const sameRevision = (a: string, b: string) => { const x = a.toLowerCase(), y = b.toLowerCase(); return x.startsWith(y) || y.startsWith(x) }

export function checkRun(run: ImplementationRun, ctx: RunContext): RunFinding[] {
  const out: RunFinding[] = []
  const reject = (rule: RunRule, message: string) => { out.push({ rule, severity: 'reject', message }) }

  if (ctx.ticketId) {
    if (run.parent_ticket.replace(/^ticket:/, '') !== ctx.ticketId) reject('implementation-out-of-scope', `The run's parent is ${run.parent_ticket}; this claim is on ${ctx.ticketId}.`)
    if (!run.authority.some(a => a.replace(/^ticket:/, '') === ctx.ticketId)) reject('implementation-no-authority', `The authority to produce here is the claimed ticket: authority includes ticket:${ctx.ticketId}.`)
  }
  if (ctx.contract) {
    const files = ctx.contract.files ?? []
    if (run.target.repo !== ctx.contract.repo) reject('implementation-out-of-scope', `The target repository is ${run.target.repo}; the ticket's contract names ${ctx.contract.repo ?? 'none'}.`)
    const outside = run.target.paths.filter(p => !within(p, files))
    if (outside.length) reject('implementation-out-of-scope', `Outside the files the ticket's contract names: ${outside.join(', ')}.`)
  }

  const last = ctx.prior.at(-1)
  if (!last && run.previous_run_receipt) reject('implementation-reset', `No earlier run is stored on this ticket, so ${run.previous_run_receipt} is not one.`)
  if (last) {
    const moved = BOUND.filter(k => !isDeepStrictEqual(run[k], last.run[k]))
    if (moved.length) reject('implementation-reset', `This ticket's undertaking is already bound; ${moved.join(', ')} changed. A larger budget or another creation is a new authorization, on its own ticket.`)
    if (run.previous_run_receipt !== last.receipt) reject('implementation-reset', `previous_run_receipt is ${last.receipt}, the last run stored on this ticket.`)
    if (!isDeepStrictEqual(run.prior_rounds, [...last.run.prior_rounds, ...last.run.rounds])) reject('implementation-reset', 'prior_rounds is every round stored so far, unchanged. The budget already spent travels with them.')
    if (run.rounds.length && last.run.exit === 'budget-exhausted') reject('implementation-budget-exhausted', 'The last run said the budget was used up. No further round fits this undertaking.')
    if (run.rounds.length && last.run.exit === 'ready-for-qualification' && run.trigger !== 'qualification-residual') reject('implementation-reset', 'The last run went to Qualifying. A further round answers the residual it returned (trigger: qualification-residual).')
  }

  if (ctx.knownRevisions) {
    const unknown = run.rounds.map(r => r.after).filter(a => !ctx.knownRevisions!.some(k => sameRevision(k, a)))
    if (unknown.length) reject('implementation-fabricated', `Never checkpointed on this ticket: ${unknown.join(', ')}. Send the round's revision with its checkpoint.`)
  }
  if (ctx.moveOf) {
    for (const a of run.rounds.flatMap(r => r.actions)) {
      const held = ctx.moveOf(a.receipt_id)
      if (held === null) reject('implementation-fabricated', `${a.receipt_id} is not a move logged on this ticket.`)
      else if (held !== a.move) reject('implementation-fabricated', `${a.receipt_id} is a ${held}, not a ${a.move}.`)
    }
  }
  const unseen = [!ctx.ticketId && 'the ticket', !ctx.contract && 'its contract', !ctx.knownRevisions && 'the revisions', !ctx.moveOf && 'the move records'].filter(Boolean)
  if (unseen.length) out.push({ rule: 'implementation-unverified', severity: 'flag', message: `Checked without ${unseen.join(', ')}. Only a lane checkpoint checks a run against those.` })
  return out
}
