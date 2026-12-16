import type { PrismaClient } from '@prisma/client'
import { digestOf, newPlay, PLAY_VERSION, playRead, playSay, refuse, type PlayAnswer, type PlayRecord } from './play'

type Db = Pick<PrismaClient, 'privateChatPlay'>

/** State is addressed only by the authenticated player and game, never a Council document. */
async function loadPlay(db: Db, playerId: string, game: string) {
  const row = await db.privateChatPlay.findUnique({ where: { playerId_game: { playerId, game } } })
  if (!row) return { record: newPlay(game), persisted: false }
  const record = JSON.parse(row.state) as PlayRecord
  // Fail closed rather than silently replacing a damaged or incompatible record.
  if (record.v !== PLAY_VERSION || record.game !== game || !Array.isArray(record.events) || !Array.isArray(record.completed)
    || digestOf(record) !== row.digest) throw new Error('Private play state failed integrity validation.')
  return { record, persisted: true }
}

export async function playReadStored(db: Db, playerId: string, game: string, text?: string): Promise<PlayAnswer> {
  return playRead((await loadPlay(db, playerId, game)).record, text)
}

/** Exactly one of concurrent picks against a digest can win, including the initial plant. */
export async function playSayStored(db: Db, playerId: string, game: string, say: string, digest: string): Promise<PlayAnswer> {
  const held = await loadPlay(db, playerId, game)
  const { answer, next } = playSay(held.record, say, digest)
  if (!next) return answer
  const data = { state: JSON.stringify(next), digest: digestOf(next) }
  const saved = held.persisted
    ? await db.privateChatPlay.updateMany({ where: { playerId, game, digest }, data })
    : await db.privateChatPlay.createMany({ data: [{ playerId, game, ...data }], skipDuplicates: true })
  if (saved.count === 1) return answer
  const current = await loadPlay(db, playerId, game)
  return refuse(current.record, 'This BAR changed since you last saw it. Here is where it stands now.')
}
