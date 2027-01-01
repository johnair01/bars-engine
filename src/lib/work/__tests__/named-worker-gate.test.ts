import { describe, expect, it } from 'vitest'
import { fittingWorkers, signatureByName, UNSIGNED_MOVE, workerRequired } from '../worker'

// The named-worker gate (ticket cmyddb26s06px34gpnka1xqbk, record named-worker-gate-ouroboros-openup-001).
const NOW = new Date('2027-01-01T20:00:00Z')

describe('the workers whose past work fits a ticket', () => {
  const db = (claims: { playerId: string; ticketId: string }[], players: { id: string; name: string }[], goals: Record<string, string>) => ({
    workLoopClaim: { findMany: async () => claims },
    player: { findMany: async ({ where }: any) => players.filter(p => where.id.in.includes(p.id)) },
    workTicket: { findMany: async ({ where }: any) => where.id.in.map((id: string) => ({ id, basis: { contract: { goal: goals[id] } } })) },
  }) as never

  it('puts who held this ticket first, then who worked its goal, then the last called', async () => {
    const claims = [
      { playerId: 'p-gardener', ticketId: 't-other' },
      { playerId: 'p-tiller', ticketId: 't-goal' },
      { playerId: 'p-surveyor', ticketId: 't1' },
      { playerId: 'p-tiller', ticketId: 't-goal-2' },
    ]
    const players = [{ id: 'p-surveyor', name: 'surveyor' }, { id: 'p-tiller', name: 'tiller' }, { id: 'p-gardener', name: 'gardener' }]
    const goals = { t1: 'g1', 't-goal': 'g1', 't-goal-2': 'g1', 't-other': 'g2' }
    expect(await fittingWorkers(db(claims, players, goals), 't1')).toEqual([
      { name: 'Surveyor', visits: 1, why: 'this ticket' },
      { name: 'Tiller', visits: 2, why: 'same goal' },
      { name: 'Gardener', visits: 1, why: 'called lately' },
    ])
  })

  it('leaves out players that are not agents, and is empty when nobody has been called', async () => {
    const claims = [{ playerId: 'p-person', ticketId: 't1' }]
    expect(await fittingWorkers(db(claims, [], { t1: 'g1' }), 't1')).toEqual([])
    expect(await fittingWorkers(db([], [], {}), 't1')).toEqual([])
  })
})

describe('what an unnamed claim is told', () => {
  it('lists who fits and says how to call him or name a new one', () => {
    const said = workerRequired([{ name: 'Surveyor', visits: 6, why: 'this ticket' }])
    expect(said).toContain('Surveyor (this ticket, 6 visits)')
    expect(said).toContain('worker: "<his name>"')
    expect(said).toContain('If none fits, give a new worker a name')
    expect(workerRequired([])).toContain('none yet')
  })
  it('tells an unsigned move how to get signed', () => {
    expect(UNSIGNED_MOVE).toContain('work_begin')
    expect(UNSIGNED_MOVE).toContain('workSession')
  })
})

describe('a move signed by name', () => {
  const claim = { id: 'c1', ticketId: 't1', playerId: 'p1', lane: 'claude', status: 'active', leaseUntil: new Date(NOW.getTime() + 60_000) }
  const called = { worker: { id: 'p1', name: 'Surveyor' }, summoner: 'Wendell' }
  const db = (players: Record<string, string>) => ({
    player: { findUnique: async ({ where }: any) => players[where.contactType_contactValue.contactValue] ? { id: players[where.contactType_contactValue.contactValue] } : null },
    workLoopClaim: { findFirst: async ({ where }: any) => (where.ticketId === claim.ticketId && where.playerId === claim.playerId ? claim : null) },
    workLoopReceipt: { findFirst: async () => ({ evidence: called }) },
  }) as never

  it('finds the worker from his name when no player id came with the move', async () => {
    expect(await signatureByName(db({ surveyor: 'p1' }), 't1', 'Surveyor', undefined, NOW)).toEqual({ ...called, lane: 'claude', claimId: 'c1' })
  })
  it('is nobody for a chat name, an unknown name, no name, or a worker not holding this ticket', async () => {
    const d = db({ surveyor: 'p1', 'claude/wardrobe-physika-wake': 'p-chat' })
    expect(await signatureByName(d, 't1', 'claude/wardrobe-physika-wake', undefined, NOW)).toBeNull()
    expect(await signatureByName(d, 't1', 'Nobody', undefined, NOW)).toBeNull()
    expect(await signatureByName(d, 't1', undefined, undefined, NOW)).toBeNull()
    expect(await signatureByName(d, 't2', 'Surveyor', undefined, NOW)).toBeNull()
  })
})
