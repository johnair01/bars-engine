import { describe, expect, it } from 'vitest'
import { awardCommonsSeed, readCommonsSeed, type CommonsSeedStore } from '@/lib/live/commons-first-adventure-seed'

function simulation() {
  const rows = new Map<string, Awaited<ReturnType<CommonsSeedStore['customBar']['create']>>>()
  const store: CommonsSeedStore = { customBar: {
    async findUnique({ where }) { return rows.get(where.id) ?? null },
    async create({ data }) { if (rows.has(data.id)) throw Error('duplicate'); rows.set(data.id, data); return data },
  } }
  return { store, rows }
}

describe('Seed Keeper award', () => {
  it('gives one private, source-marked seed to A and never lets B read it', async () => {
    const { store, rows } = simulation()
    const first = await awardCommonsSeed(store, 'a', 'A place to make things')
    expect(first.ok).toBe(true)
    const second = await awardCommonsSeed(store, 'a', 'A different answer')
    expect(second).toEqual(first)
    expect(rows.size).toBe(1)
    expect([...rows.values()][0]).toMatchObject({ creatorId: 'a', visibility: 'private', type: 'bar_seed', status: 'seed', reward: 0, questSource: 'commons-first-forging' })
    expect(await readCommonsSeed(store, 'a')).toEqual(first)
    expect(await readCommonsSeed(store, 'b')).toMatchObject({ ok: false, status: 404 })
  })
  it('refuses an empty quest response', async () => {
    expect(await awardCommonsSeed(simulation().store, 'a', '  ')).toMatchObject({ ok: false, status: 422 })
  })
})
