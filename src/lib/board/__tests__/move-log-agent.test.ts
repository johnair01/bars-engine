import { describe, expect, it } from 'vitest'
import { buildMoveLog } from '../move-log'

// NPG-2: an agent signs the move record with its own player id; a move with no agent has none.
describe('move log agent player id (NPG-2)', () => {
  it('writes provenance.agentPlayerId when the agent player id is given', () => {
    const r = buildMoveLog({ ticket: 'cmxagentticket', move: 'wakeUp', result: 'Did the work.', agent: 'FreeBuff',
      agentPlayerId: 'agent-player-1', cites: ['cmxagentticket'], at: '2026-12-24T00:00:00.000Z' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect((r.data.provenance as Record<string, unknown>).agentPlayerId).toBe('agent-player-1')
    expect((r.data.provenance as Record<string, unknown>).agent).toBe('freebuff')
  })

  it('writes no agentPlayerId when none is given', () => {
    const r = buildMoveLog({ ticket: 'cmxagentticket', move: 'wakeUp', result: 'Did the work.', cites: ['cmxagentticket'], at: '2026-12-24T00:00:00.000Z' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect((r.data.provenance as Record<string, unknown>).agentPlayerId).toBeUndefined()
  })

  it('carries the agent player id from the route side channel and strips the side key', () => {
    const r = buildMoveLog({ ticket: 'cmxagentticket', move: 'wakeUp', result: 'Did the work.', agent: 'freebuff',
      pendingAward: { _agentPlayerId: 'agent-player-2' }, cites: ['cmxagentticket'], at: '2026-12-24T00:00:00.000Z' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect((r.data.provenance as Record<string, unknown>).agentPlayerId).toBe('agent-player-2')
    expect((r.data.provenance as Record<string, unknown>).pendingAward).toBeUndefined()
  })
})
