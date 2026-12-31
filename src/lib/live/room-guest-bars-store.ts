import 'server-only'
/**
 * Storage for room-owned guest BARs (rules and shape: ./room-guest-bars.ts). Board store, board `rooms`, collection
 * `room-guest-bars`, one document per BAR. A take-down is the steward's live file and frees its place under the room's
 * cap; nothing here deletes. The sender's hash sits in `source`, never in what a page is sent.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { db } from '@/lib/db'
import { readLiveFile } from '@/lib/live/store'
import {
  ROOM_BAR_BOARD, ROOM_BAR_COLLECTION, ROOM_BAR_ID_RE, ROOM_PAGE, ROOM_PER_MINUTE, PER_SENDER_HOUR, cleanRoomBar, docIdFor, hiddenFrom, roomBarId, roomConfigFrom,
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

/**
 * Where a request came from, as Vercel reports it. Vercel sets x-real-ip and overwrites x-forwarded-for, so a client
 * cannot choose either there. Anywhere else nothing is trusted and every request shares one bucket.
 */
export function addressOf(headers: Headers): string {
  if (!process.env.VERCEL) return 'shared'
  const ip = (headers.get('x-real-ip') || (headers.get('x-forwarded-for') || '').split(',')[0]).trim()
  if (!ip) return 'shared'
  if (ip.includes(':')) return ip.toLowerCase().split(':').slice(0, 4).join(':') + '::/64' // one IPv6 home is a /64
  return ip
}

/** The salt: ROOM_BAR_SALT, or one derived for this use alone from the session secret. None means the room can't count. */
function salt(): string | null {
  if (process.env.ROOM_BAR_SALT) return process.env.ROOM_BAR_SALT
  const base = process.env.PLAYER_SESSION_SECRET
  return base ? createHmac('sha256', base).update('room-guest-bars sender salt v1').digest('hex') : null
}

/** A sender is a salted hash of their address, kept only to count how often they write. Null when no salt is set. */
export function senderOf(address: string): string | null {
  const s = salt()
  return s ? createHash('sha256').update(`${s}:${address}`).digest('hex').slice(0, 32) : null
}

/** `state` is the reviewer's: shown (passes a held room), hidden (taken down). None means not looked at yet. */
type Stored = { id: string; bar: RoomBar; at: string; state?: 'shown' | 'hidden' }
const where = (world: string) => ({ board: ROOM_BAR_BOARD, collection: ROOM_BAR_COLLECTION, docId: { startsWith: `${world}--` } })
const sourceFor = (sender: string) => `room-guest-bar:${sender}`

/** The room's guest BARs, newest first, one page at a time, without the ones taken down and without who sent them. */
export async function listRoomBars(world: string, before?: bigint): Promise<{ open: boolean; bars: (RoomBar & { id: string; left: string })[]; next: string | null }> {
  const [config, hidden] = await Promise.all([roomConfig(world), roomHidden(world)])
  if (!config.max && !config.open) return { open: false, bars: [], next: null }
  // read-shape: bounded by one page of one room, ROOM_PAGE (100) rows at most
  const rows = await db.boardSave.findMany({
    where: { ...where(world), ...(before ? { seq: { lt: before } } : {}) },
    orderBy: { seq: 'desc' },
    take: ROOM_PAGE,
    select: { data: true, seq: true },
  })
  const bars = rows
    .map((r) => r.data as unknown as Stored)
    .filter((s) => s && typeof s.id === 'string' && s.bar && s.bar.world === world && !hidden.has(s.id) && s.state !== 'hidden')
    .filter((s) => !config.hold || s.state === 'shown')
    .map((s) => ({ ...s.bar, id: s.id, left: s.at }))
  return { open: config.open, bars, next: rows.length === ROOM_PAGE ? String(rows[rows.length - 1].seq) : null }
}

export type AddResult = { ok: true; id: string; bar: RoomBar; held: boolean } | { ok: false; status: number; error: string }

