import { describe, expect, it, vi } from 'vitest'
import * as shadowModule from '../shadow'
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
      { lane: 'claude', claims: 2, claimsWouldRefuse: 1, dones: 1, donesWouldRefuse: 1, noCites: 1, noContext: 0, contract: 0, contractWouldRefuse: 0 },
      { lane: 'zo', claims: 0, claimsWouldRefuse: 0, dones: 0, donesWouldRefuse: 0, noCites: 0, noContext: 0, contract: 0, contractWouldRefuse: 0 },
    ])
  })

  it('never throws when the store fails', async () => {
    const db = { workTicket: { update: vi.fn().mockRejectedValue(new Error('down')) }, boardEdge: { upsert: vi.fn() } } as never
    const t = { id: 't', title: 'Draw the village elder', brief: '', basis: {} }
    await expect(recordClaimShadow(db, t)).resolves.toBeUndefined()
    await expect(recordDoneShadow(db, t, { cites: ['c1'] })).resolves.toBeUndefined()
  })
})

describe('design-contract shadow (ticket cmxt8xpb108i7kv9njq7vub8f)', () => {
  const m = shadowModule
  const pinned = (receipt?: unknown) => ({ ...full, inheritance: { pin: { requirements: ['character-design-contract'] }, ...(receipt ? { receipt } : {}) } })

  it('a character ticket with no contract pin is logged at claim, and a pinned one is clean', () => {
    const f = m.contractFinding({ id: 't', title: 'Make six distinct sect village people', brief: '', basis: full }, 'claim', NOW)!
    expect(f).toMatchObject({ move: 'claim', pinned: false, wouldRefuse: true })
    expect(f.findings[0]).toMatch(/^no-contract-pin: character work/)
    expect(m.contractFinding({ id: 't', title: 'Make six distinct sect village people', brief: '', basis: pinned() }, 'claim', NOW))
      .toMatchObject({ pinned: true, findings: [], wouldRefuse: false })
    expect(m.contractFinding({ id: 't', title: 'Fix the claim route', brief: '', basis: full }, 'claim', NOW)).toBeNull()
  })

  it('at done it reads what the conformance tier logged in shadow mode', () => {
    const receipt = { tiers: { conformance: [{ requirement: 'character-design-contract', status: 'receipt-absent' }] },
      shadow: [{ tier: 'conformance', requirement: 'character-design-contract', reason: 'receipt-absent' }] }
    const f = m.contractFinding({ id: 't', title: 'x', brief: '', basis: pinned(receipt) }, 'done', NOW)!
    expect(f.findings).toEqual(['conformance character-design-contract: receipt-absent'])
    const none = m.contractFinding({ id: 't', title: 'x', brief: '', basis: pinned() }, 'done', NOW)!
    expect(none.findings[0]).toMatch(/^no-conformance-tier/)
    const clean = m.contractFinding({ id: 't', title: 'x', brief: '', basis: pinned({ tiers: { conformance: [] } }) }, 'done', NOW)!
    expect(clean.wouldRefuse).toBe(false)
  })

  it('the done shadow keeps the inheritance receipt the route wrote after the move', async () => {
    const receipt = { tiers: { conformance: [] }, admissible: true }
    let stored: Record<string, unknown> = { ...pinned(receipt) }
    const db = { workTicket: {
      findUnique: vi.fn(async () => ({ basis: stored })),
      update: vi.fn(async ({ data }: { data: { basis: Record<string, unknown> } }) => { stored = data.basis; return {} }),
    }, boardEdge: { upsert: vi.fn() } } as never
    // The ticket object the route holds is from before the receipt was written.
    await m.recordDoneShadow(db, { id: 't', title: 'Draw the village elder', brief: '', basis: pinned() }, {}, NOW)
    expect((stored.inheritance as { receipt?: unknown }).receipt).toEqual(receipt)
    expect(((stored.shadow as { contract: { done: unknown } }).contract.done)).toMatchObject({ pinned: true, wouldRefuse: false })
  })

  it('counts contract findings per lane, and a look about a character must name its contract', () => {
    const at = NOW.toISOString()
    const rows = [{ lane: 'claude', basis: { shadow: { contract: { claim: { at, move: 'claim', pinned: false, findings: ['x'], wouldRefuse: true },
      done: { at, move: 'done', pinned: true, findings: [], wouldRefuse: false } } } } }]
    expect(m.tallyShadow(rows, new Date(0))[0]).toMatchObject({ lane: 'claude', contract: 2, contractWouldRefuse: 1 })
    expect(m.lookContractFinding({ q: 'Do the sect village people read right?' })).toMatch(/names no design contract/)
    expect(m.lookContractFinding({ q: 'Do the sect village people read right?', contract: 'head-contract-001@5f2a9c1' })).toBeNull()
    expect(m.lookContractFinding({ q: 'Do the sect village people read right?', contract: 'head-contract-001' })).toMatch(/is not <contract_id>@<sha>/)
    expect(m.lookContractFinding({ q: 'Is the claim route fixed?' })).toBeNull()
    expect(m.contractGatesEnforced({})).toBe(false)
    expect(m.contractGatesEnforced({ CONTRACT_GATES: 'enforce' })).toBe(true)
  })
})
