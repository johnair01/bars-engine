/**
 * The first quest's state record (hole H-quest-state; pass founder-first-quest-1_2026-11-18, Architect and the
 * implementation translation): one player's state for "the first harvest" is none, offered, held or met.
 * The offerer is one field, so the Elder can change later with no rebuild. Wendell ruled it on ffq-offerer-look-1
 * (2026-11-29, "A, The Diplomat Elder"): the Diplomat Elder offers. The offer's wording is a draft in Claude's words
 * (OFFER_LINE below), not his; he can replace it. Pure: each act takes the record and returns a new one, like farm.ts.
 */

export type QuestState = 'none' | 'offered' | 'held' | 'met'
export const QUEST_ORDER: ReadonlyArray<QuestState> = ['none', 'offered', 'held', 'met']
export type Offerer = 'diplomat' | 'shaman' | 'architect' | 'challenger' | 'regent' | 'sage'
export const FIRST_HARVEST = 'first-harvest'

/**
 * DRAFT WORDING, not Wendell's: what the Diplomat Elder says when his mark ripens the player's crop. It names the
 * player's own gift and leaves the choice with them (no ask, no debt; the player is the hero of their own story).
 * `{gift}` is replaced by the player's gift ref label at the call site. Replace this string when he gives his own.
 */
export const OFFER_LINE =
  'Your gift ripened a crop in the common garden. The harvest is yours to carry or leave; take the basket if you want to see where it goes.'
export const OFFER_LINE_IS_DRAFT = true

export type QuestStep = { state: QuestState; on: string }
export type QuestRecord = {
  quest: typeof FIRST_HARVEST
  state: QuestState
  /** The Elder who offers it. A field, not a branch. Ruled 2026-11-29: the Diplomat Elder. */
  offerer: Offerer
  /** The gift whose mark opened the quest; absent while the state is none. */
  giftRef: string | null
  history: QuestStep[]
}
export type QuestResult = { record: QuestRecord; ok: boolean; why?: string }

export const newQuest = (): QuestRecord => ({ quest: FIRST_HARVEST, state: 'none', offerer: 'diplomat', giftRef: null, history: [] })

const isState = (s: unknown): s is QuestState => QUEST_ORDER.includes(s as QuestState)

/** Read whatever a row holds into a well-formed record; a missing or malformed row is a fresh one. */
export function asQuest(raw: unknown): QuestRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return newQuest()
  const r = raw as Partial<QuestRecord>
  return {
    ...newQuest(),
    state: isState(r.state) ? r.state : 'none',
    offerer: typeof r.offerer === 'string' ? (r.offerer as Offerer) : 'diplomat',
    giftRef: typeof r.giftRef === 'string' ? r.giftRef : null,
    history: Array.isArray(r.history) ? r.history.filter((h): h is QuestStep => !!h && isState(h.state) && typeof h.on === 'string') : [],
  }
}

const step = (r: QuestRecord, to: QuestState, on: string, extra: Partial<QuestRecord> = {}): QuestResult =>
  ({ ok: true, record: { ...r, ...extra, state: to, history: [...r.history, { state: to, on }] } })
const refuse = (record: QuestRecord, why: string): QuestResult => ({ ok: false, record, why })

/** His mark ripened the gift's crop: the Elder offers. Once per gift; a second gift never reopens a quest already begun. */
export function offer(r: QuestRecord, a: { giftRef: string; on: string; offerer?: Offerer }): QuestResult {
  if (r.state !== 'none') return refuse(r, `the quest is already ${r.state}`)
  if (!a.giftRef) return refuse(r, 'no gift opened this quest')
  return step(r, 'offered', a.on, { giftRef: a.giftRef, offerer: a.offerer ?? r.offerer })
}

/** The player takes the basket. */
export function hold(r: QuestRecord, a: { on: string }): QuestResult {
  if (r.state !== 'offered') return refuse(r, `a basket is taken from an offered quest, and this one is ${r.state}`)
  return step(r, 'held', a.on)
}

/** The harvest is in the common pot. "None" and "named an act" both complete it; neither is proof of help. */
export function meet(r: QuestRecord, a: { on: string }): QuestResult {
  if (r.state !== 'held') return refuse(r, `a quest is met from held, and this one is ${r.state}`)
  return step(r, 'met', a.on)
}
