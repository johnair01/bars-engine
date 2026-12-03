import { describe, expect, it } from 'vitest'
import { FIXTURE_LANE, ticketEventId, ticketReadyPayload } from '../emit'

describe('the ticket-ready event', () => {
  const ticket = { id: 'cmx_fixture_1', lane: FIXTURE_LANE, state: 'ready', updatedAt: new Date('2026-12-03T19:00:00.000Z') }

  it('carries ids only, and says how to read the ticket', () => {
    const payload = ticketReadyPayload(ticket)
    expect(payload.type).toBe('council.ticket.ready')
    expect(payload.data).toEqual({ ticketId: 'cmx_fixture_1', lane: FIXTURE_LANE, state: 'ready' })
    expect(payload.readWith).toEqual(['list_tickets', 'read_rows'])
    expect(payload.fixture).toBe(true)
    expect(JSON.stringify(payload)).not.toMatch(/brief/i)
  })

  it('names a stable event id per ticket, so a duplicate delivery cannot be worked twice', () => {
    expect(ticketEventId('cmx_fixture_1')).toBe(ticketEventId('cmx_fixture_1'))
    expect(ticketEventId('cmx_fixture_1')).not.toBe(ticketEventId('cmx_fixture_2'))
    expect(ticketReadyPayload(ticket).eventId).toBe(ticketEventId('cmx_fixture_1'))
  })

  it('marks a real ticket as not a fixture', () => {
    expect(ticketReadyPayload({ id: 'x', lane: 'calrunian', state: 'ready' }).fixture).toBe(false)
  })
})
