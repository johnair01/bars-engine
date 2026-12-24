import { describe, expect, it } from 'vitest'
import { closingOf, refuseOpenBlocks } from '../closing'

const db = (targets: string[]) => ({ boardEdge: { findMany: async () => targets.map(toNode => ({ toNode })) } }) as never
const write = (link: object) => [{ collection: 'records', docId: 'b', data: { links: [{ to: 'record:m3', kind: 'blocks', ...link }] } }]

describe('a blocker says how it closes', () => {
  it('refuses a new blocks link without a condition, with a reason', async () => {
    expect(await refuseOpenBlocks(db([]), write({}))).toContain('a new blocks link to record:m3 says how it closes')
    expect(await refuseOpenBlocks(db([]), write({ closes: 'x' }))).not.toBeNull()
    expect(await refuseOpenBlocks(db([]), write({ closedBy: 'none-yet' }))).not.toBeNull()
  })

  it('takes a ticket or none-yet, and leaves links already stored alone', async () => {
    expect(await refuseOpenBlocks(db([]), write({ closes: 'x', closedBy: 'none-yet' }))).toBeNull()
    expect(await refuseOpenBlocks(db([]), write({ closes: 'x', closedBy: 'ticket:abc' }))).toBeNull()
    expect(await refuseOpenBlocks(db(['record:m3']), write({}))).toBeNull()
  })

  it('answers the condition for a blocker', () => {
    expect(closingOf(write({ closes: 'x', closedBy: 'ticket:abc', proposed: true })[0].data)).toEqual(
      [{ to: 'record:m3', closes: 'x', closedBy: 'ticket:abc', proposed: true }])
  })
})
