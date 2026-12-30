/**
 * Practice gate: typed practice invocation with required evidence and explicit transitions, checked at the governed
 * MCP boundary (chatgpt_checkpoint, practice_check). It reads the existing contracts and adds no ontology:
 *   - the five moves of the game loop (Wake Up / Open Up / Clean Up / Grow Up / Show Up, CLAUDE.md "Project Ethos")
 *   - receipt return (accelerate-practice-003: every move logs a receipt, success, partial or failure)
 *   - false-dependency gate (motion-foundry-chatgpt-false-dependency-strikes-001: name playable proof, qualified
 *     capabilities, actual missing dependency and evidence of necessity; third strike needs a changed approach)
 *   - noninterference (accelerate-practice-003: no repeated unchanged probes)
 *   - Implementation (implementation-run.ts): bounded production inside a Show Up, checked against the runs stored before it
 *   - evidence shape of chatgpt_complete (revision of 7 to 40 hex, commands that exit 0 or an https link)
 *
 * Scope: this gates what an agent passes THROUGH a governed tool. It cannot see or stop arbitrary chat prose, and an
 * agent that never calls the tool is not gated. See the store record practice-gate-mcp-001 for bypass limits.
 */

import { checkRun, parseRun, type ImplementationRun, type RunContext, type RunRule } from './implementation-run'

export const PRACTICE_MOVES = ['Wake Up', 'Open Up', 'Clean Up', 'Grow Up', 'Show Up'] as const
export type PracticeMove = (typeof PRACTICE_MOVES)[number]

export type PracticeMode = 'observation' | 'execution'

export interface PracticeReceipt {
  /** A store record id, ticket id or checkpoint the receipt lives in. */
  ref?: string
  revision?: string
  url?: string
  commands?: { command: string; exit: number }[]
  /** success, partial and failure each need a receipt (accelerate-practice-003, ruling 2026-12-12). */
  outcome?: 'success' | 'partial' | 'failure'
}

export interface PracticeBlocker {
  /** A stable name for the blocker, e.g. `box-install-unavailable`. */
  id: string
  /** What is new since this blocker was last logged: a receipt ref, a changed revision or a ruling. */
  newEvidence?: string
  /** `agent` = this agent cannot do it; `campaign` = the campaign truly needs a thing that is missing. */
  kind: 'agent-limitation' | 'campaign-dependency'
  /** Required for a campaign dependency: the evidence that it is necessary. */
  evidenceOfNecessity?: string
  /** Required for a campaign dependency: what existing qualified capacity was checked and why it cannot serve. */
  capacitiesChecked?: string[]
}

export interface PracticeInvocation {
  move: PracticeMove
  /** What the agent says it did. `execution` demands a receipt; `observation` must not claim an executed outcome. */
  mode: PracticeMode
  /** Wake Up: the existing capacities, records or tickets recovered before anything new is proposed. */
  recovered?: string[]
  /** The move this invocation proposes next, if any. */
  proposes?: PracticeMove
  receipt?: PracticeReceipt
  blocker?: PracticeBlocker
  /** Show Up only: an ImplementationRun, kept as it was sent. */
  implementation?: unknown
}

export type PracticeRule =
  | RunRule
  | 'implementation-misplaced'
  | 'unknown-move'
  | 'unsupported-transition'
  | 'grow-without-wake'
  | 'execution-without-receipt'
  | 'observation-claims-execution'
  | 'invalid-receipt'
  | 'fabricated-receipt'
  | 'repeated-blocker'
  | 'third-strike'
  | 'agent-limit-as-dependency'
  | 'dependency-without-evidence'

export interface PracticeFinding {
  rule: PracticeRule
  /** `reject` stops the call at the tool boundary; `flag` lets it through and is stored with the checkpoint. */
  severity: 'reject' | 'flag'
  message: string
}

export interface PracticeVerdict {
  ok: boolean
  findings: PracticeFinding[]
}

const HEX = /^[a-f0-9]{7,40}$/i
const nextOf = (m: PracticeMove): PracticeMove => PRACTICE_MOVES[(PRACTICE_MOVES.indexOf(m) + 1) % PRACTICE_MOVES.length]

export const isMove = (v: unknown): v is PracticeMove => typeof v === 'string' && (PRACTICE_MOVES as readonly string[]).includes(v)

