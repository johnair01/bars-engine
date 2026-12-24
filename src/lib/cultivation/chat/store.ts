import 'server-only'

/**
 * Where a chat game lives: the signed-in player's own BetweenPrivate row, key `play-<game>`, on their homeroom. The first
 * quest keeps its state the same way (src/lib/founder-gate/quest-state-server.ts), so no migration and no new store.
 *
 * Private by construction (Wendell, PR #1452, 2026-12-16: "personal emotional content remains private"): the row is
 * keyed by the authenticated player id, so another player naming the same game gets their own game and never this one,
 * and nothing is written to the Council's shared records, so no board read (read_rows, find_records) can return it.
 *
 * Atomic: a pick is saved with one compare-and-swap on the digest it answers. Two picks racing on the same state both
 * pass the read, but only one UPDATE matches the old digest; the other is refused with the game as it now stands.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { digestOf, newPlay, PLAY_VERSION, playRead, playSay, refuse, type PlayAnswer, type PlayRecord } from './play'

type Db = Pick<PrismaClient, 'betweenPrivate'>
export interface PlayDeps { db: Db; home: (playerId: string) => Promise<string | null> }

export const playKey = (game: string) => `play-${game}`
const where = (gardenId: string, playerId: string, game: string) => ({ gardenId_playerId_key: { gardenId, playerId, key: playKey(game) } })

/** The stored document: the record and its digest, so the swap can match on it. */
type Stored = PlayRecord & { digest: string }

function asRecord(game: string, data: unknown): PlayRecord {
  const r = data as Partial<Stored> | null
  if (!r || r.v !== PLAY_VERSION || r.game !== game || !Array.isArray(r.events)) return newPlay(game)
  return { v: PLAY_VERSION, game, events: r.events, by: Array.isArray(r.by) ? r.by : [] }
}

export async function loadPlay(db: Db, gardenId: string, playerId: string, game: string): Promise<PlayRecord> {
  const row = await db.betweenPrivate.findUnique({ where: where(gardenId, playerId, game) })
  return row ? asRecord(game, row.data) : newPlay(game)
}

/**
 * Save `next` only if the stored game is still `prev`. Returns false when another pick got there first. A first pick
 * creates the row; a racing first pick hits the primary key and loses.
 */
export async function swapPlay(db: Db, gardenId: string, playerId: string, prev: PlayRecord, next: PlayRecord): Promise<boolean> {
  const data = { ...next, digest: digestOf(next) } as unknown as Prisma.InputJsonValue
  if (!prev.events.length) {
    try {
      await db.betweenPrivate.create({ data: { gardenId, playerId, key: playKey(next.game), data } })
      return true
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return false
      throw e
    }
  }
  const res = await db.betweenPrivate.updateMany({
    where: { gardenId, playerId, key: playKey(next.game), data: { path: ['digest'], equals: digestOf(prev) } },
    data: { data },
  })
  return res.count === 1
}

const NO_HOME = 'Your BAR could not be opened: your account has no homeroom yet. Open the game once in the browser, then try again.'

async function defaults(): Promise<PlayDeps> {
  const [{ db }, { ensureHome }] = await Promise.all([import('@/lib/db'), import('@/lib/between/store')])
  return { db, home: async (playerId) => (await ensureHome(playerId)).home?.id ?? null }
}

export async function playReadFor(playerId: string, game: string, text?: string, deps?: PlayDeps): Promise<PlayAnswer | { error: string }> {
  const d = deps ?? await defaults()
  const gardenId = await d.home(playerId)
  if (!gardenId) return { error: NO_HOME }
  return playRead(await loadPlay(d.db, gardenId, playerId, game), text)
}

/** One pick for one player, saved atomically. A refusal saves nothing. */
export async function playSayFor(playerId: string, game: string, say: string, digest: string, by: string, deps?: PlayDeps):
  Promise<PlayAnswer | { error: string }> {
  const d = deps ?? await defaults()
  const gardenId = await d.home(playerId)
  if (!gardenId) return { error: NO_HOME }
  const held = await loadPlay(d.db, gardenId, playerId, game)
  const { answer, next } = playSay(held, say, digest, by)
  if (!next) return answer
  if (await swapPlay(d.db, gardenId, playerId, held, next)) return answer
  const now = await loadPlay(d.db, gardenId, playerId, game)
  return refuse(now, `This BAR changed since you last saw it (state ${digest.slice(0, 12)}). Here is where it stands now.`)
}
