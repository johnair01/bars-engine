import { describe, expect, it } from 'vitest'
import { asGoal, reconcile, refresh, type Current, type Quest } from '../context-reconcile'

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
  it('campaign ids are never goals', () => {
    expect(asGoal('campaign:patreon')).toBeNull()
    expect(asGoal('career-q1')).toBe('career-q1')
    expect(JSON.stringify(refresh(inherited, same()))).not.toContain('"goal"')
  })
})