/** Pull a typed invocation out of loose tool arguments; null when it is not shaped like one. */
export function parseInvocation(v: unknown): PracticeInvocation | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!isMove(o.move)) return null
  const mode = o.mode === 'execution' || o.mode === 'observation' ? o.mode : null
  if (!mode) return null
  const strs = (a: unknown) => (Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string' && !!x.trim()).map(x => x.trim()) : [])
  const r = o.receipt && typeof o.receipt === 'object' ? (o.receipt as Record<string, unknown>) : null
  const b = o.blocker && typeof o.blocker === 'object' ? (o.blocker as Record<string, unknown>) : null
  return {
    move: o.move, mode,
    ...(strs(o.recovered).length ? { recovered: strs(o.recovered) } : {}),
    ...(isMove(o.proposes) ? { proposes: o.proposes } : {}),
    ...(r ? { receipt: {
      ...(typeof r.ref === 'string' ? { ref: r.ref.trim() } : {}),
      ...(typeof r.revision === 'string' ? { revision: r.revision.trim() } : {}),
      ...(typeof r.url === 'string' ? { url: r.url.trim() } : {}),
      ...(Array.isArray(r.commands) ? { commands: (r.commands as { command?: unknown; exit?: unknown }[]).filter((c): c is { command: string; exit: number } => !!c && typeof c.command === 'string' && Number.isInteger(c.exit)) } : {}),
      ...(r.outcome === 'success' || r.outcome === 'partial' || r.outcome === 'failure' ? { outcome: r.outcome } : {}),
    } } : {}),
    ...(b && typeof b.id === 'string' && (b.kind === 'agent-limitation' || b.kind === 'campaign-dependency') ? { blocker: {
      id: b.id.trim(), kind: b.kind,
      ...(typeof b.newEvidence === 'string' && b.newEvidence.trim() ? { newEvidence: b.newEvidence.trim() } : {}),
      ...(typeof b.evidenceOfNecessity === 'string' && b.evidenceOfNecessity.trim() ? { evidenceOfNecessity: b.evidenceOfNecessity.trim() } : {}),
      ...(strs(b.capacitiesChecked).length ? { capacitiesChecked: strs(b.capacitiesChecked) } : {}),
    } } : {}),
    ...(o.implementation !== undefined ? { implementation: o.implementation } : {}),
  }
}

/** The Implementation runs in a claim's invocations, oldest first. `receiptOf` names each by where it is stored. */
export function storedRuns(history: PracticeInvocation[], receiptOf: (index: number) => string = i => `checkpoint:${i + 1}`): { receipt: string; run: ImplementationRun }[] {
  return history.flatMap((h, i) => {
    const p = h.implementation === undefined ? null : parseRun(h.implementation)
    return p?.ok ? [{ receipt: receiptOf(i), run: p.run }] : []
  })
}

export interface GateContext {
  /** Earlier invocations on this claim, oldest first. */
  history: PracticeInvocation[]
  /** Revisions the claim already checkpointed; a receipt revision must be one of these or be checked by `revisionExists`. */
  knownRevisions?: string[]
  /** Optional resolver for a receipt ref (store record or ticket). false = the ref does not exist. */
  refExists?: (ref: string) => boolean
  /** What the server holds about an Implementation run. Left out, the run is checked against the history alone. */
  implementation?: Omit<RunContext, 'knownRevisions'>
}

