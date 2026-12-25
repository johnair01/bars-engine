import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('../../store', () => ({ latestDoc: async () => null }))
import { campaignNode, type Edges } from '../campaign-of'
import { lookView } from '../view'

// The fake ignores `kind`; every link here is the kind asked for.
const graph = (all: [string, string][]): Edges => async (w) => all.map(([fromNode, toNode]) => ({ fromNode, toNode }))
  .filter((e) => (!w.fromNode || w.fromNode.includes(e.fromNode)) && (!w.toNode || w.toNode.includes(e.toNode)))
const row = { closingRead: { ticket: 't1' } }

describe('the campaign a card inherits', () => {
  it('comes from the goal its ticket serves', async () => {
    expect(await campaignNode('r1', row, graph([['ticket:t1', 'goal:g'], ['record:x-campaign-001', 'goal:g'], ['record:cross-link-x-campaign-001', 'goal:g']])))
      .toBe('record:x-campaign-001')
  })
  it('takes the campaign that cites the ticket over a goal two campaigns serve', async () => {
    expect(await campaignNode('r1', row, graph([['record:a-campaign-001', 'ticket:t1'], ['ticket:t1', 'goal:g'], ['record:a-campaign-001', 'goal:g'], ['record:b-campaign-001', 'goal:g']])))
      .toBe('record:a-campaign-001')
  })
  it('is not guessed between two', async () => {
    expect(await campaignNode('r1', row, graph([['ticket:t1', 'goal:g'], ['record:a-campaign-001', 'goal:g'], ['record:b-campaign-001', 'goal:g']]))).toBe('')
  })
  it('offers seeding only to a card with none', () => {
    const ids = (r: object) => JSON.stringify(lookView('q', { kind: 'questions', q: 'q', options: [{ v: 'A', label: 'Yes' }], ...r } as never, null))
    expect(ids({})).toContain('seed-campaign')
    expect(ids({ campaign: 'The Living Binding' })).not.toContain('seed-campaign')
  })
})
