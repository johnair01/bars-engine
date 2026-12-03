/**
 * The one event this server publishes today: `council.ticket.ready`, and the isolated fixture that proves delivery
 * without dispatching work.
 *
 * The event id is derived from the ticket id, so the same ticket always announces the same event. The outbox's
 * (subscription, event id) uniqueness then makes a duplicate delivery harmless: a receiver that retries on a lost
 * response still sees one event to act on.
 */
import { createHash } from 'node:crypto'
import type { EventsDb } from './store'
import { queueDeliveries } from './store'
import { deliverPending, type DeliveryRun } from './deliver'
import { EVENT_TICKET_READY, EVENT_TICKET_DONE } from './policy'

/**
 * The fixture's lane is deliberately not one of `LANES` (src/lib/work/lanes.ts), so no claim endpoint can ever take
 * it and no worker can be woken by it. The row is a real `work_tickets` row that `list_tickets` reads, which is what
 * lets ChatGPT prove the second half of the loop: the event arrives, then the existing tool reads the ticket.
 */
export const FIXTURE_LANE = 'mcp-events-fixture'
export const FIXTURE_SOURCE_PREFIX = 'mcp-events-fixture:'

export type TicketLike = { id: string; lane: string; state: string; updatedAt?: Date }

export function ticketEventId(ticketId: string, name = EVENT_TICKET_READY): string {
  return `evt_${createHash('sha256').update(`${name}:${ticketId}`).digest('hex').slice(0, 32)}`
}

export function ticketReadyPayload(ticket: TicketLike) {
  return {
    eventId: ticketEventId(ticket.id),
    name: EVENT_TICKET_READY,
    timestamp: (ticket.updatedAt ?? new Date()).toISOString(),
    data: { ticketId: ticket.id, lane: ticket.lane, state: 'ready' },
    cursor: null,
  }
}

export function ticketDonePayload(ticket: TicketLike & { doneAt: Date; result: string | null }, completionKind: 'worker' | 'manual') {
  return {
    eventId: ticketEventId(ticket.id, EVENT_TICKET_DONE),
    name: EVENT_TICKET_DONE,
    timestamp: ticket.doneAt.toISOString(),
    data: { ticketId: ticket.id, lane: ticket.lane, state: 'done',
      receiptRef: 'work-ticket:' + ticket.id,
      verificationStatus: 'unverified', completionKind },
    cursor: null,
  }
}

/** Queue only, never deliver inside a transaction. Call from the committed-transition transaction. */
export async function enqueueTicketDone(db: EventsDb, ticket: TicketLike & { doneAt: Date | null; result: string | null }, completionKind: 'worker' | 'manual') {
  if (ticket.state !== 'done' || !ticket.doneAt || !ticket.result?.trim()) throw new Error('Completion requires durable result')
  const payload = ticketDonePayload({ ...ticket, doneAt: ticket.doneAt }, completionKind)
  return queueDeliveries(db, { eventId: payload.eventId, type: payload.name, payload, lanes: [ticket.lane], ticketId: ticket.id })
}

export type EmitResult = {
  eventId: string
  queued: number
  delivery: DeliveryRun | null
  error: string | null
}

/**
 * Queue the ticket's event and attempt delivery once, inline. The outbox keeps whatever did not land, and the
 * existing hourly tick retries it, so a slow receiver never blocks a save and a missed one is not lost.
 */
export async function emitTicketReady(db: EventsDb, ticket: TicketLike, opts: {
  now?: Date
  deliver?: boolean
  inlineBudgetMs?: number
} = {}): Promise<EmitResult> {
  const payload = ticketReadyPayload(ticket)
  let queued = 0
  try {
    queued = await queueDeliveries(db, {
      eventId: payload.eventId,
      type: payload.name,
      payload,
      lanes: [ticket.lane], ticketId: ticket.id,
    })
  } catch (e) {
    return { eventId: payload.eventId, queued: 0, delivery: null, error: e instanceof Error ? e.message : String(e) }
  }
  if (queued === 0 || opts.deliver === false) return { eventId: payload.eventId, queued, delivery: null, error: null }
  try {
    const budget = opts.inlineBudgetMs ?? 4_000
    const delivery = await Promise.race([
      deliverPending(db, { now: opts.now, eventId: payload.eventId, limit: queued }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), budget)),
    ])
    return { eventId: payload.eventId, queued, delivery, error: null }
  } catch (e) {
    return { eventId: payload.eventId, queued, delivery: null, error: e instanceof Error ? e.message : String(e) }
  }
}
