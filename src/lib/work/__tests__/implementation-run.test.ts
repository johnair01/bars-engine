import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkRun, parseRun, type ImplementationRun, type RunContext } from '../implementation-run'
import { checkInvocation, parseInvocation, type PracticeInvocation } from '../practice-gate'

/** The cases the Pydantic model passes too (backend/tests/test_contracts/test_practice_moves.py). */
type Case = { name: string; set: [(string | number)[], unknown][]; refused: string | null }
const RUNS = JSON.parse(readFileSync(path.join(process.cwd(), 'backend/tests/test_contracts/fixtures/implementation_runs.json'), 'utf8')) as { base: Record<string, unknown>; cases: Case[] }
const built = (set: Case['set'] = []): Record<string, unknown> => {
  const run = structuredClone(RUNS.base)
  for (const [at, value] of set) {
    const parent = at.slice(0, -1).reduce<any>((o, k) => o[k], run) // eslint-disable-line @typescript-eslint/no-explicit-any
    const key = at.at(-1)!
    if (value === '__drop__') delete parent[key]; else parent[key] = structuredClone(value)
  }
  return run
}
const ok = (raw: unknown): ImplementationRun => { const p = parseRun(raw); if (!p.ok) throw new Error(p.reasons.join('; ')); return p.run }

describe('ImplementationRun answers as the Pydantic model does', () => {
  for (const c of RUNS.cases) it(c.name, () => {
    const p = parseRun(built(c.set))
    if (c.refused === null) expect(p).toMatchObject({ ok: true })
    else expect(p.ok ? 'validated' : p.reasons.join(' | ')).toContain(c.refused)
  })
})

const LEDGER: Record<string, 'showUp' | 'cleanUp'> = { 'move-t1-showup-1': 'showUp', 'move-t1-showup-2': 'showUp', 'move-t1-cleanup-1': 'cleanUp' }
const CTX: RunContext = {
  ticketId: 't1', contract: { repo: 'johnair01/bars-engine', files: ['src/lib/work/', 'docs/a.md'] }, prior: [],
  knownRevisions: ['b0f820d', 'c0f820d'], moveOf: id => LEDGER[id] ?? null,
}
const rules = (run: ImplementationRun, over: Partial<RunContext> = {}) => checkRun(run, { ...CTX, ...over }).map(f => f.rule)
const first = ok(built())
const round = first.rounds[0]
const second = { ...round, before: 'b0f820d', after: 'c0f820d', actions: [{ ...round.actions[0], receipt_id: 'move-t1-showup-2' }] }
const next = (over: Partial<ImplementationRun> = {}): ImplementationRun => ok({
  ...first, previous_run_receipt: 'checkpoint:3', prior_rounds: first.rounds, rounds: [second],
  trigger: 'qualification-residual', qualification_receipt: 'record:q-1', ...over })
const PRIOR = [{ receipt: 'checkpoint:3', run: first }]

