import { describe, expect, it } from 'vitest'
import { FIXTURE_LANE, ticketEventId, ticketReadyPayload, ticketDonePayload } from '../emit'

describe('the ticket-ready event', () => {
  const ticket = { id: 'cmx_fixture_1', lane: FIXTURE_LANE, state: 'ready', updatedAt: new Date('2026-12-03T19:00:00.000Z') }

  it('carries ids only, and says how to read the ticket', () => {
    const payload = ticketReadyPayload(ticket)
    expect(payload.name).toBe('council.ticket.ready')
    expect(payload.data).toEqual({ ticketId: 'cmx_fixture_1', lane: FIXTURE_LANE, state: 'ready' })
    expect(payload.timestamp).toBe(ticket.updatedAt.toISOString())
    expect(payload.cursor).toBeNull()
    expect(JSON.stringify(payload)).not.toMatch(/brief/i)
  })

  it('names a stable event id per ticket, so a duplicate delivery cannot be worked twice', () => {
    expect(ticketEventId('cmx_fixture_1')).toBe(ticketEventId('cmx_fixture_1'))
    expect(ticketEventId('cmx_fixture_1')).not.toBe(ticketEventId('cmx_fixture_2'))
    expect(ticketReadyPayload(ticket).eventId).toBe(ticketEventId('cmx_fixture_1'))
  })

  it('separates completion from verification and ready identity', () => {
    const done = ticketDonePayload({ ...ticket, state: 'done', doneAt: ticket.updatedAt, result: 'private result' }, 'worker')
    expect(done.name).toBe('council.ticket.done')
    expect(done.data).toEqual({ ticketId: ticket.id, lane: ticket.lane, state: 'done', receiptRef: 'work-ticket:' + ticket.id, verificationStatus: 'unverified', completionKind: 'worker' })
    expect(done.eventId).not.toBe(ticketReadyPayload(ticket).eventId)
    expect(JSON.stringify(done)).not.toContain('private result')
  })
})