export async function addRoomBar(world: string, raw: unknown, sender: string | null, now = new Date()): Promise<AddResult> {
  if (!sender) return { ok: false, status: 503, error: 'This room is not set up to take guest BARs yet' }
  const [config, hidden] = await Promise.all([roomConfig(world), roomHidden(world)])
  if (!config.open) return { ok: false, status: 403, error: 'This room is not taking guest BARs right now' }
  const cleaned = cleanRoomBar(raw, world)
  if (!cleaned.ok) return { ok: false, status: 400, error: cleaned.error }
  const id = roomBarId(cleaned.bar, randomBytes(4).toString('hex'))
  const doc: Stored = { id, bar: cleaned.bar, at: now.toISOString() }
  const hiddenDocs = [...hidden].map((h) => docIdFor(world, h))
  // One room writes one at a time, so the counts below can't be raced past.
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`room-guest-bars:${world}`}))`
    const kept = await tx.boardSave.count({ where: { ...where(world), NOT: [
      ...(hiddenDocs.length ? [{ docId: { in: hiddenDocs } }] : []),
      { data: { path: ['state'], equals: 'hidden' } },
    ] } })
    if (kept >= config.max) return { ok: false as const, status: 429, error: 'This room is full' }
    const minute = await tx.boardSave.count({ where: { ...where(world), receivedAt: { gt: new Date(now.getTime() - 60_000) } } })
    if (minute >= ROOM_PER_MINUTE) return { ok: false as const, status: 429, error: 'This room is busy. Try again in a minute' }
    const mine = await tx.boardSave.count({ where: { ...where(world), source: sourceFor(sender), receivedAt: { gt: new Date(now.getTime() - 3600_000) } } })
    if (mine >= PER_SENDER_HOUR) return { ok: false as const, status: 429, error: 'That is a lot of BARs for one hour. Try again later' }
    await tx.boardSave.create({ data: {
      board: ROOM_BAR_BOARD, collection: ROOM_BAR_COLLECTION, docId: docIdFor(world, id), data: doc as object,
      source: sourceFor(sender), receivedAt: now, recordedAt: now, record: 'room-owned guest BAR; not canon, not an answer',
    } })
    return { ok: true as const, id, bar: cleaned.bar, held: config.hold }
  })
}

/** True when `key` is the room's review key. */
export function reviewerOf(config: RoomConfig, key: string | null): boolean {
  if (!key || !config.reviewKeySha256 || key.length < 32 || key.length > 128) return false
  const a = createHash('sha256').update(key).digest(), b = Buffer.from(config.reviewKeySha256, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** For the reviewer: one page of every BAR in the room with its state, newest first. */
export async function reviewRoomBars(world: string, before?: bigint) {
  const hidden = await roomHidden(world)
  // read-shape: bounded by one page of one room, ROOM_PAGE (100) rows at most
  const rows = await db.boardSave.findMany({
    where: { ...where(world), ...(before ? { seq: { lt: before } } : {}) },
    orderBy: { seq: 'desc' },
    take: ROOM_PAGE,
    select: { data: true, seq: true },
  })
  const bars = rows.map((r) => r.data as unknown as Stored)
    .filter((s) => s && typeof s.id === 'string' && s.bar && s.bar.world === world)
    .map((s) => ({ ...s.bar, id: s.id, left: s.at, state: hidden.has(s.id) ? 'hidden' as const : s.state ?? 'new' as const }))
  return { bars, next: rows.length === ROOM_PAGE ? String(rows[rows.length - 1].seq) : null }
}

/** The reviewer shows or hides BARs by id. Answers how many changed. */
export async function setRoomBarState(world: string, ids: string[], state: 'shown' | 'hidden'): Promise<number> {
  let n = 0
  for (const id of ids.slice(0, 100)) {
    if (!ROOM_BAR_ID_RE.test(id)) continue
    // read-shape: bounded by one key, the BAR's own document
    const row = await db.boardSave.findFirst({ where: { board: ROOM_BAR_BOARD, collection: ROOM_BAR_COLLECTION, docId: docIdFor(world, id) }, select: { id: true, data: true } })
    if (!row) continue
    await db.boardSave.update({ where: { id: row.id }, data: { data: { ...(row.data as object), state } } })
    n++
  }
  return n
}
