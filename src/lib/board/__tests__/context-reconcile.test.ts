import { describe, expect, it } from 'vitest'
import { reconcile, refresh, resolveGoal, type Current, type GoalRow, type Quest } from '../context-reconcile'

const inherited = { at: '2026-12-01', campaign: 'c-old', ancestors: ['m1'], dependencies: ['dep-a'], rulings: [{ id: 'r1', subject: 'q1:desire', value: 'plant seeds' }], creations: [], bars: [] }
const quest = (o: Partial<Quest> = {}): Quest => ({ id: 'q1', state: 'ready', desireSubject: 'q1:desire', inherited, ...o })
const same = (): Current => ({ asOf: '2026-12-14', campaign: 'c-old', ancestors: ['m1'], dependencies: ['dep-a'], rulings: inherited.rulings, creations: [], bars: [], supersededBy: {} })

describe('reconcile', () => {
  it('unchanged control: retain, nothing proposed', () => {
    const d = reconcile(quest(), same())
    expect(d).toMatchObject({ status: 'current', proposal: 'retain', refreshed: null, changes: [] })
  })
  it('superseded dependency and moved campaign: refresh inheritance with evidence', () => {
    const d = reconcile(quest(), { ...same(), campaign: 'c-new', ancestors: ['m1', 'm2'], supersededBy: { 'dep-a': 'dep-b' } })
    expect(d.status).toBe('stale')
    expect(d.proposal).toBe('refresh_inheritance')
    expect(d.changes.map(c => c.kind).sort()).toEqual(['ancestor_added', 'campaign', 'dependency_superseded'])
    expect(d.refreshed?.dependencies).toEqual(['dep-b'])
    expect(d.changes.every(c => c.evidence.length)).toBe(true)
  })
  it('mature creation and qualified BAR: integrate, charge carried by id and not duplicated', () => {
    const q = quest({ inherited: { ...inherited, chargeRef: 'ch1' } })
    const d = reconcile(q, { ...same(), creations: ['live:x'], bars: [{ id: 'bar1', charge: 'ch1' }] })
    expect(d.proposal).toBe('integrate')
    expect(d.refreshed?.chargeRef).toBe('ch1')
    expect(d.refreshed?.bars).toHaveLength(1)
  })
  it('changed desire is never refreshed silently', () => {
    const d = reconcile(quest(), { ...same(), rulings: [{ id: 'r2', subject: 'q1:desire', value: 'harvest instead' }] })
    expect(d).toMatchObject({ status: 'changed_desire', proposal: 'realign_authorized', refreshed: null })
  })
  it('conflicting evidence defers and chooses nothing', () => {
    const d = reconcile(quest(), { ...same(), rulings: [{ id: 'r2', subject: 's', value: 'a' }, { id: 'r3', subject: 's', value: 'b' }] })
    expect(d).toMatchObject({ status: 'conflict', proposal: 'defer', refreshed: null })
    expect(d.conflicts[0].rulings).toEqual(['r2', 'r3'])
  })
  it('no forced mapping: unplaced ids are not added', () => {
    const d = reconcile(quest(), { ...same(), ancestors: ['m1', 'ghost'], unplaced: ['ghost'] })
    expect(d.changes).toEqual([])
    expect(d.status).toBe('unmapped')
    expect(d.proposal).toBe('retain')
  })
  it('active worker: delta shown, nothing proposed against the quest', () => {
    const d = reconcile(quest({ activeWorker: true }), { ...same(), campaign: 'c-new' })
    expect(d).toMatchObject({ status: 'busy', proposal: 'defer', refreshed: null })
    expect(d.changes.length).toBe(1)
  })
  it('idempotent: same evidence same fingerprint; after refresh the quest reads current', () => {
    const cur = { ...same(), campaign: 'c-new', supersededBy: { 'dep-a': 'dep-b' } }
    const a = reconcile(quest(), cur), b = reconcile(quest(), cur)
    expect(a.fingerprint).toBe(b.fingerprint)
    const after = reconcile(quest({ inherited: refresh(inherited, cur) }), { ...cur, dependencies: ['dep-b'] })
    expect(after).toMatchObject({ status: 'current', proposal: 'retain' })
  })
  it('blocked ids never enter the refreshed context, from either side', () => {
    const inh = { ...inherited, campaign: 'c-old', ancestors: ['m1', 'secret'], dependencies: ['dep-a', 'gone'], creations: ['live:gone'], bars: [{ id: 'bar-secret' }], chargeRef: 'ch-secret' }
    const cur: Current = { ...same(), campaign: 'c-ghost', ancestors: ['m1', 'secret', 'ghost', 'm2'], dependencies: ['dep-a', 'ghost'], supersededBy: { 'dep-a': 'secret' },
      rulings: [{ id: 'r-secret', subject: 's', value: 'v' }], creations: ['ghost'], bars: [{ id: 'bar-ghost' }],
      unplaced: ['c-ghost', 'ghost', 'gone', 'live:gone', 'bar-ghost'], unauthorized: ['secret', 'r-secret', 'bar-secret', 'ch-secret'] }
    const d = reconcile(quest({ inherited: inh }), cur)
    expect(d.refreshed).toMatchObject({ ancestors: ['m1', 'm2'], dependencies: ['dep-a'], rulings: [], creations: [], bars: [] })
    expect(d.refreshed?.campaign).toBeUndefined()
    expect(d.refreshed?.chargeRef).toBeUndefined()
    expect(JSON.stringify(d.refreshed)).not.toMatch(/ghost|secret|gone/)
    expect(d.changes.filter(c => c.kind === 'identity_withdrawn').map(c => c.id)).toEqual(['bar-secret', 'gone', 'live:gone', 'secret'])
    // Replay after the refresh: nothing is left to withdraw.
    expect(reconcile(quest({ inherited: d.refreshed! }), cur).changes.filter(c => c.kind === 'identity_withdrawn')).toEqual([])
  })
  it('an unresolved root refreshes nothing even with new evidence (living-binding-m1-m2-reconcile-regression-001)', () => {
    const cur = { ...same(), dependencies: ['dep-a', 'accepted-creation-ratchet-m2-spatial-controls-004'], unresolvedRoot: 'no native Campaign' }
    const d = reconcile(quest(), cur)
    expect(d).toMatchObject({ status: 'unmapped', proposal: 'retain', refreshed: null, held: 'no native Campaign' })
    expect(d.changes.map(c => c.kind)).toEqual(['dependency_added'])
    // An unplaced dependency alone is not an unresolved root: the rest still refreshes.
    expect(reconcile(quest(), { ...cur, unresolvedRoot: undefined, unplaced: ['x'] }).proposal).toBe('refresh_inheritance')
  })
  it('two campaigns conflict and defer', () => {
    expect(reconcile(quest(), { ...same(), campaign: undefined, ambiguous: [{ subject: 'campaign', ids: ['b', 'a'] }] }))
      .toMatchObject({ status: 'conflict', proposal: 'defer', refreshed: null, conflicts: [{ subject: 'campaign', rulings: ['a', 'b'] }] })
  })
  it('a personal goal change never touches the campaign, and the reverse', () => {
    const d = reconcile(quest(), { ...same(), personalGoal: 'g1' })
    expect(d.changes.map(c => c.kind)).toEqual(['personal_goal'])
    expect(d.refreshed).toMatchObject({ campaign: 'c-old', personalGoal: 'g1' })
    const e = reconcile(quest({ inherited: d.refreshed! }), { ...same(), personalGoal: 'g1', campaign: 'c-new' })
    expect(e.refreshed).toMatchObject({ campaign: 'c-new', personalGoal: 'g1' })
  })
})

