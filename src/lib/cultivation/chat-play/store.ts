import type { PrismaClient } from '@prisma/client'
import { latestDoc } from '@/lib/board/store'
import { sessionWrite } from '@/lib/board/session-write'
import { newPlay, say, view, type PlayState, type PlayView } from './play'

type Db = Pick<PrismaClient, 'boardSave'>

/**
 * Where a chat-played game lives. Like the evening close, it is a council `records` document of kind `ledger`
 * (docId `play-<name>`, body the state as JSON), which the store already takes; a game collection of its own would
 * need a paired council schema change. The body holds the player's own words (q1, q3, q5, the observation).
 */
export const PLAY_NAME = /^[a-z0-9][a-z0-9-]{0,47}$/
const docId = (play: string) => `play-${play}`
export const playPath = (play: string) => `council/ledger/${docId(play)}.json`

/** Today in Pacific time, as YYYY-MM-DD: the default game name is `chat-<date>`. */
export function defaultPlay(now = new Date()): string {
  return `chat-${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now)}`
}

export async function loadPlay(play: string): Promise<PlayState> {
  const doc = await latestDoc('council', 'records', docId(play))
  if (!doc || typeof doc.body !== 'string') return newPlay()
  try {
    const s = JSON.parse(doc.body) as PlayState
    return Array.isArray(s?.rounds) ? s : newPlay()
  } catch { return newPlay() }
}

export async function savePlay(db: Db, play: string, state: PlayState): Promise<string | null> {
  const res = await sessionWrite(db as never, [{ collection: 'records', docId: docId(play), mode: 'set',
    data: { kind: 'ledger', path: playPath(play), body: JSON.stringify(state) } }])
  return res.refused[0] ?? null
}

/** The screen the game is on. Writes nothing. */
export async function playRead(play = defaultPlay()): Promise<PlayView> {
  return view(play, await loadPlay(play))
}

/** One reply from the player, applied and saved; a refused reply saves nothing and returns the same screen with why. */
export async function playSay(db: Db, said: string, play = defaultPlay()): Promise<PlayView> {
  const prev = await loadPlay(play)
  const next = say(prev, said)
  if (next.error) return view(play, prev, next.error)
  if (next.state !== prev) {
    const refused = await savePlay(db, play, next.state)
    if (refused) return view(play, prev, `Could not save: ${refused}`)
  }
  return view(play, next.state)
}
