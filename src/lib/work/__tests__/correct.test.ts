import { describe, expect, it, vi } from 'vitest'
import { correctTicket } from '../correct'

function fakeDb(ticket: Record<string, unknown>) {
  const update = vi.fn(async ({ data }: { where: { id: string }; data: Record<string, unknown> }) => {
    Object.assign(ticket, data)
    return ticket
  })
  const db = {
    workTicket: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => (ticket.id === where.id ? ticket : null)),
      update,
    },
  } as never
  return { db, update }
}

describe('correcting a done ticket', () => {
  it('refuses a ticket that is not done, and leaves its result where it was', async () => {
    for (const state of ['ready', 'claimed', 'held', 'failed']) {
      const { db, update } = fakeDb({ id: 't1', lane: 'council', state, result: 'the line it carries', basis: {} })
      const r = await correctTicket(db, 't1', 'the line the work carries now', 'council', new Date())
      expect(r).toMatchObject({ ok: false, status: 409 })
      expect(r.ok === false && r.error).toBe(`The ticket is ${state}, not done; correct rewrites the result of a done ticket`)
      expect(update).not.toHaveBeenCalled()
    }
  })

  it('keeps each line it replaces in basis.corrections, with who replaced it and when', async () => {
    const at = new Date('2026-12-04T14:00:00Z')
    const { db, update } = fakeDb({ id: 't1', lane: 'council', state: 'done', result: '14/14 at 1100x820', basis: { rows: ['r1'] } })
    const r = await correctTicket(db, 't1', '16/16 at 1100x820, 390x844 and the live origin', 'council', at)
    expect(r.ok).toBe(true)
    expect(update).toHaveBeenCalledTimes(1)
    const ticket = (r as { ok: true; ticket: Record<string, unknown> }).ticket
    expect(ticket.result).toBe('16/16 at 1100x820, 390x844 and the live origin')
    // The old line is kept beside whatever else the basis carried.
    expect(ticket.basis).toEqual({
      rows: ['r1'],
      corrections: [{ result: '14/14 at 1100x820', at: '2026-12-04T14:00:00.000Z', by: 'council' }],
    })

    // A second correction keeps the first corrected line too, so the store holds every line the ticket has carried.
    await correctTicket(db, 't1', '16/16, with Q16 named', 'owner', new Date('2026-12-04T15:00:00Z'))
    expect((ticket.basis as { corrections: unknown[] }).corrections).toEqual([
      { result: '14/14 at 1100x820', at: '2026-12-04T14:00:00.000Z', by: 'council' },
      { result: '16/16 at 1100x820, 390x844 and the live origin', at: '2026-12-04T15:00:00.000Z', by: 'owner' },
    ])
  })
})
