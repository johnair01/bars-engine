import { beforeEach, describe, expect, it } from 'vitest'
import { playReadStored, playSayStored } from '../store'

type Row = { playerId: string; game: string; digest: string; state: string }
const rows = new Map<string, Row>()
const key = (playerId: string, game: string) => JSON.stringify([playerId, game])
// Simulate the database's unique insert and conditional update semantics; the integration
// test with PostgreSQL must separately prove these against the migrated schema.
const db = { privateChatPlay: {
  async findUnique({ where: { playerId_game: { playerId, game } } }: { where: { playerId_game: Pick<Row,'playerId'|'game'> } }) {
    const r = rows.get(key(playerId, game)); return r ? { ...r } : null
  },
  async createMany({ data }: { data: Row[] }) {
    const r = data[0]; const k = key(r.playerId, r.game)
    if (rows.has(k)) return { count: 0 }
    rows.set(k, { ...r }); return { count: 1 }
  },
  async updateMany({ where, data }: { where: Omit<Row,'state'>; data: Pick<Row,'state'|'digest'> }) {
    const k = key(where.playerId, where.game); const r = rows.get(k)
    if (!r || r.digest !== where.digest) return { count: 0 }
    rows.set(k, { ...r, ...data }); return { count: 1 }
  },
}} as unknown as Parameters<typeof playReadStored>[0]

describe('private chat play persistence', () => {
  beforeEach(() => rows.clear())
  it('resumes for the same player and isolates the same game name for another player', async () => {
    const seed = await playReadStored(db, 'a', 'same')
    const plant = await playSayStored(db, 'a', 'same', 'plant', seed.digest)
    const answer = await playSayStored(db, 'a', 'same', 'q1: synthetic private desire', plant.digest)
    expect(answer.refused).toBeUndefined()
    expect((await playReadStored(db, 'a', 'same')).digest).toBe(answer.digest)
    expect((await playReadStored(db, 'b', 'same')).digest).toBe(seed.digest)
    const attempted = await playSayStored(db, 'b', 'same', 'q1: other', answer.digest)
    expect(attempted.refused).toBeTruthy()
    expect(rows.size).toBe(1)
    expect(rows.get(key('a','same'))?.state).toContain('synthetic private desire')
  })
  it('admits one initial plant and one mutation per digest, even racing', async () => {
    const seed = await playReadStored(db, 'a', 'same')
    const initial = await Promise.all([1,2].map(() => playSayStored(db, 'a','same','plant',seed.digest)))
    expect(initial.filter(x => !x.refused)).toHaveLength(1)
    const current = await playReadStored(db, 'a','same')
    const race = await Promise.all(['first','second'].map(x => playSayStored(db,'a','same','q1: '+x,current.digest)))
    expect(race.filter(x => !x.refused)).toHaveLength(1)
    expect(race.filter(x => x.refused)).toHaveLength(1)
    expect(JSON.parse(rows.get(key('a','same'))!.state).events).toHaveLength(2)
    expect((await playSayStored(db,'a','same','q1: replay',current.digest)).refused).toBeTruthy()
  })
  it('does not silently overwrite invalid persisted state', async () => {
    rows.set(key('a','same'), { playerId: 'a', game: 'same', digest: 'bad', state: '{}' })
    await expect(playReadStored(db,'a','same')).rejects.toThrow('integrity validation')
    expect(rows.get(key('a','same'))?.state).toBe('{}')
  })
})