describe('resolveGoal', () => {
  const goal = (o: Partial<GoalRow> = {}): GoalRow => ({ id: 'cmgoal', stableKey: 'career-q1', playerId: 'w', title: 'Ship it', cadence: 'quarter', status: 'active', supersededById: null, ...o })
  it('resolves by id or stable key to the row id', () => {
    for (const k of ['cmgoal', 'career-q1', 'goal:career-q1']) expect(resolveGoal(k, [goal()], ['w'])).toMatchObject({ status: 'resolved', goal: 'cmgoal', title: 'Ship it' })
  })
  it('a goal-shaped string, a bare campaign id and a missing goal prove nothing', () => {
    for (const k of ['career-y1', 'accepted-creation-ratchet-campaign-001', 'campaign:patreon', undefined])
      expect(resolveGoal(k, [goal()], ['w'])).toMatchObject({ status: 'unresolved', goal: null })
  })
  it('refuses another player\'s goal without its title, a closed goal, and a key two goals answer to', () => {
    const other = resolveGoal('cmgoal', [goal({ playerId: 'x' })], ['w'])
    expect(other).toMatchObject({ status: 'unauthorized', goal: null })
    expect(JSON.stringify(other)).not.toContain('Ship it')
    expect(resolveGoal('cmgoal', [goal()], [])).toMatchObject({ status: 'unauthorized' })
    expect(resolveGoal('cmgoal', [goal({ status: 'superseded', supersededById: 'g2' })], ['w'])).toMatchObject({ status: 'unresolved', reason: expect.stringContaining('g2') })
    expect(resolveGoal('k', [goal({ id: 'k' }), goal({ id: 'b', stableKey: 'k' })], ['w'])).toMatchObject({ status: 'ambiguous', goal: null })
  })
  it('future resolution marks an open goal eligible and keeps a closed goal out', () => {
    expect(resolveGoal('career-q1', [goal()], ['w'])).toMatchObject({ status: 'resolved', goalStatus: 'active', eligibleForFutureWork: true })
    for (const status of ['archived', 'superseded', 'skipped', 'complete'])
      expect(resolveGoal('career-q1', [goal({ status })], ['w'])).toMatchObject({ status: 'unresolved', goal: null })
  })
  it('historical resolution keeps a closed goal as identity, not eligible for future work', () => {
    const superseded = resolveGoal('career-q1', [goal({ status: 'superseded', supersededById: 'g2' })], ['w'], { purpose: 'historical' })
    expect(superseded).toMatchObject({ status: 'resolved', declared: 'career-q1', goal: 'cmgoal', title: 'Ship it',
      eligibleForFutureWork: false, goalStatus: 'superseded', supersededBy: 'g2', historicalOnly: true })
    expect(superseded.reason).toContain('g2')
    expect(resolveGoal('cmgoal', [goal({ status: 'archived' })], ['w'], { purpose: 'historical' }))
      .toMatchObject({ status: 'resolved', goal: 'cmgoal', eligibleForFutureWork: false, goalStatus: 'archived', historicalOnly: true })
    expect(resolveGoal('cmgoal', [goal({ status: 'skipped' })], ['w'], { purpose: 'historical' }))
      .toMatchObject({ status: 'resolved', goal: 'cmgoal', eligibleForFutureWork: false, goalStatus: 'skipped', historicalOnly: true })
    expect(resolveGoal('cmgoal', [goal({ status: 'complete' })], ['w'], { purpose: 'historical' }))
      .toMatchObject({ status: 'resolved', eligibleForFutureWork: false, goalStatus: 'complete', historicalOnly: true })
    // An open goal resolves on both purposes; the closed flags are not set.
    expect(resolveGoal('career-q1', [goal()], ['w'], { purpose: 'historical' }))
      .toMatchObject({ status: 'resolved', goal: 'cmgoal', eligibleForFutureWork: true, goalStatus: 'active' })
  })
  it('historical resolution preserves unauthorized, ambiguous and unresolved outcomes without leaking a title', () => {
    const other = resolveGoal('cmgoal', [goal({ playerId: 'x' })], ['w'], { purpose: 'historical' })
    expect(other).toMatchObject({ status: 'unauthorized', goal: null, eligibleForFutureWork: false })
    expect(JSON.stringify(other)).not.toContain('Ship it')
    expect(resolveGoal('k', [goal({ id: 'k' }), goal({ id: 'b', stableKey: 'k' })], ['w'], { purpose: 'historical' }))
      .toMatchObject({ status: 'ambiguous', goal: null, eligibleForFutureWork: false })
    expect(resolveGoal('career-y1', [goal()], ['w'], { purpose: 'historical' }))
      .toMatchObject({ status: 'unresolved', goal: null, eligibleForFutureWork: false })
    expect(resolveGoal(undefined, [goal()], ['w'], { purpose: 'historical' }))
      .toMatchObject({ status: 'unresolved', declared: null, goal: null, eligibleForFutureWork: false })
  })
})