/** Check one invocation against the claim's history. Pure: same inputs, same verdict. */
export function checkInvocation(inv: PracticeInvocation, ctx: GateContext): PracticeVerdict {
  const findings: PracticeFinding[] = []
  const add = (rule: PracticeRule, severity: 'reject' | 'flag', message: string) => findings.push({ rule, severity, message })
  const history = ctx.history
  const last = history[history.length - 1]

  if (!isMove(inv.move)) add('unknown-move', 'reject', `${String(inv.move)} is not one of ${PRACTICE_MOVES.join(', ')}.`)

  // Transitions: repeat, step to the next move, or restart at Wake Up. Anything else skipped a move.
  if (last && inv.move !== last.move && inv.move !== nextOf(last.move) && inv.move !== 'Wake Up') {
    add('unsupported-transition', 'reject',
      `${last.move} to ${inv.move} skips ${nextOf(last.move)}. Go to ${nextOf(last.move)}, repeat ${last.move}, or restart at Wake Up.`)
  }

  // Grow Up (invoked or proposed) needs an earlier Wake Up in this claim that recovered existing capacities.
  const growing = inv.move === 'Grow Up' || inv.proposes === 'Grow Up'
  if (growing) {
    const woke = [...history, ...(inv.move === 'Wake Up' ? [inv] : [])].some(h => h.move === 'Wake Up' && (h.recovered?.length ?? 0) > 0)
    if (!woke) add('grow-without-wake', 'reject',
      'Grow Up needs a Wake Up on this claim that names the existing capacities it recovered (recovered: [record or ticket ids]).')
  }

  // Observation versus execution.
  const rc = inv.receipt
  if (inv.mode === 'observation' && rc && (rc.commands?.length || rc.outcome === 'success')) {
    add('observation-claims-execution', 'flag', 'An observation carries an executed outcome. Declare mode execution with its receipt, or drop the claim.')
  }
  if (inv.mode === 'execution') {
    if (!rc || (!rc.ref && !rc.revision && !rc.url && !rc.commands?.length)) {
      add('execution-without-receipt', 'reject',
        'An executed move logs its receipt: a ref, a revision, an https url or commands with exit status, with an outcome of success, partial or failure.')
    } else {
      if (!rc.outcome) add('invalid-receipt', 'reject', 'The receipt names no outcome (success, partial or failure).')
      if (rc.revision && !HEX.test(rc.revision)) add('invalid-receipt', 'reject', 'receipt.revision must be 7 to 40 hex characters.')
      if (rc.url && !/^https:\/\//.test(rc.url)) add('invalid-receipt', 'reject', 'receipt.url must be an https link.')
      if (rc.outcome === 'success' && rc.commands?.some(c => c.exit !== 0)) {
        add('invalid-receipt', 'reject', 'A success receipt cannot hold a command that exited non-zero; report partial or failure.')
      }
      // Fabricated receipt: a revision never checkpointed on this claim, or a ref that does not resolve.
      if (rc.revision && ctx.knownRevisions && !ctx.knownRevisions.some(k => k.toLowerCase().startsWith(rc.revision!.toLowerCase()) || rc.revision!.toLowerCase().startsWith(k.toLowerCase()))) {
        add('fabricated-receipt', 'reject', `Revision ${rc.revision} was never checkpointed on this claim; checkpoint it first or give a url.`)
      }
      if (rc.ref && ctx.refExists && !ctx.refExists(rc.ref)) {
        add('fabricated-receipt', 'reject', `Receipt ref ${rc.ref} does not resolve to a record or ticket.`)
      }
    }
  }

  // Implementation is production, so it sits in a Show Up that ran. A run stopped before any round may be an observation.
  if (inv.implementation !== undefined) {
    const p = parseRun(inv.implementation)
    if (inv.move !== 'Show Up') add('implementation-misplaced', 'reject', `Implementation is production inside a Show Up, never a ${inv.move}.`)
    if (!p.ok) add('invalid-implementation', 'reject', p.reasons.join('; '))
    else {
      if (p.run.rounds.length && inv.mode !== 'execution') add('implementation-misplaced', 'reject', 'A run with new rounds was executed: mode is execution, with its receipt.')
      for (const f of checkRun(p.run, { prior: storedRuns(history), ...ctx.implementation, ...(ctx.knownRevisions ? { knownRevisions: ctx.knownRevisions } : {}) })) add(f.rule, f.severity, f.message)
    }
  }

  // Blockers: known versus new evidence, and an agent limit versus a campaign dependency.
  const b = inv.blocker
  if (b) {
    const prior = history.filter(h => h.blocker?.id === b.id)
    if (prior.length > 0 && !b.newEvidence) {
      add(prior.length >= 2 ? 'third-strike' : 'repeated-blocker', prior.length >= 2 ? 'reject' : 'flag',
        prior.length >= 2
          ? `Blocker ${b.id} was logged ${prior.length} times with no new evidence. A third strike needs a changed approach, not another probe.`
          : `Blocker ${b.id} is already logged. Say what is new (newEvidence) or do not probe it again.`)
    }
    if (b.kind === 'campaign-dependency') {
      if (!b.evidenceOfNecessity || !b.capacitiesChecked?.length) {
        add('dependency-without-evidence', 'reject',
          'A campaign dependency names the evidence it is necessary (evidenceOfNecessity) and the qualified capacities it checked (capacitiesChecked).')
      }
    } else if (inv.proposes && inv.proposes !== inv.move && inv.move === 'Wake Up' && !(inv.recovered?.length)) {
      add('agent-limit-as-dependency', 'flag',
        'This agent limit is moving the campaign forward without recovered capacities; another lane may already hold the capacity.')
    }
  }

  return { ok: !findings.some(f => f.severity === 'reject'), findings }
}

/** Replay a claim's invocations in order; the first rejection stops the replay. Used by the tests and the dry run. */
export function replay(list: PracticeInvocation[], base: Omit<GateContext, 'history'> = {}): { verdicts: PracticeVerdict[] } {
  const history: PracticeInvocation[] = []
  const verdicts: PracticeVerdict[] = []
  for (const inv of list) {
    const v = checkInvocation(inv, { ...base, history })
    verdicts.push(v)
    if (v.ok) history.push(inv)
  }
  return { verdicts }
}
