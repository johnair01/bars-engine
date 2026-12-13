/**
 * A Show Up BAR that publishes a game files its own build ticket at once (Wendell, 2026-12-12, look
 * btr001-rain-bell-trace-look-1, answer B "Also close the waiting gap"). The Rain bell trace found the BAR live at
 * 20:58 and its first ticket 18 hours later; the wait was nobody filing. The put that names the record
 * (`by` = `<lane>:<record id>`) is the moment the BAR publishes, so the ticket is filed there. One ticket per record:
 * the source key is the record id, so a second put, a backfill or a retry files nothing new.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { pushTicket } from './queue'

type Db = PrismaClient | Prisma.TransactionClient

/** A record is a Show Up BAR when its id ends `-show` (the move's suffix on a quest's four BARs) or it says so itself. */
export function isShowUpBar(recordId: string, record: unknown): boolean {
  if (/-show$/i.test(recordId)) return true
  const r = (record ?? {}) as Record<string, unknown>
  return [r.move, r.moveName, r.stage].some(v => typeof v === 'string' && /^show[\s_-]?up$/i.test(v.trim()))
}

export function showUpTicketKey(recordId: string): string { return `show-up:${recordId}` }

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** File the build ticket for a published Show Up BAR. Returns the ticket id when one was made, null when none was due. */
export async function fileShowUpTicket(db: Db, recordId: string, record: unknown, game: string, at = new Date()):
  Promise<string | null> {
  if (!isShowUpBar(recordId, record)) return null
  const r = (record ?? {}) as Record<string, unknown>
  const name = clip(r.title, 120) || recordId
  const live = `https://bars-engine.vercel.app/live/${game}/`
  const out = await pushTicket(db, {
    sourceKey: showUpTicketKey(recordId),
    title: `Build from the published Show Up BAR: ${name}`.slice(0, 200),
    brief: [
      `The Show Up BAR ${recordId} published ${live}. Read the BAR (find_records, then read the record), open the live page, and build the next step it names, `,
      'comparing the built page to its references before any look posts. If the BAR names no next step, post a board row asking for the one missing thing instead of guessing.',
      `Filed by the publish itself, so no one has to notice it. Edge: live:${game} built_by record:${recordId}.`,
    ].join('\n'),
    basis: { rows: [], answer: 'Also close the waiting gap', label: 'Show Up BAR published', steer: '', savedAt: at.toISOString() },
    lanes: ['claude'],
  })
  return out.created ? out.ticket.id : null
}
