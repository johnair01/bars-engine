/**
 * Publishing to a live page requires a ticket.
 *
 * Wendell, 2026-12-26 (ticket cmy3r4ept0t249o99mx33q8jn): "Yes publishing to a live page should require a ticket".
 * The week before, 215 canonical live files were published under about 40 names, and two of the names carried a ticket.
 *
 * Which writers are locked:
 *   put_live_files, instantiate_environment   a canonical path needs an open ticket (ready or claimed)
 *   <game>/candidate/                         free: that is where work is tried
 *   revert_live_file, remove_live_file        free, for emergencies: they bring back or take down, never add new work
 *   the Worldsmith page, the asset registry   free: only the signed-in owner publishes there, and the registry is a
 *                                             catalogue file no player opens
 * The free list is a design choice, not part of the ruling.
 */
import { isCandidatePath } from '@/lib/work/inheritance-gate'

export type TicketLookup = (id: string) => Promise<{ id: string; state: string } | null>
export type LockResult = { ok: true; ticket?: string } | { ok: false; error: string }

const OPEN = new Set(['ready', 'claimed'])
const HOW = 'Find the ticket with list_tickets or post one with post_ticket, claim it with work_begin, then send this call again with '
  + '`ticket: "<its id>"`. To try something first, publish under <game>/candidate/, which needs no ticket.'

/** Null-safe on input: `ticket` is whatever the caller sent. A `ticket:` prefix is accepted. */
export async function ticketLock(tool: string, paths: string[], ticket: unknown, find: TicketLookup): Promise<LockResult> {
  const live = paths.filter((p) => p && !isCandidatePath(p))
  const id = typeof ticket === 'string' ? ticket.trim().replace(/^ticket:/, '') : ''
  if (!live.length && !id) return { ok: true }
  const no = (why: string): LockResult => ({ ok: false, error: `${tool} refused, nothing was published: ${why} ${HOW}` })
  if (!id) return no(`${live[0]}${live.length > 1 ? ` and ${live.length - 1} more` : ''} is a live page, and publishing to one needs an open ticket.`)
  const t = await find(id)
  if (!t) return no(`there is no ticket ${id}.`)
  if (live.length && !OPEN.has(t.state)) return no(`ticket ${id} is ${t.state}, and only a ready or claimed ticket can publish.`)
  return { ok: true, ticket: t.id }
}
