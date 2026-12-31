import { describe, expect, it } from 'vitest'
import { ID_CHUNK, PAGE, readGoals, readOpenTickets } from '../ticket-read'

type Sql = { strings: readonly string[]; values: unknown[] }
const text = (sql: Sql) => sql.strings.join('?')

/** A ticket whose history is far larger than anything the reader should carry. */
const ticket = (i: number) => ({ id: `t${String(i).padStart(4, '0')}`, title: `T${i}`, state: i % 2 ? 'held' : 'ready', lane: 'claude',
  result: null, createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, i)), holdReason: i % 2 ? `waits on bars #${i}` : null,
  contract: { goal: i % 3 ? 'g1' : null, repo: null } })

describe('readOpenTickets', () => {
  it('2026-12-30: reads in pages and never selects the history column', async () => {
    const all = Array.from({ length: 300 }, (_, i) => ticket(i))
    const calls: Sql[] = []
    const db = { $queryRaw: async (sql: Sql) => {
      calls.push(sql)
      const q = text(sql)
      // Every mention of basis is a JSON path, never the column itself.
      expect(q.match(/basis(?!\s*#>)/g)).toBeNull()
      const after = q.includes('(created_at, id) >') ? String(sql.values.at(-2)) : null
      const limit = Number(sql.values.at(-1))
      return all.filter(t => !after || t.id > after).slice(0, limit)
    } } as never
    const rows = await readOpenTickets(db, { states: ['ready', 'held'], max: 2000 })
    expect(rows).toHaveLength(300)
    expect(calls).toHaveLength(Math.ceil(300 / PAGE))
    expect(rows[1]).toMatchObject({ id: 't0001', holdReason: 'waits on bars #1', contract: { goal: 'g1' } })
  })

  it('stops at max', async () => {
    const all = Array.from({ length: 300 }, (_, i) => ticket(i))
    const db = { $queryRaw: async (sql: Sql) => all.slice(0, Number(sql.values.at(-1))) } as never
    expect(await readOpenTickets(db, { states: ['ready'], max: 50 })).toHaveLength(50)
  })
})

describe('readGoals', () => {
  it('reads goals by id in chunks and leaves out a ticket with none', async () => {
    const ids = Array.from({ length: ID_CHUNK + 3 }, (_, i) => `t${i}`)
    let calls = 0
    const db = { $queryRaw: async (sql: Sql) => { calls++; return (sql.values as string[]).map(id => ({ id, goal: id === 't1' ? null : 'g' })) } } as never
    const goals = await readGoals(db, [...ids, 't0'])
    expect(calls).toBe(2)
    expect(goals.has('t1')).toBe(false)
    expect(goals.get('t0')).toBe('g')
  })
})
