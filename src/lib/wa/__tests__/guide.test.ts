import { describe, expect, it } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { captureBar, guideState, plantBar, readMove, takeQuest, tendBar } from '../guide'

type Row = { id: string; creatorId: string; description: string; inputs: string; seedMetabolization: string | null; status: string; createdAt: Date }

/** In-memory customBar that honours the few filters the guide uses. */
function fakeDb() {
  const rows: Row[] = []
  let n = 0
  const contains = (r: Row, w: Record<string, any>) =>
    (!w.inputs?.contains || r.inputs.includes(w.inputs.contains)) &&
    (!w.AND?.inputs?.contains || r.inputs.includes(w.AND.inputs.contains)) &&
    (!w.creatorId || r.creatorId === w.creatorId) && (!w.id || r.id === w.id) &&
    (!w.status || r.status === w.status) && (!w.createdAt?.gte || r.createdAt >= w.createdAt.gte)
  return {
    rows,
    customBar: {
      create: async ({ data }: any) => { const r = { id: `b${++n}`, creatorId: data.creatorId, description: data.description, inputs: data.inputs, seedMetabolization: data.seedMetabolization, status: 'active', createdAt: new Date() }; rows.push(r); return { id: r.id } },
      findMany: async ({ where }: any) => rows.filter((r) => contains(r, where)),
      findFirst: async ({ where }: any) => rows.find((r) => contains(r, where)) ?? null,
      count: async ({ where }: any) => rows.filter((r) => contains(r, where)).length,
      update: async ({ where, data }: any) => { Object.assign(rows.find((r) => r.id === where.id)!, data) },
    },
  } as unknown as PrismaClient & { rows: Row[] }
}

describe('guide move reading', () => {
  it('picks the move from the words and defaults to Wake Up', () => {
    expect(readMove('I keep avoiding telling people')).toBe('clean')
    expect(readMove('I do not know how to price it')).toBe('grow')
    expect(readMove('I am ready to ship the page')).toBe('show')
    expect(readMove('a heavy week')).toBe('wake')
  })
})

describe('guide on real BARs', () => {
  it('captures a private BAR and puts it in the hand', async () => {
    const db = fakeDb()
    const r = await captureBar(db, 'p1', '  I keep avoiding the launch  ')
    expect(r.ok && r.move).toBe('clean')
    const st = await guideState(db, 'p1')
    expect(st.bars).toHaveLength(1)
    expect(st.bars[0].place).toBe('hand')
  })
  it('refuses an empty capture', async () => {
    expect((await captureBar(fakeDb(), 'p1', '   ')).ok).toBe(false)
  })
  it('plants only the caller\'s own BAR that is still in the hand, at no cost', async () => {
    const db = fakeDb()
    const a = await captureBar(db, 'p1', 'one') as any
    expect((await plantBar(db, 'p2', a.barId, 'hours')).ok).toBe(false) // someone else's BAR
    expect((await plantBar(db, 'p1', 'nope', 'hours')).ok).toBe(false) // not a BAR at all
    expect((await plantBar(db, 'p1', a.barId, 'hours')).ok).toBe(true)
    expect((await plantBar(db, 'p1', a.barId, 'hours')).ok).toBe(false) // already planted
    expect(db.rows[0].seedMetabolization).toContain('shared_or_acted')
  })
  it('refuses a plant with no goal or an unknown goal, and tags the BAR with the chosen one', async () => {
    const db = fakeDb()
    const a = (await captureBar(db, 'p1', 'one')) as any
    expect((await plantBar(db, 'p1', a.barId)).ok).toBe(false)
    expect((await plantBar(db, 'p1', a.barId, 'nonsense')).ok).toBe(false)
    expect((await plantBar(db, 'p1', a.barId, 'books')).ok).toBe(true)
    expect(db.rows[0]).toMatchObject({ campaignRef: 'patreon', campaignGoal: 'books' })
    const st = await guideState(db, 'p1')
    expect(st.campaign.goals.find((g) => g.key === 'books')!.planted).toBe(1)
    expect(st.bars[0].goal).toBe('books')
  })
  it('plants the quest BAR from the hand', async () => {
    const db = fakeDb()
    const a = (await captureBar(db, 'p1', 'I keep avoiding it')) as any
    const q = (await takeQuest(db, 'p1', a.barId)) as any
    expect((await plantBar(db, 'p1', q.barId, 'tour')).ok).toBe(true)
  })
  it('limits the plots to three', async () => {
    const db = fakeDb()
    for (let i = 0; i < 3; i++) await plantBar(db, 'p1', ((await captureBar(db, 'p1', 'x' + i)) as any).barId, 'hours')
    const fourth = (await captureBar(db, 'p1', 'x4')) as any
    expect((await plantBar(db, 'p1', fourth.barId, 'hours')).ok).toBe(false)
  })
  it('tends once a day and the campaign count follows', async () => {
    const db = fakeDb()
    const a = (await captureBar(db, 'p1', 'one')) as any
    await plantBar(db, 'p1', a.barId, 'hours')
    expect((await tendBar(db, 'p1', a.barId)).ok).toBe(true)
    expect((await tendBar(db, 'p1', a.barId)).ok).toBe(false) // same day
    const st = await guideState(db, 'p1')
    expect(st.campaign.mine).toBe(2)
    expect(st.campaign.total).toBe(2)
  })
  it('opens the Chapter 1 link only after a BAR has bloomed', async () => {
    const db = fakeDb()
    const a = (await captureBar(db, 'p1', 'one')) as any
    await plantBar(db, 'p1', a.barId, 'hours')
    expect((await guideState(db, 'p1')).chapter1Url).toBeNull()
    const row = db.rows[0]; const m = JSON.parse(row.inputs); m.stage = 3; row.inputs = JSON.stringify(m)
    expect((await guideState(db, 'p1')).chapter1Url).toContain('ch1-route')
  })
  it('gives one quest a day and the quest BAR enters the hand', async () => {
    const db = fakeDb()
    const a = (await captureBar(db, 'p1', 'I keep avoiding it')) as any
    const q = await takeQuest(db, 'p1', a.barId)
    expect(q.ok).toBe(true)
    expect((await guideState(db, 'p1')).bars.filter((b) => b.kind === 'quest' && b.place === 'hand')).toHaveLength(1)
    expect((await takeQuest(db, 'p1', a.barId)).ok).toBe(false)
  })
  it('a guest sees the campaign count and no BARs', async () => {
    const db = fakeDb()
    await captureBar(db, 'p1', 'one')
    const st = await guideState(db, null)
    expect(st.authenticated).toBe(false)
    expect(st.bars).toEqual([])
  })
})
