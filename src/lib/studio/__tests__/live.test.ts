import { describe, expect, it } from 'vitest'
import { placedOf, runOf, stepsOf, type Save, type Ticket } from '../live'
import { seedsOf } from '../fleet'

const since = new Date('2026-10-20T00:00:00Z')
const save = (collection: string, docId: string, data: Record<string, unknown>): Save =>
  ({ collection, docId, data, receivedAt: new Date('2026-10-25T01:00:00Z') })
const ticket = (id: string, sourceKey: string, state: string, more: Partial<Ticket> = {}): Ticket =>
  ({ id, sourceKey, state, title: `work ${id}`, createdAt: new Date('2026-10-25T02:00:00Z'), doneAt: null, basis: {}, ...more })

describe("the Studio's read of the store", () => {
  it('makes a record of each answer, step move and placement', () => {
    const saves = [
      save('questions', 'q', { choice: 'A', savedAt: '2026-10-25T03:00:00Z' }),
      save('positions', 'p', { status: 'overrule' }),
      save('positions', 'later', { deferred: true, steer: 'not now' }),
      save('steps', 's', { done: true, doneAt: '2026-10-25T04:00:00Z', do: 'Look' }),
      save('steps', 'old', { done: true, doneAt: '2026-09-01T00:00:00Z' }),
      save('stores', 'run~x', { to: 'shelf', savedAt: '2026-10-25T05:00:00Z' }),
    ]
    const { pulls, builds } = runOf(saves, [], since)
    expect(pulls.flatMap(p => Object.keys(p.answers))).toEqual(['p', 'q'])
    expect(pulls.flatMap(p => p.steps.map(s => `${s.id} ${s.what}`))).toEqual(['s ticked', 'run~x stores'])
    expect(seedsOf(pulls, builds).run).toEqual(['close', 'falsify', 'plan', 'verify'])
    expect(Object.keys(stepsOf(saves))).toEqual(['s', 'old'])
    expect(placedOf(saves)['run~x'].to).toBe('shelf')
  })

  it('takes owed work and landed work from the tickets his answers filed', () => {
    const { pulls, builds } = runOf([], [
      ticket('open', 'council/questions/q@A', 'ready'),
      ticket('done', 'council/steps/s@grow:1', 'done', { doneAt: new Date('2026-10-25T06:00:00Z') }),
      ticket('chat', 'chat/abc', 'ready'),
      ticket('reply', 'council/chat/q--1', 'ready'),
      ticket('carry', 'chat/def', 'claimed', { basis: { carried: [{ key: 'council/questions/c@B', at: '2026-10-25T07:00:00Z' }] } }),
    ], since)
    expect(pulls.flatMap(p => p.needs_work)).toEqual(['questions/q: work open', 'questions/c: work carry'])
    expect(builds).toEqual(['2026-10-25T06:00:00.000Z'])
  })
})
