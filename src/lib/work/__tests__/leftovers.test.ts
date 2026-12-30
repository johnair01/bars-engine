import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { parseLeftovers, withLeftovers } from '../leftovers'
import { postChatTicket } from '../chat-ticket'

const db = {
  workTicket: { findUnique: async ({ where }: { where: { id: string } }) =>
    where.id === 'src' ? { id: 'src', basis: { contract: { goal: 'g1', repo: 'o/r' } } } : where.id === 'nogoal' ? { id: 'nogoal', basis: {} } : where.id === 'other' ? { id: 'other' } : null },
  lensGoal: { findMany: async () => [] },
  boardDocHead: { findFirst: async ({ where }: { where: { docId: string } }) => (where.docId === 'q1' ? { docId: 'q1' } : null) },
} as never

describe('a close accounts for what is left over', () => {
  it('refuses a close that says nothing, or names what is not there', async () => {
    for (const bad of [undefined, [], [{}], [{ ticket: 'missing' }], [{ question: 'nope' }], [{ none: 'no' }], [{ ticket: 'src' }],
      [{ none: 'everything is done and live' }, { ticket: 'other' }]])
      expect(await parseLeftovers(db, 'src', bad)).toHaveProperty('error')
  })

  it('takes a filed ticket, a board question, or a reasoned none', async () => {
    expect(await parseLeftovers(db, 'src', [{ ticket: 'other' }, { question: 'q1' }])).toEqual({ line: 'Left over: ticket:other, row:q1' })
    expect(await parseLeftovers(db, 'src', [{ none: 'merged and checked live' }])).toEqual({ line: 'Left over: none (merged and checked live)' })
  })

  it('keeps the line whole when the result is long', () => {
    const out = withLeftovers('x'.repeat(3000), 'Left over: ticket:a', 100)
    expect(out).toHaveLength(100)
    expect(out.endsWith('\nLeft over: ticket:a')).toBe(true)
  })
})

describe('found work is filed without his words', () => {
  const base = { title: 't', brief: 'b', by: 'w', done: 'a test passes' }
  const error = async (args: object) => { const r = await postChatTicket(db, args as never); return r.ok ? '' : r.error }

  it('refuses a ticket with neither a ruling nor a source ticket', async () => {
    expect(await error(base)).toContain('neither is refused')
    expect(await error({ ...base, from: 'missing' })).toContain('not in the store')
  })

  it('keeps the source repo, checks a goal of its own, and never picks a lane', async () => {
    expect(await error({ ...base, from: 'src', goal: 'g2' })).toContain('g2 is unresolved')
    expect(await error({ ...base, from: 'src', repo: 'x/y' })).toContain('keeps its source\'s repo')
    expect(await error({ ...base, from: 'src', lanes: ['calrunian'] })).toContain('takes no lanes')
    expect(await error({ ...base, from: 'nogoal' })).toContain('names no goal')
  })
})
