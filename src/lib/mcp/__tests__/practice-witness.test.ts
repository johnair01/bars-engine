import { describe, expect, it, vi } from 'vitest'

/**
 * The practice witness ties the claim's move to the move record its worker logged (ticket cmy23g2tg0qtc9o99q9cgmjzn,
 * Clean Up 2026-12-27: next_move read a witness that nothing wrote, so every live round read unbound).
 */
vi.mock('server-only', () => ({}))
const loop = vi.hoisted(() => ({ advance: vi.fn() }))
vi.mock('@/lib/work/loop', async (orig) => ({ ...(await orig<object>()), advanceLoopWork: loop.advance }))

import { callLoopMcpTool, practiceWitnessFor, withPracticeWitness, type SignedSave } from '@/lib/mcp/loop-tools'
import { projectWorkFrame, ledgerEntry, type LedgerWitness } from '@/lib/board/move-log'
import { MOVE_RULES_VERSION } from '@/lib/board/move-rules'

const T = 'cmxwitnessticket'
const save = (n: number, move: string, claimId: string | null, frame = 'bar:b1', ticket = T): SignedSave => ({
  docId: `move-${T}-${move.toLowerCase()}-2026-12-27-${n}`, saveId: `save-${n}`,
  data: { provenance: { rules: MOVE_RULES_VERSION, ticket, record: { move, frame }, ...(claimId ? { claimId } : {}) } },
})

describe('practiceWitnessFor', () => {
  it('names the newest record of the same move that this claim signed', () => {
    const saves = [save(1, 'wakeUp', 'c1'), save(2, 'wakeUp', 'c1'), save(3, 'wakeUp', 'c2'), save(4, 'openUp', 'c1')]
    expect(practiceWitnessFor(T, 'c1', 'wakeUp', saves)).toEqual({
      version: 1, policy: 'practice', intent: 'same-move', ticket: T, frame: 'bar:b1', docId: saves[1].docId, saveId: 'save-2' })
  })
  it('gives none for an unsigned record, another claim, another move or another ticket', () => {
    expect(practiceWitnessFor(T, 'c1', 'wakeUp', [save(1, 'wakeUp', null)])).toBeNull()
    expect(practiceWitnessFor(T, 'c1', 'wakeUp', [save(1, 'wakeUp', 'c2')])).toBeNull()
    expect(practiceWitnessFor(T, 'c1', 'cleanUp', [save(1, 'wakeUp', 'c1')])).toBeNull()
    expect(practiceWitnessFor(T, 'c1', 'wakeUp', [save(1, 'wakeUp', 'c1', 'bar:b1', 'other')])).toBeNull()
  })
  it('drops a witness the client sent and keeps the rest of its evidence', () => {
    const forged = { version: 1, policy: 'practice', intent: 'same-move', ticket: T, frame: 'root', docId: 'x', saveId: 'y' }
    expect(withPracticeWitness({ made: [], practiceWitness: forged }, null)).toEqual({ made: [] })
    expect(withPracticeWitness(undefined, null)).toBeUndefined()
  })
})

describe('next_move reads the witness the server wrote', () => {
  it('matches the claim to its logged move, and still grants nothing', () => {
    const s = save(7, 'wakeUp', 'c1')
    const witness = practiceWitnessFor(T, 'c1', 'wakeUp', [s])!
    const ledger: LedgerWitness[] = [{ docId: s.docId, saveId: s.saveId, record: ledgerEntry(s.data)! }]
    const evidence = { next: 'openUp', practiceWitness: witness }
    const frame = projectWorkFrame(T, 'bar:b1', ledger,
      { id: 'r1', ticketId: T, claimId: 'c1', sessionId: 's1', moveId: 'm1', kind: 'move', tool: 'work_advance', evidence },
      { id: 'm1', ticketId: T, claimId: 'c1', move: 'wakeUp', status: 'done', evidence },
      { id: 'c1', ticketId: T, sessionId: 's1' })
    expect(frame).toMatchObject({ status: 'matched', reason: 'same_explicit_witness', authority: 'none', completedMove: 'wakeUp', nativeNextAtReceipt: 'openUp' })
  })
})

describe('work_advance writes the server witness', () => {
  it('reads the open move, finds the signed record and hands only that witness to the advance', async () => {
    const s = save(9, 'growUp', 'c9')
    const db = {
      workLoopMove: { findFirst: async () => ({ ticketId: T, move: 'growUp' }) },
      boardDocHead: { findMany: async () => [{ docId: s.docId, saveId: s.saveId }] },
      boardSave: { findMany: async () => [{ id: s.saveId, data: s.data }] },
      workLoopClaim: { findUnique: async () => null },
    }
    loop.advance.mockResolvedValue({ ok: false, status: 409, code: 'stop-here', error: 'captured' })
    const forged = { version: 1, policy: 'practice', intent: 'same-move', ticket: T, frame: 'root', docId: 'x', saveId: 'y' }
    await callLoopMcpTool('work_advance', { sessionKey: 'k', claimId: 'c9', fencingToken: 1, summary: 'built',
      evidence: { made: [{ title: 'PR', href: 'https://example.com/pr' }], practiceWitness: forged } }, { via: 'council-token' } as never, db as never)
    expect(loop.advance.mock.calls[0][1].evidence).toEqual({ made: [{ title: 'PR', href: 'https://example.com/pr' }],
      practiceWitness: { version: 1, policy: 'practice', intent: 'same-move', ticket: T, frame: 'bar:b1', docId: s.docId, saveId: s.saveId } })
  })
})
