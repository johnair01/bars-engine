import { describe, expect, it } from 'vitest'
import { scorePublicBars, type Bar, type Coin, type Reads } from '../public-bars'

const bar = (id: string, creatorId: string, extra: Partial<Bar> & { visibility?: string } = {}) =>
  ({ id, title: id, creatorId, parentId: null, sourceBarId: null, forkedFromId: null, collapsedFromQuestId: null, strandMetadata: null, visibility: 'public', ...extra })

function reads(bars: ReturnType<typeof bar>[], coins: Coin[]) {
  const seen: string[] = []
  const db: Reads = {
    customBar: {
      async findMany({ where }) {
        const rows = bars.filter((b) => b.visibility === where.visibility)
        seen.push(...rows.map((b) => b.id))
        return rows
      },
    },
    vibulon: { async findMany() { return coins } },
  }
  return { db, seen }
}

const coin = (extra: Partial<Coin>): Coin => ({ originSource: 'custom_bar', originId: 'x', ownerId: 'bo', energy: null, stakedOnBarId: null, ...extra })

describe('public BAR scorer (m6-cred-signal-1, answer C)', () => {
  it('never reads a BAR that is not public', async () => {
    const { db, seen } = reads([bar('a', 'ann'), bar('secret', 'bo', { visibility: 'private', parentId: 'a' })], [])
    expect(await scorePublicBars(db)).toEqual({ read: 1, outcomes: [] })
    expect(seen).toEqual(['a'])
  })

  it('counts someone else building on or charging a BAR', async () => {
    const { db } = reads(
      [bar('a', 'ann'), bar('b', 'bo', { parentId: 'a' }), bar('c', 'ann')],
      [coin({ originId: 'x', stakedOnBarId: 'c' })],
    )
    const { outcomes } = await scorePublicBars(db)
    expect(outcomes).toEqual([
      { barId: 'a', title: 'a', builtOnBy: ['bo'], chargedBy: [] },
      { barId: 'c', title: 'c', builtOnBy: [], chargedBy: ['bo'] },
    ])
  })

  it("counts the owner's charge and building on an agent-made BAR filed under his account, and no agent's", async () => {
    const byAgent = (id: string) => JSON.stringify({ provenance: { agentPlayerId: id } })
    const { db } = reads(
      [
        bar('made', 'wendell', { strandMetadata: byAgent('claude') }),
        bar('his', 'wendell', { parentId: 'made' }),
        bar('other', 'wendell', { strandMetadata: byAgent('claude') }),
        bar('agentChild', 'wendell', { parentId: 'other', strandMetadata: byAgent('zo') }),
      ],
      [coin({ originId: 'made', ownerId: 'wendell', energy: { move: 'showUp', feel: 'delight' } })],
    )
    expect((await scorePublicBars(db)).outcomes).toEqual([{ barId: 'made', title: 'made', builtOnBy: ['wendell'], chargedBy: ['wendell'] }])
  })

  it('counts nothing an author does with their own BAR, or an uncharged coin', async () => {
    const { db } = reads(
      [bar('a', 'ann'), bar('b', 'ann', { sourceBarId: 'a' })],
      [coin({ originId: 'a', ownerId: 'ann', energy: { move: 'wake', feel: 'x' } }), coin({ originId: 'a' })],
    )
    expect((await scorePublicBars(db)).outcomes).toEqual([])
  })
})
