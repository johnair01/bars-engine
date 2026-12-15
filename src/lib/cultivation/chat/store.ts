import type { PrismaClient } from '@prisma/client'
import { latestDoc } from '@/lib/board/store'
import { sessionWrite } from '@/lib/board/session-write'
import { newPlay, PLAY_VERSION, playRead, playSay, refuse, type PlayAnswer, type PlayRecord } from './play'

type Db = Pick<PrismaClient, 'boardSave'>

/**
 * Where a chat game lives: a `records` document of kind `ledger`, docId `play-<game>`, body the record as JSON, the
 * same way the evening close keeps its state (src/lib/close/store.ts). Position ccl-state-in-records; moving it to its
 * own collection later changes only this file.
 */
export const playId = (game: string) => `play-${game}`
export const playPath = (game: string) => `council/ledger/${playId(game)}.json`

export async function loadPlay(game: string): Promise<PlayRecord> {
  const doc = await latestDoc('council', 'records', playId(game))
  if (!doc || typeof doc.body !== 'string') return newPlay(game)
  try {
    const r = JSON.parse(doc.body) as PlayRecord
    return r.v === PLAY_VERSION && Array.isArray(r.events) ? { ...r, by: Array.isArray(r.by) ? r.by : [] } : newPlay(game)
  } catch { return newPlay(game) }
}

export async function savePlay(db: Db, r: PlayRecord): Promise<string | null> {
  const res = await sessionWrite(db, [{ collection: 'records', docId: playId(r.game), mode: 'set',
    data: { kind: 'ledger', path: playPath(r.game), body: JSON.stringify(r) } }])
  return res.refused[0] ?? null
}

export async function playReadStored(game: string, text?: string): Promise<PlayAnswer> {
  return playRead(await loadPlay(game), text)
}

/** One pick, saved. A refusal saves nothing; a failed save answers the unchanged game with the reason. */
export async function playSayStored(db: Db, game: string, say: string, digest: string, by: string): Promise<PlayAnswer> {
  const held = await loadPlay(game)
  const { answer, next } = playSay(held, say, digest, by)
  if (!next) return answer
  const refused = await savePlay(db, next)
  return refused ? refuse(held, `Could not save: ${refused}`) : answer
}
