import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

/**
 * The size contract on real PostgreSQL (ticket cmyae6pgx09qy2jy8h8r0ae7x): 300 open tickets carrying 20 KB of history
 * each, 6 MB in all, more than the 5 MB that broke whats_next. The reader must answer all of them, with the fields
 * callers rank on, in a response that carries none of the history.
 */
describe.skipIf(process.env.BARS_PRIVATE_CHAT_DB_TEST !== '1')('bounded ticket reads on disposable PostgreSQL', () => {
  it('reads 6 MB of open tickets as well under 1 MB, every ticket kept', async () => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL ?? '').hostname)) throw new Error('Local database required')
    const { db } = await import('@/lib/db')
    const { readGoals, readOpenTickets } = await import('../ticket-read')
    const run = randomUUID()
    const history = 'x'.repeat(20_000)
    const data = Array.from({ length: 300 }, (_, i) => ({
      id: `${run}-${String(i).padStart(3, '0')}`, sourceKey: `test:${run}:${i}`, title: `Ticket ${i}`, brief: 'b', lanes: ['claude'], lane: 'claude',
      state: i % 2 ? 'held' : 'ready', createdAt: new Date(Date.UTC(2020, 0, 1, 0, 0, i)),
      basis: { hold: i % 2 ? { reason: `waits on bars #${i}` } : null, contract: { goal: 'g1', repo: 'johnair01/bars-engine' }, releases: [{ history }] },
    }))
    try {
      await db.workTicket.createMany({ data })
      const rows = (await readOpenTickets(db, { states: ['ready', 'held'], max: 2000 })).filter(r => r.id.startsWith(run))
      expect(rows.map(r => r.id)).toEqual(data.map(d => d.id))
      expect(rows[1]).toMatchObject({ state: 'held', holdReason: 'waits on bars #1', contract: { goal: 'g1', repo: 'johnair01/bars-engine' } })
      expect(Buffer.byteLength(JSON.stringify(rows))).toBeLessThan(1_000_000)
      const goals = await readGoals(db, data.map(d => d.id))
      expect(goals.size).toBe(300)
      // The other tools that walk every open ticket read the same way and answer on the same 6 MB.
      const { readLive } = await import('@/lib/studio/live')
      const live = (await readLive(new Date(0))).tickets.filter(t => t.id.startsWith(run))
      expect(live).toHaveLength(300)
      expect(Buffer.byteLength(JSON.stringify(live))).toBeLessThan(1_000_000)
      const { shadowCounts } = await import('../shadow')
      expect((await shadowCounts(db, 1)).lanes).toBeInstanceOf(Array)
      const { ringsRead } = await import('../rings')
      expect((await ringsRead(db)).rings).toBeInstanceOf(Array)
    } finally {
      await db.workTicket.deleteMany({ where: { sourceKey: { startsWith: `test:${run}:` } } })
    }
  })
})
