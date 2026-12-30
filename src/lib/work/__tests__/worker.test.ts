import { describe, expect, it } from 'vitest'
import { calledBy, madeOf, readWorkerCard, signatureFor, titled, workerHref, workerName } from '../worker'

const NOW = new Date('2026-12-26T20:00:00Z')

describe('a worker\'s name', () => {
  it('reads with capitals and drops extra space', () => {
    expect(workerName('  tiller ')).toEqual({ ok: true, name: 'Tiller' })
    expect(workerName('old  tiller')).toEqual({ ok: true, name: 'Old Tiller' })
    expect(titled('élan o\'dae')).toBe('Élan O\'dae')
    expect(workerHref('Old Tiller')).toBe('/board/workers/old%20tiller')
  })
  it('is neither a chat\'s name nor a lane\'s, and is never blank', () => {
    for (const bad of ['claude/npc-farm-run', 'chat-12', 'claude', 'Freebuff', 'claude-team', '', ' ', 'x', undefined, 7])
      expect(workerName(bad).ok, String(bad)).toBe(false)
  })
})

describe('what a move handed over', () => {
  it('keeps titled pages here and https links, and nothing a browser would run', () => {
    expect(madeOf({ made: [
      { title: 'Map', href: '/board/council' }, { title: 'PR', href: 'https://example.com/1' },
      { title: 'bad', href: 'javascript:alert(1)' }, { title: 'bad', href: '//evil.test' }, { title: 'bad', href: '/\\evil.test' },
      { title: '', href: '/x' }, null, 'x',
    ] })).toEqual([{ title: 'Map', href: '/board/council' }, { title: 'PR', href: 'https://example.com/1' }])
    for (const none of [null, undefined, 'x', [], {}, { made: 'x' }]) expect(madeOf(none)).toEqual([])
  })
})

describe('who signs a move', () => {
  const db = (claims: Record<string, unknown>[], evidence: unknown) => ({
    workLoopClaim: { findFirst: async ({ where }: any) => claims.find(c => c.ticketId === where.ticketId && c.playerId === where.playerId
      && c.status === where.status && (c.leaseUntil as Date) > where.leaseUntil.gt) ?? null },
    workLoopReceipt: { findFirst: async () => ({ evidence }) },
  }) as never
  const claim = { id: 'c1', ticketId: 't1', playerId: 'p1', lane: 'claude', status: 'active', leaseUntil: new Date(NOW.getTime() + 1) }
  const called = { worker: { id: 'p1', name: 'Tiller' }, summoner: 'Wendell' }

  it('is the worker holding the ticket, with his lane and who called him', async () => {
    expect(await signatureFor(db([claim], called), 't1', 'p1', NOW)).toEqual({ ...called, lane: 'claude', claimId: 'c1' })
  })
  it('is nobody once the claim lapses, for another player, or for a claim with no worker', async () => {
    expect(await signatureFor(db([{ ...claim, leaseUntil: NOW }], called), 't1', 'p1', NOW)).toBeNull()
    expect(await signatureFor(db([claim], called), 't1', 'p2', NOW)).toBeNull()
    expect(await signatureFor(db([claim], null), 't1', 'p1', NOW)).toBeNull()
    expect(calledBy({ worker: { id: 'p1' } })).toBeNull()
  })
})

describe('a worker\'s card', () => {
  it('is null for a name nobody has, and for an agent that never held a ticket', async () => {
    const db = (player: unknown) => ({ player: { findUnique: async () => player }, workLoopClaim: { findMany: async () => [] } }) as never
    expect(await readWorkerCard(db(null), 'Nobody')).toBeNull()
    expect(await readWorkerCard(db({ id: 'p1', name: 'claude/x' }), 'claude/x')).toBeNull()
  })
})