describe('a run against what the server holds', () => {
  it('passes a first run and a second that answers what Qualifying returned', () => {
    expect(rules(first)).toEqual([])
    expect(rules(next(), { prior: PRIOR })).toEqual([])
  })
  it('refuses another ticket, another repository and files the contract does not name', () => {
    expect(rules(ok(built([[['parent_ticket'], 't2']])))).toEqual(['implementation-out-of-scope'])
    expect(rules(ok(built([[['target', 'repo'], 'someone/else']])))).toEqual(['implementation-out-of-scope'])
    expect(rules(ok(built([[['target', 'paths'], ['src/lib/']]])))).toEqual(['implementation-out-of-scope'])
    expect(rules(first, { contract: {} })).toContain('implementation-out-of-scope')
  })
  it('refuses authority that is not the claimed ticket', () => {
    expect(rules(ok(built([[['authority'], ['he would want it']]])))).toEqual(['implementation-no-authority'])
  })
  it('refuses a silent reset: rounds dropped, a new budget, a new name for the work, or a run nobody stored', () => {
    expect(rules(first, { prior: PRIOR })).toContain('implementation-reset')
    expect(rules(next({ prior_rounds: [], rounds: first.rounds }), { prior: PRIOR })).toContain('implementation-reset')
    expect(rules(next({ budget: { ...first.budget, max_rounds: 9 } }), { prior: PRIOR })).toEqual(['implementation-reset'])
    expect(rules(next({ desired_creation: 'the same thing, renamed' }), { prior: PRIOR })).toEqual(['implementation-reset'])
    expect(rules(next({ prior_rounds: [{ ...round, usage: { seconds: 1, compute_units: 0, cost_minor: 0 } }] }), { prior: PRIOR })).toEqual(['implementation-reset'])
    expect(rules(next())).toEqual(['implementation-reset'])
  })
  it('refuses a round after the budget was used up, and one after Qualifying with no residual', () => {
    const spent = [{ receipt: 'checkpoint:3', run: { ...first, exit: 'budget-exhausted' as const } }]
    expect(rules(next(), { prior: spent })).toEqual(['implementation-budget-exhausted'])
    expect(rules(next({ trigger: 'implementation-request', qualification_receipt: null }), { prior: PRIOR })).toEqual(['implementation-reset'])
  })
  it('refuses a revision never checkpointed, a receipt that is no move, and one that is another move', () => {
    expect(rules(first, { knownRevisions: ['c0f820d'] })).toEqual(['implementation-fabricated'])
    const claims = (receipt_id: string) => ok({ ...first, rounds: [{ ...round, actions: [{ ...round.actions[0], receipt_id }] }] })
    expect(rules(claims('move-t1-showup-9'))).toEqual(['implementation-fabricated'])
    expect(rules(claims('move-t1-cleanup-1'))).toEqual(['implementation-fabricated'])
  })
  it('says what it could not check', () => {
    expect(checkRun(first, { prior: [] })).toMatchObject([{ rule: 'implementation-unverified', severity: 'flag' }])
  })
})

describe('the practice gate', () => {
  const show = (over: Partial<PracticeInvocation> = {}) => parseInvocation({ move: 'Show Up', mode: 'execution', receipt: { revision: 'b0f820d', outcome: 'success' }, implementation: built(), ...over })!
  const verdict = (inv: PracticeInvocation, history: PracticeInvocation[] = []) => checkInvocation(inv, { history, knownRevisions: ['b0f820d'], implementation: { ...CTX, prior: [] } })
  it('takes a run at Show Up, and refuses it under Grow Up or as a sixth move', () => {
    expect(verdict(show())).toEqual({ ok: true, findings: [] })
    const wake: PracticeInvocation = { move: 'Wake Up', mode: 'observation', recovered: ['r'] }
    const chain = [wake, ...(['Open Up', 'Clean Up'] as const).map((move): PracticeInvocation => ({ move, mode: 'observation' }))]
    expect(verdict(show({ move: 'Grow Up' }), chain).findings.map(f => f.rule)).toEqual(['implementation-misplaced'])
    expect(parseInvocation({ move: 'Implement', mode: 'execution', implementation: built() })).toBeNull()
  })
  it('refuses rounds told as an observation, and a run that does not validate', () => {
    expect(verdict(show({ mode: 'observation' })).findings.map(f => f.rule)).toContain('implementation-misplaced')
    expect(verdict(show({ implementation: { exit: 'accepted' } })).findings.map(f => f.rule)).toEqual(['invalid-implementation'])
  })
  it('still needs the Show Up\'s own receipt', () => {
    expect(verdict(show({ receipt: undefined })).findings.map(f => f.rule)).toEqual(['execution-without-receipt'])
  })
  it('reads earlier runs from the history when no store was asked', () => {
    const again = checkInvocation(show(), { history: [show()] })
    expect(again.ok).toBe(false)
    expect(again.findings.map(f => f.rule)).toContain('implementation-reset')
  })
})
