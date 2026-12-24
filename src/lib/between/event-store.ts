import type { Prisma, PrismaClient } from '@prisma/client'

/**
 * The Between's event list (BetweenEvent rows), the store behind the Manifestation page (bs2-twining-look-1, answer A).
 * Append-only: a row is written once at the next place in line and never changed. The page replays the list from
 * nothing (public Manifestation `replay`), so every device that reads the same rows builds the same world.
 *
 * This file holds the list, not the rules of the game: the page's rules decide whether an act is legal before it is
 * sent, and the store checks only that the event is well formed, comes at the next place, and is from a member.
 */
export const KINDS = ['begin', 'quest-proposed', 'twined', 'quest-yes', 'quest-withdrawn', 'harvested', 'laid', 'raised', 'removed'] as const
export type Kind = (typeof KINDS)[number]
export type BetweenEventDoc = { seq: number; kind: Kind } & Record<string, unknown>

export const MAX_EVENT_BYTES = 8_000
export const MAX_EVENTS = 2_000

type Db = Pick<PrismaClient, 'betweenEvent'>

/** Check one event as a device sends it. Returns the cleaned event, or the reason it was refused. */
export function cleanEvent(raw: unknown): { ok: true; event: BetweenEventDoc } | { ok: false; why: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, why: 'An event is an object.' }
  const e = raw as Record<string, unknown>
  if (!Number.isInteger(e.seq) || (e.seq as number) < 0) return { ok: false, why: 'An event has a place in line, counting from 0.' }
  if (typeof e.kind !== 'string' || !(KINDS as readonly string[]).includes(e.kind)) return { ok: false, why: 'That kind of event is not known here.' }
  if (JSON.stringify(e).length > MAX_EVENT_BYTES) return { ok: false, why: 'That event is too long to keep.' }
  return { ok: true, event: e as BetweenEventDoc }
}

/** Every event of one Between, in order, in the shape the page replays. */
export async function loadEvents(db: Db, gardenId: string): Promise<BetweenEventDoc[]> {
  const rows = await db.betweenEvent.findMany({ where: { gardenId }, orderBy: { seq: 'asc' } })
  return rows.map(r => ({ ...(r.data as Record<string, unknown>), seq: r.seq, kind: r.kind as Kind }))
}

export type AppendResult =
  | { ok: true; seq: number }
  | { ok: false; why: 'invalid' | 'conflict' | 'full'; line: string; have?: number }

/**
 * Append one event at place `event.seq`. The first event must be 'begin' at 0, and no later event may be 'begin'.
 * If the place is taken, or the list is not that long yet, nothing is written and `have` says how many events there are,
 * so the device reads again and replays before it tries a new act.
 */
export async function appendEvent(db: Db, gardenId: string, byId: string, raw: unknown): Promise<AppendResult> {
  const c = cleanEvent(raw)
  if (!c.ok) return { ok: false, why: 'invalid', line: c.why }
  const { event } = c
  if (event.seq === 0 && event.kind !== 'begin') return { ok: false, why: 'invalid', line: 'The list starts with an empty place.' }
  if (event.seq > 0 && event.kind === 'begin') return { ok: false, why: 'invalid', line: 'A Between begins once.' }
  if (event.seq >= MAX_EVENTS) return { ok: false, why: 'full', line: 'This Between’s history is full.' }
  const have = await db.betweenEvent.count({ where: { gardenId } })
  if (event.seq !== have) return { ok: false, why: 'conflict', line: 'The other of you got there first. Read the history again.', have }
  const { seq, kind, ...rest } = event
  try {
    await db.betweenEvent.create({ data: { gardenId, seq, kind, byId, data: rest as Prisma.InputJsonValue } })
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') return { ok: false, why: 'conflict', line: 'The other of you got there first. Read the history again.', have: await db.betweenEvent.count({ where: { gardenId } }) }
    throw err
  }
  return { ok: true, seq }
}
