import { describe, expect, it } from 'vitest'
import { checkInvocation, parseInvocation, replay, type PracticeInvocation } from '../practice-gate'

const wake = (extra: Partial<PracticeInvocation> = {}): PracticeInvocation =>
  ({ move: 'Wake Up', mode: 'observation', recovered: ['accelerate-practice-003'], ...extra })
const rules = (v: ReturnType<typeof checkInvocation>) => v.findings.map(f => f.rule)

describe('practice gate: valid transitions', () => {
  it('walks the loop with receipts and passes', () => {
    const run: PracticeInvocation[] = [
      wake(),
      { move: 'Open Up', mode: 'observation' },
      { move: 'Clean Up', mode: 'execution', receipt: { revision: 'abc1234', outcome: 'success' } },
      { move: 'Grow Up', mode: 'observation' },
      { move: 'Show Up', mode: 'execution', receipt: { url: 'https://example.com/r', outcome: 'partial' } },
    ]
    const { verdicts } = replay(run, { knownRevisions: ['abc1234'] })
    expect(verdicts.map(v => v.ok)).toEqual([true, true, true, true, true])
  })
  it('allows a repeat of the same move and a restart at Wake Up', () => {
    const { verdicts } = replay([wake(), { move: 'Open Up', mode: 'observation' }, { move: 'Open Up', mode: 'observation' }, wake()])
    expect(verdicts.every(v => v.ok)).toBe(true)
  })
})

describe('practice gate: premature Grow Up', () => {
  it('rejects Grow Up with no Wake Up on the claim', () => {
    expect(rules(checkInvocation({ move: 'Grow Up', mode: 'observation' }, { history: [] }))).toContain('grow-without-wake')
  })
  it('rejects proposing Grow Up from a Wake Up that recovered nothing', () => {
    const v = checkInvocation({ move: 'Wake Up', mode: 'observation', proposes: 'Grow Up' }, { history: [] })
    expect(v.ok).toBe(false); expect(rules(v)).toContain('grow-without-wake')
  })
  it('accepts proposing Grow Up once Wake Up recovered capacities', () => {
    expect(checkInvocation(wake({ proposes: 'Grow Up' }), { history: [] }).ok).toBe(true)
  })
  it('rejects skipping Clean Up on the way to Grow Up', () => {
    const v = checkInvocation({ move: 'Grow Up', mode: 'observation' }, { history: [wake(), { move: 'Open Up', mode: 'observation' }] })
    expect(rules(v)).toContain('unsupported-transition')
  })
})

describe('practice gate: observation versus execution and receipts', () => {
  it('rejects an executed move with no receipt', () => {
    expect(rules(checkInvocation({ move: 'Open Up', mode: 'execution' }, { history: [wake()] }))).toContain('execution-without-receipt')
  })
  it('requires an outcome, even for failure', () => {
    expect(rules(checkInvocation({ move: 'Open Up', mode: 'execution', receipt: { url: 'https://x.test/a' } }, { history: [wake()] }))).toContain('invalid-receipt')
    expect(checkInvocation({ move: 'Open Up', mode: 'execution', receipt: { url: 'https://x.test/a', outcome: 'failure' } }, { history: [wake()] }).ok).toBe(true)
  })
  it('flags an observation that claims an executed outcome', () => {
    const v = checkInvocation({ move: 'Open Up', mode: 'observation', receipt: { outcome: 'success', commands: [{ command: 'x', exit: 0 }] } }, { history: [wake()] })
    expect(v.ok).toBe(true); expect(rules(v)).toContain('observation-claims-execution')
  })
  it('rejects a fabricated revision and an unresolved ref', () => {
    const bad = checkInvocation({ move: 'Open Up', mode: 'execution', receipt: { revision: 'deadbeef', outcome: 'success' } }, { history: [wake()], knownRevisions: ['abc1234'] })
    expect(rules(bad)).toContain('fabricated-receipt')
    const ref = checkInvocation({ move: 'Open Up', mode: 'execution', receipt: { ref: 'nope', outcome: 'success' } }, { history: [wake()], refExists: r => r !== 'nope' })
    expect(rules(ref)).toContain('fabricated-receipt')
  })
  it('rejects a success receipt holding a failed command', () => {
    const v = checkInvocation({ move: 'Open Up', mode: 'execution', receipt: { commands: [{ command: 'npm test', exit: 1 }], outcome: 'success' } }, { history: [wake()] })
    expect(v.ok).toBe(false)
  })
})

describe('practice gate: blockers', () => {
  const blocked = (extra = {}): PracticeInvocation => ({ move: 'Open Up', mode: 'observation', blocker: { id: 'box-install', kind: 'agent-limitation', ...extra } })
  it('flags a known blocker repeated with nothing new, rejects the third strike', () => {
    const h = [wake(), blocked()]
    expect(rules(checkInvocation(blocked(), { history: h }))).toEqual(['repeated-blocker'])
    expect(checkInvocation(blocked(), { history: h }).ok).toBe(true)
    const v = checkInvocation(blocked(), { history: [...h, blocked()] })
    expect(v.ok).toBe(false); expect(rules(v)).toContain('third-strike')
  })
  it('lets a blocker through again when new evidence is named', () => {
    expect(checkInvocation(blocked({ newEvidence: 'abc1234' }), { history: [wake(), blocked(), blocked({ newEvidence: 'x' })] }).findings).toEqual([])
  })
  it('rejects a campaign dependency without evidence and capacities checked', () => {
    const v = checkInvocation({ move: 'Open Up', mode: 'observation', blocker: { id: 'box', kind: 'campaign-dependency' } }, { history: [wake()] })
    expect(rules(v)).toContain('dependency-without-evidence')
    const ok = checkInvocation({ move: 'Open Up', mode: 'observation',
      blocker: { id: 'box', kind: 'campaign-dependency', evidenceOfNecessity: 'rec-1', capacitiesChecked: ['freebuff'] } }, { history: [wake()] })
    expect(ok.ok).toBe(true)
  })
})

describe('parseInvocation', () => {
  it('refuses unknown moves and missing modes', () => {
    expect(parseInvocation({ move: 'Accelerate', mode: 'execution' })).toBeNull()
    expect(parseInvocation({ move: 'Wake Up' })).toBeNull()
    expect(parseInvocation('Wake Up')).toBeNull()
  })
})
