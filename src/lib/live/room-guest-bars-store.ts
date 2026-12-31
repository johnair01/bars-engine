import 'server-only'
/**
 * Storage for room-owned guest BARs (rules and shape: ./room-guest-bars.ts). Board store, board `rooms`, collection
 * `room-guest-bars`, one document per BAR. A take-down is the steward's live file, so nothing here deletes.
 */
import { createHash, randomBytes } from 'node:crypto'
import { db } from '@/lib/db'
import { readLiveFile } from '@/lib/live/store'
import {
  ROOM_BAR_BOARD, ROOM_BAR_COLLECTION, ROOM_MAX_CEILING, PER_SENDER_HOUR, cleanRoomBar, docIdFor, hiddenFrom, roomBarId, roomConfigFrom,
  type RoomBar, type RoomConfig,
} from '@/lib/live/room-guest-bars'

async function liveText(path: string): Promise<string | null> {
  try {
    const got = await readLiveFile(path)
    if (!got) return null
    return new TextDecoder().decode(new Uint8Array(await new Response(got.body).arrayBuffer()))
  } catch { return null }
}

export const roomConfig = async (world: string): Promise<RoomConfig> => roomConfigFrom(await liveText(`${world}/guest-bars.json`))
const roomHidden = async (world: string) => hiddenFrom(await liveText(`${world}/guest-bars-hidden.json`))

/** A sender is a salted hash of their address, kept only to count how often they write. */
export function senderOf(forwardedFor: string | null): string {
  const ip = (forwardedFor || '').split(',')[0].trim() || 'unknown'
  const salt = process.env.ROOM_BAR_SALT || process.env.WA_OIDC_SIGNING_SECRET || 'room-guest-bars'
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex').slice(0, 32)
}

type Stored = { id: string; bar: RoomBar; sender: string; at: string }

async function storedIn(world: string, cap: number): Promise<Stored[]> {
  // read-shape: bounded by the room's own cap, never more than ROOM_MAX_CEILING rows of one room
  const rows = await db.boardSave.findMany({
    where: { board: ROOM_BAR_BOARD, collection: ROOM_BAR_COLLECTION, docId: { startsWith: `${world}--` } },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
    take: Math.min(Math.max(cap, 1), ROOM_MAX_CEILING),
    select: { data: true },
  })
  return rows.map((r) => r.data as unknown as Stored).filter((s) => s && typeof s.id === 'string' && s.bar)
}

/** The room's guest BARs, newest first, without the ones its steward took down and without who sent them. */
export async function listRoomBars(world: string): Promise<{ open: boolean; bars: (RoomBar & { id: string; left: string })[] }> {
  const [config, hidden] = await Promise.all([roomConfig(world), roomHidden(world)])
  if (!config.max && !config.open) return { open: false, bars: [] }
  const stored = await storedIn(world, Math.max(config.max, 1))
  return { open: config.open, bars: stored.filter((s) => !hidden.has(s.id)).map((s) => ({ ...s.bar, id: s.id, left: s.at })) }
}

export type AddResult = { ok: true; id: string; bar: RoomBar } | { ok: false; status: number; error: string }

export async function addRoomBar(world: string, raw: unknown, sender: string, now = new Date()): Promise<AddResult> {
  const config = await roomConfig(world)
  if (!config.open) return { ok: false, status: 403, error: 'This room is not taking guest BARs right now' }
  const cleaned = cleanRoomBar(raw, world)
  if (!cleaned.ok) return { ok: false, status: 400, error: cleaned.error }
  const stored = await storedIn(world, config.max)
  if (stored.length >= config.max) return { ok: false, status: 429, error: 'This room is full' }
  const hourAgo = now.getTime() - 3600_000
  if (stored.filter((s) => s.sender === sender && Date.parse(s.at) > hourAgo).length >= PER_SENDER_HOUR) {
    return { ok: false, status: 429, error: 'That is a lot of BARs for one hour. Try again later' }
  }
  const id = roomBarId(cleaned.bar, randomBytes(4).toString('hex'))
  const doc: Stored = { id, bar: cleaned.bar, sender, at: now.toISOString() }
  await db.boardSave.create({ data: {
    board: ROOM_BAR_BOARD, collection: ROOM_BAR_COLLECTION, docId: docIdFor(world, id), data: doc as object,
    source: 'room-guest-bar', recordedAt: now, record: 'room-owned guest BAR; not canon, not an answer',
  } })
  return { ok: true, id, bar: cleaned.bar }
}
