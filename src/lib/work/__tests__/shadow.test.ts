import { describe, expect, it, vi } from 'vitest'
import { claimFinding, cleanIds, doneFinding, gameKind, recordClaimShadow, recordDoneShadow, shadowEdges, tallyShadow } from '../shadow'

const full = { contract: { repo: 'johnair01/bars-engine', files: ['a.ts'], done: 'it renders', goal: 'g1' } }
const NOW = new Date('2026-12-08T12:00:00Z')

describe('shadow gates', () => {
  it('finds game work: pictures, characters and places only', () => {
    expect(gameKind('Redraw the elder robe look', '')).toBe('picture')
    expect(gameKind('Make six distinct sect village people', '')).toBe('character')
    expect(gameKind('Build the homestead map', '')).toBe('place')
    expect(gameKind('Fix the claim route', '')).toBeNull()
  })

  it('records what a claim lacks without refusing', () => {
    const f = claimFinding({ id: 't', title: 'Draw the village elder', brief: 'x', basis: {} }, NOW)!
    expect(f.missing).toEqual(['repo', 'files', 'done', 'goal'])
    expect(f.wouldRefuse).toBe(true)
    expect(claimFinding({ id: 't', title: 'Draw the village elder', brief: 'x', basis: full }, NOW)!.wouldRefuse).toBe(false)
    expect(claimFinding({ id: 't', title: 'Fix the route', brief: '', basis: {} })).toBeNull()
  })

  it('a done without cites would be refused even when the contract is whole', () => {
    const t = { id: 't', title: 'Draw the village elder', brief: '', basis: full }
    expect(doneFinding(t, [], NOW)).toMatchObject({ noCites: true, wouldRefuse: true, missing: [] })
    expect(doneFinding(t, ['canon-elder-1'], NOW)).toMatchObject({ noCites: false, wouldRefuse: false })
  })

  it('cleans ids and writes cites and built_by edges', () => {
    expect(cleanIds('a, b ,a,bad id')).toEqual(['a', 'b'])
    expect(shadowEdges('t', ['bible-1'], ['https://github.com/o/r/pull/9', 'rec-2'])).toEqual([
      { from: 'ticket:t', to: 'record:bible-1', kind: 'cites' },
      { from: 'ticket:t', to: 'pr:o/r#9', kind: 'built_by' },
      { from: 'ticket:t', to: 'record:rec-2', kind: 'built_by' },
    ])
  })

  it('tallies would-refuse counts per lane inside the window', () => {
    const e = (wouldRefuse: boolean, noCites?: boolean, at = NOW.toISOString()) => ({ at, kind: 'picture', missing: [], wouldRefuse, noCites })
    const rows = [
      { lane: 'claude', basis: { shadow: { claim: e(true), done: e(true, true) } } },
      { lane: 'claude', basis: { shadow: { claim: e(false) } } },
      { lane: 'zo', basis: { shadow: { claim: e(true, undefined, '2026-12-01T00:00:00Z') } } },
      { lane: 'zo', basis: {} },
    ]
    expect(tallyShadow(rows, new Date('2026-12-07T12:00:00Z'))).toEqual([
      { lane: 'claude', claims: 2, claimsWouldRefuse: 1, dones: 1, donesWouldRefuse: 1, noCites: 1, noContext: 0 },
      { lane: 'zo', claims: 0, claimsWouldRefuse: 0, dones: 0, donesWouldRefuse: 0, noCites: 0, noContext: 0 },
    ])
  })

  it('never throws when the store fails', async () => {
    const db = { workTicket: { update: vi.fn().mockRejectedValue(new Error('down')) }, boardEdge: { upsert: vi.fn() } } as never
    const t = { id: 't', title: 'Draw the village elder', brief: '', basis: {} }
    await expect(recordClaimShadow(db, t)).resolves.toBeUndefined()
    await expect(recordDoneShadow(db, t, { cites: ['c1'] })).resolves.toBeUndefined()
  })
})
