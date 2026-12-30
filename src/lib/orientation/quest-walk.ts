/**
 * The walk step of orientation: reading the saved link the orientation quest gives a player.
 *
 * The quest is the live game orientation-quest-001 (quest.json sha 570b5eea, Dec 25). Its pages keep the player's place
 * in the address as `#oq=<packed state>`, where the packed state is base64url JSON written by its runner.js `pack`:
 * { quest, version, at, vars, times, done }. A walk is finished when `at` is the quest's end node and `done` holds every
 * stop. This reads that state the same way runner.js `unpack` does and checks it against the quest's own ids, so the
 * board needs no page and no network to count the walk.
 *
 * Anyone can write such a link by hand, so this counts the walk for a player's own orientation only. Unlocking the board
 * (NPG-5) should not rest on it alone.
 */

/** The ids the check needs from orientation-quest-001/quest.json. A new quest version is refused until it is added here. */
export const ORIENTATION_QUEST = {
  game: 'orientation-quest-001',
  id: 'orientation-ch1',
  versions: ['0.1.0'],
  end: 'end',
  stops: ['field', 'court', 'gate', 'bell', 'farm', 'hollow', 'stone'],
  hashKey: 'oq',
} as const

export type QuestWalk = { quest: string; version: string; at: string; done: string[] }
export type QuestWalkResult = { ok: true; walk: QuestWalk } | { ok: false; error: string }

/** The packed state from a whole link (`...#oq=<state>`), the bare `oq=<state>`, or the packed state alone. */
export function packedFrom(link: string): string {
  const text = (link ?? '').trim()
  const m = new RegExp(`(?:^|[#&?])${ORIENTATION_QUEST.hashKey}=([^&#\\s]+)`).exec(text)
  return m ? m[1] : text
}

function decode(packed: string): unknown {
  const b64 = packed.replace(/-/g, '+').replace(/_/g, '/')
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'))
}

/** Read a saved orientation quest link and say whether it shows the walk finished. */
export function readQuestWalk(link: string): QuestWalkResult {
  const packed = packedFrom(link)
  if (!packed || packed.length > 8000 || !/^[A-Za-z0-9_\-+/=]+$/.test(packed))
    return { ok: false, error: 'that is not a saved orientation quest link; finish the walk and copy the address the quest page shows' }
  let s: Record<string, unknown>
  try {
    const parsed = decode(packed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
    s = parsed as Record<string, unknown>
  } catch {
    return { ok: false, error: 'the saved link could not be read' }
  }
  if (s.quest !== ORIENTATION_QUEST.id) return { ok: false, error: `the link is from another quest (${String(s.quest)})` }
  const version = String(s.version ?? '')
  if (!(ORIENTATION_QUEST.versions as readonly string[]).includes(version))
    return { ok: false, error: `quest version ${version || '(none)'} is not one this board knows` }
  const done = Array.isArray(s.done) ? s.done.filter((x): x is string => typeof x === 'string') : []
  const at = String(s.at ?? '')
  if (at !== ORIENTATION_QUEST.end) return { ok: false, error: `the walk is not finished yet: it is at ${at || '(nowhere)'}` }
  const missing = ORIENTATION_QUEST.stops.filter((stop) => !done.includes(stop))
  if (missing.length) return { ok: false, error: `the walk skipped ${missing.join(', ')}` }
  return { ok: true, walk: { quest: ORIENTATION_QUEST.id, version, at, done: [...ORIENTATION_QUEST.stops] } }
}

/** Pack a state the way runner.js `pack` does. For tests and for a world that hands a state over in code. */
export function packQuestState(state: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(state), 'utf8').toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}
