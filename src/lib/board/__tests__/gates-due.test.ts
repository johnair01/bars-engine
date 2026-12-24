import { describe, expect, it, vi } from 'vitest'
import { blockSnapshot } from '../bottlenecks-db'
import { gatePassed, gatesDue } from '../gates-due'

vi.mock('server-only', () => ({}))

const m2 = { status: 'candidate', body: JSON.stringify({ number: 2, gate: 'live replay', tickets: ['a'] }), links: [{ to: 'ticket:b', kind: 'cites' }] }
const states = (b: string) => new Map([['ticket:a', 'done'], ['ticket:b', b]])

describe('gatesDue', () => {
  it('lists a milestone once its last ticket finishes, names what is missing and leaves its status alone', () => {
    expect(gatesDue([['record:m2', m2]], states('claimed'), new Map())).toEqual([])
    const [due] = gatesDue([['record:m2', m2]], states('done'), new Map([['ticket:b', 'blocked']]))
    expect(due).toMatchObject({ node: 'record:m2', gate: 'live replay', tickets: ['ticket:a', 'ticket:b'],
      missing: ['ticket:b: its pull request has not merged', 'no recorded gate result with evidence'] })
    expect(m2.status).toBe('candidate')
  })

  it('takes only a pass that names evidence', () => {
    expect(gatePassed({ gateResult: { result: 'pass', evidence: [] } })).toBe(false)
    expect(gatePassed({ gateResult: { result: 'partial', evidence: ['x'] } })).toBe(false)
    expect(gatePassed({ gateResult: { result: 'pass', evidence: ['record:replay'] } })).toBe(true)
  })

  it('unblocks the next milestone once a passing gate is recorded', async () => {
    const snap = (doc: object) => blockSnapshot(['record:m2'], {
      boardEdge: { findMany: async ({ where }: { where: { kind: string } }) =>
        where.kind === 'blocks' ? [{ fromNode: 'record:m2', toNode: 'record:m3', source: 'body.depends' }] : [] },
      workTicket: { findMany: async () => [] },
      $queryRaw: async () => [{ doc_id: 'm2', data: doc }],
    } as never)
    expect((await snap(m2)).open('record:m2')).toBe(true)
    const passed = { ...m2, gateResult: { result: 'pass', evidence: ['record:replay'] } }
    expect((await snap(passed)).open('record:m2')).toBe(false)
    expect(gatesDue([['record:m2', passed]], states('done'), new Map())).toEqual([])
  })
})
