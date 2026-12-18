/**
 * Pure half of chat_cards: from ranked open questions and their row docs, the cards a chat shows him.
 * Card front per Council Board v2: a why, a verb-first next step, the options as moves, a picture, and a timeout
 * default that dims the card and never acts (looks-as-play-default-1, answered A: "Never act; dim it").
 */
export interface ChatCardSource {
  id: string; q: string; postedAt: string
  stakes?: { tickets: number; looks: number; rows: number; other: number; total: number }
  defaultOnTimeout?: string; defaultWhy?: string
  row: Record<string, unknown> | null
}
export interface ChatCardOption { v: string; label: string; recommended: boolean }
export interface ChatCard {
  id: string; title: string; why: string; nextStep: string
  options: ChatCardOption[]; steer: boolean
  picture: string | null; needsPicture: boolean
  unblocks: number; waitingDays: number
  onTimeout: { action: 'dim'; afterHours: number; neverActs: true; wouldHaveBeen: string; why: string }
  answerWith: { tool: 'answer_row'; id: string; choice: string; via: 'chat' }
}

const BOARD = 'https://bars-engine.vercel.app'
const DIM_AFTER_HOURS = 48
const IMG = /\.(png|jpe?g|gif|webp)(\?|$)/i
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/** A picture he can see: a full URL, or a repo still the board serves. Null when the row carries none. */
export function pictureOf(row: Record<string, unknown> | null): string | null {
  if (!row) return null
  const examples = Array.isArray(row.examples) ? row.examples as { src?: unknown }[] : []
  for (const c of [str(row.still), ...examples.map((e) => str(e?.src)), str(row.href)]) {
    if (!c || !IMG.test(c)) continue
    if (/^https:\/\//.test(c)) return c
    if (c.startsWith('council/callsheets/stills/')) return `${BOARD}/board/stills/${c.slice('council/callsheets/stills/'.length)}`
  }
  return null
}

function optionsOf(row: Record<string, unknown> | null): ChatCardOption[] {
  const raw = row && Array.isArray(row.options) ? row.options as Record<string, unknown>[] : []
  const rec = str(row?.rec) || str(row?.recommended)
  return raw.filter((o) => o && str(o.v) && str(o.label)).slice(0, 4)
    .map((o) => ({ v: str(o.v), label: str(o.label).slice(0, 160), recommended: str(o.v) === rec }))
}

function firstSentence(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim()
  const m = t.match(/^.{20,200}?[.?!](\s|$)/)
  return (m ? m[0] : t.slice(0, 200)).trim()
}

export function cardFrom(s: ChatCardSource, now = Date.now()): ChatCard {
  const options = optionsOf(s.row)
  const stakes = s.stakes?.total ?? 0
  const picked = options.find((o) => o.recommended) ?? options[0]
  const picture = pictureOf(s.row)
  const isLook = s.row?.look === true
  const why = stakes > 0
    ? `Answering frees ${stakes} waiting item${stakes === 1 ? '' : 's'} (${s.stakes!.tickets} ticket${s.stakes!.tickets === 1 ? '' : 's'}, ${s.stakes!.looks} look${s.stakes!.looks === 1 ? '' : 's'}).`
    : 'Nothing else waits on it; answering clears it from his pile.'
  const wait = Math.max(0, Math.floor((now - Date.parse(s.postedAt || '')) / 86400000)) || 0
  return {
    id: s.id,
    title: firstSentence(s.q),
    why,
    nextStep: options.length
      ? `${isLook ? 'Look at the picture, then pick' : 'Pick'} one: ${options.map((o) => o.label.split(/[.:—-]/)[0].trim()).join(' / ')}.`
      : 'Say what you want done, in your own words.',
    options, steer: true,
    picture, needsPicture: isLook && !picture,
    unblocks: stakes, waitingDays: wait,
    onTimeout: { action: 'dim', afterHours: DIM_AFTER_HOURS, neverActs: true,
      wouldHaveBeen: s.defaultOnTimeout ?? 'hold', why: s.defaultWhy ?? 'Silence never decides; the card dims and waits.' },
    answerWith: { tool: 'answer_row', id: s.id, choice: picked?.v ?? '', via: 'chat' },
  }
}

/** The top `limit` cards, ranked by what each unblocks (the list is already in that order); a card with no options and no picture still shows, marked. */
export function buildChatCards(sources: ChatCardSource[], limit = 3, now = Date.now()) {
  const cards = sources.filter((s) => s.row && Array.isArray(s.row.options)).slice(0, limit).map((s) => cardFrom(s, now))
  return { cards, rule: 'Show each as a decision card with its picture. A tap or a reply calls answer_row with his own sign-in, which writes the row the board page reads. After the dim time the card greys out; nothing is decided for him.' }
}
