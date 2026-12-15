/**
 * The core loop, played in chat. A pure state machine over the shared BAR cultivation contract: the server renders
 * every line a player sees (the question, the numbered choices, the move list) and parses every reply, so two chat
 * clients replaying the same words get the same lines and the same digest, and no chatting model writes a move.
 *
 * Seed -> q1 -> q2 -> q3 -> q4 -> q6 -> q5 (optional) -> the moves that apply -> practice -> outcome -> refined,
 * then a new BAR. Each accepted reply becomes one contract event (contract/index.ts apply); a reply that names no
 * offered choice is refused with the same screen again. Nothing here mints: the contract's mint policy is 'none'.
 */
import { createHash } from 'crypto'
import {
  apply, CONTRACT, CONTRACT_VERSION, ELEMENTS, elementDef, moveById, practicePrompt, replay,
  type CultivationEvent, type CultivationSession, type Element, type OutcomeId, type ReservationId,
} from '../contract'

/** One BAR's run through the loop: the contract events it took, and the chat's own place in it. */
export interface PlayRound {
  events: CultivationEvent[]
  /** He skipped the rest of q5 (it is optional). */
  skippedQ5?: boolean
  /** He asked, from the move list, to change how he wants to feel (q2) or how it feels now (q4). */
  asking?: 'q2' | 'q4'
  /** He asked, while practicing, to choose another move. */
  rechoose?: boolean
}

export interface PlayState { rounds: PlayRound[] }

export type Screen = 'seed' | 'q1' | 'q2' | 'q3' | 'q4' | 'q5' | 'q6' | 'moves' | 'practice' | 'confirm' | 'refined'

export interface Choice { n: number; label: string }

export interface PlayView {
  play: string
  round: number
  screen: Screen
  /** The contract phase of the current BAR (seed before the first one is planted). */
  phase: string
  /** The numbered choices this screen offers; a reply picks one by number or name. */
  choices: Choice[]
  /** Whether a reply in the player's own words is also an answer here. */
  freeText: boolean
  lines: string[]
  /** The lines joined by newlines: what a client shows, exactly. */
  text: string
  /** sha256 of the game state (not the play name), first 16 hex: equal digests mean equal games. */
  digest: string
  error?: string
}

/* ---------------- the words the screens use ---------------- */

const Q = Object.fromEntries(CONTRACT.questions.map((q) => [q.key, q.label])) as Record<string, string>
const RESERVATIONS = CONTRACT.reservations.map((r) => ({ id: r.id as ReservationId, label: r.says }))
const OUTCOMES = CONTRACT.outcomes.map((o) => ({ id: o.id as OutcomeId, label: o.says }))
const satName = (e: Element) => elementDef(e).satisfied.name
const disName = (e: Element) => elementDef(e).dissatisfied.name
const andList = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`
const FAMILY_WORD = { generative: 'generative', transcend: 'transcend', control: 'control' } as const

/** A reply that only asks where things stand: the screen is drawn again and nothing changes. */
const ASKS_NEXT = /^(?:(?:ok(?:ay)?|so|alright|and|hey)[,.!]?\s+)?(what'?s next|whats next|what now|what next|now what|next|help|moves|options|choices|where (am i|are we)|show (me )?(the )?(moves|options|choices)|what (can|do) i do( now)?|\?)[\s?.!]*$/i
const START_OVER = /^(start over|restart|start again)[\s.!]*$/i

/* ---------------- state ---------------- */

export const newPlay = (): PlayState => ({ rounds: [] })

const barIdOf = (round: number) => `bar-${round}`

function sessionOf(state: PlayState): CultivationSession | null {
  const n = state.rounds.length
  if (!n) return null
  const step = replay(barIdOf(n), state.rounds[n - 1].events)
  // Only accepted events are stored, so a refusal here means the stored state was edited by hand.
  if (!step.ok) throw new Error(`play state does not replay: ${step.refusal}`)
  return step.session
}

/** The q5 keys still to ask, in the contract's order: each feeling he wants, then each he feels now. */
function q5Open(s: CultivationSession): string[] {
  const keys = [
    ...(s.authored.desiredSatisfactions ?? []).map((e) => `satisfied:${e}`),
    ...(s.authored.currentDissatisfactions ?? []).map((e) => `dissatisfied:${e}`),
  ]
  return keys.filter((k) => !(s.authored.emotionalObjects ?? {})[k])
}

export function screenOf(state: PlayState): Screen {
  const s = sessionOf(state)
  if (!s || s.derived.phase === 'seed') return 'seed'
  const r = state.rounds[state.rounds.length - 1]
  switch (s.derived.phase) {
    case 'planted':
    case 'tended': {
      if (r.asking) return r.asking
      for (const k of ['q1', 'q2', 'q3', 'q4', 'q6'] as const) if (!s.derived.answered.includes(k)) return k
      if (!r.skippedQ5 && q5Open(s).length) return 'q5'
      return 'moves'
    }
    case 'move_chosen': return r.rechoose ? 'moves' : 'practice'
    case 'practiced': return 'confirm'
    default: return 'refined'
  }
}

/* ---------------- choices per screen, each with the words that name it ---------------- */

interface Option { label: string; names: string[]; act: Act }
type Act =
  | { k: 'plant' } | { k: 'el'; el: Element } | { k: 'res'; id: ReservationId | 'none' } | { k: 'skipQ5' }
  | { k: 'move'; id: string } | { k: 'ask'; q: 'q2' | 'q4' } | { k: 'keep' } | { k: 'rechoose' } | { k: 'out'; id: OutcomeId }

function optionsFor(screen: Screen, s: CultivationSession | null, r: PlayRound | undefined): Option[] {
  const plant: Option = { label: 'Plant a new BAR', names: ['plant a new bar', 'plant', 'new bar'], act: { k: 'plant' } }
  if (screen === 'seed' || screen === 'refined') return [plant]
  if (screen === 'q2' || screen === 'q4') {
    const state = screen === 'q2' ? 'satisfied' : 'dissatisfied'
    return ELEMENTS.map((el) => {
      const d = elementDef(el)[state]
      return { label: d.name, names: [d.name.toLowerCase(), ...d.aliases, el], act: { k: 'el', el } }
    })
  }
  if (screen === 'q6') return [
    ...RESERVATIONS.map((x) => ({ label: x.label, names: [x.label.toLowerCase().replace(/’/g, "'").replace(/\.$/, ''), x.id.replace(/_/g, ' ')], act: { k: 'res', id: x.id } as Act })),
    { label: 'None of these', names: ['none of these', 'none', 'no reservations'], act: { k: 'res', id: 'none' } },
  ]
  if (screen === 'q5') return [{ label: 'Skip the rest of this question', names: ['skip'], act: { k: 'skipQ5' } }]
  if (screen === 'practice') return [{ label: 'Choose another move', names: ['choose another move', 'another move'], act: { k: 'rechoose' } }]
  if (screen === 'confirm') return OUTCOMES.map((o) => ({ label: o.label, names: [o.label.toLowerCase().replace(/\.$/, '')], act: { k: 'out', id: o.id } }))
  // moves
  const moves: Option[] = (s?.derived.applicable ?? []).map((id) => {
    const m = moveById(id)!
    return {
      label: `${m.name}: from ${disName(m.from)} toward ${satName(m.to)} (${FAMILY_WORD[m.family]})`,
      names: [m.name.toLowerCase(), m.id.toLowerCase()], act: { k: 'move', id },
    }
  })
  if (r?.rechoose && s?.derived.chosenMove) {
    const kept = moveById(s.derived.chosenMove)!
    return [...moves, { label: `Keep ${kept.name}`, names: [`keep ${kept.name.toLowerCase()}`, 'keep'], act: { k: 'keep' } }]
  }
  return [...moves,
    { label: 'Change how you want to feel', names: ['change how you want to feel', 'change how i want to feel'], act: { k: 'ask', q: 'q2' } },
    { label: 'Change how it feels now', names: ['change how it feels now'], act: { k: 'ask', q: 'q4' } },
  ]
}

const FREE_TEXT: Screen[] = ['q1', 'q3', 'q5', 'practice']
const MULTI: Screen[] = ['q2', 'q4', 'q6']

/* ---------------- rendering ---------------- */

function screenLines(screen: Screen, s: CultivationSession | null, r: PlayRound | undefined, round: number): string[] {
  const opts = optionsFor(screen, s, r)
  const numbered = opts.map((o, i) => `${i + 1}. ${o.label}`)
  const bar = `BAR ${round}`
  switch (screen) {
    case 'seed': return ['No BAR is growing yet.', '', ...numbered, '', 'Reply with 1 to plant one.']
    case 'q1': return [`${bar}, question 1 of 6.`, Q.q1, '', 'Reply in your own words.']
    case 'q3': return [`${bar}, question 3 of 6.`, Q.q3, '', 'Reply in your own words.']
    case 'q2': return [`${bar}, question 2 of 6.`, Q.q2, '', ...numbered, '', 'Reply with one or more numbers or feeling words.']
    case 'q4': return [`${bar}, question 4 of 6.`, Q.q4, '', ...numbered, '', 'Reply with one or more numbers or feeling words.']
    case 'q6': return [`${bar}, question 5 of 6.`, Q.q6, '', ...numbered, '', 'Reply with one or more numbers.']
    case 'q5': {
      const [state, el] = q5Open(s!)[0].split(':') as ['satisfied' | 'dissatisfied', Element]
      const name = state === 'satisfied' ? satName(el) : disName(el)
      return [`${bar}, question 6 of 6 (you can skip it).`, `${Q.q5} (${name})`, '', ...numbered, '', 'Reply in your own words, or with 1 to skip.']
    }
    case 'moves': {
      const want = andList((s!.authored.desiredSatisfactions ?? []).map(satName))
      const now = andList((s!.authored.currentDissatisfactions ?? []).map(disName))
      const head = [`${bar}. You feel ${now}, and you want ${want}.`]
      if (!s!.derived.applicable.length) return [...head, 'No single move reaches what you want from what you feel now.', '', ...numbered, '', 'Reply with a number.']
      return [...head, r?.rechoose ? 'Choose another move:' : 'These moves start where you are and land where you want to be:', '', ...numbered, '', 'Reply with a number or a move\'s name.']
    }
    case 'practice': {
      const m = moveById(s!.derived.chosenMove!)!
      return [`${bar}. You chose ${m.name}.`, `Practice it: ${practicePrompt(m.id)}`, '', ...numbered, '', 'Reply with what you noticed when you practiced it, or with 1 to choose another move.']
    }
    case 'confirm': return [`${bar}. Did anything shift?`, '', ...numbered, '', 'Reply with a number.']
    case 'refined': {
      const m = moveById(s!.derived.chosenMove!)!
      const out = OUTCOMES.find((o) => o.id === s!.derived.outcome)!
      return [`${bar} is refined. You practiced ${m.name}, and you said: ${out.label}`, `Energy applied: ${s!.derived.energyApplied}.`, '', ...numbered, '', 'Reply with 1 to plant another.']
    }
  }
}

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}

export const digestOf = (state: PlayState) =>
  createHash('sha256').update(canonical({ contract: CONTRACT_VERSION, rounds: state.rounds })).digest('hex').slice(0, 16)

export function view(play: string, state: PlayState, error?: string): PlayView {
  const s = sessionOf(state)
  const screen = screenOf(state)
  const r = state.rounds[state.rounds.length - 1]
  const round = Math.max(1, state.rounds.length)
  const lines = screenLines(screen, s, r, round)
  const shown = error ? [error, '', ...lines] : lines
  return {
    play, round, screen, phase: s?.derived.phase ?? 'seed',
    choices: optionsFor(screen, s, r).map((o, i) => ({ n: i + 1, label: o.label })),
    freeText: FREE_TEXT.includes(screen), lines: shown, text: shown.join('\n'), digest: digestOf(state),
    ...(error ? { error } : {}),
  }
}

/* ---------------- reading a reply ---------------- */

const norm = (t: string) => t.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim()
const has = (text: string, name: string) => new RegExp(`(^|[^a-z0-9'])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9'])`).test(text)

/** The option numbers a reply names, in the order they appear: digits, then names (longest name first, so "not good enough" beats "good"). */
function picks(say: string, opts: Option[]): number[] {
  const t = norm(say)
  const found: { at: number; i: number }[] = []
  for (const m of t.matchAll(/(?<![a-z0-9])(\d{1,2})(?![a-z0-9])/g)) found.push({ at: m.index!, i: Number(m[1]) - 1 })
  let rest = t
  const named = opts.flatMap((o, i) => o.names.map((n) => ({ n: norm(n), i }))).sort((a, b) => b.n.length - a.n.length)
  for (const { n, i } of named) {
    if (!n || !has(rest, n)) continue
    const at = rest.search(new RegExp(`(^|[^a-z0-9'])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
    found.push({ at, i })
    rest = rest.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), ' '.repeat(n.length))
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.i))]
}

export interface Said { state: PlayState; error?: string }

/** Apply one reply. Pure: returns the next state, or the same state and why the reply was refused. */
export function say(state: PlayState, said: string): Said {
  const text = said.trim()
  if (!text || ASKS_NEXT.test(text)) return { state }
  if (START_OVER.test(text)) return { state: newPlay() }
  const s = sessionOf(state)
  const screen = screenOf(state)
  const r = state.rounds[state.rounds.length - 1]
  const opts = optionsFor(screen, s, r)
  const refuse = (error: string): Said => ({ state, error })

  // A free-text screen takes the reply as the answer unless it is exactly one of its options.
  let chosen: number[] = []
  if (FREE_TEXT.includes(screen)) {
    const exact = /^\s*#?(\d{1,2})\.?\s*$/.exec(text)
    if (exact) chosen = [Number(exact[1]) - 1]
    else { const t = norm(text); const i = opts.findIndex((o) => o.names.some((n) => norm(n) === t)); if (i >= 0) chosen = [i] }
    if (!chosen.length) return answer(state, screen, s!, text)
  } else {
    chosen = picks(text, opts)
  }
  if (chosen.some((i) => i < 0 || i >= opts.length)) return refuse(`There is no choice ${chosen.find((i) => i < 0 || i >= opts.length)! + 1} here.`)
  if (!chosen.length) return refuse(screen === 'moves' ? 'That reply names none of the moves on offer. Pick one by its number.' : 'That reply names none of the choices on offer. Pick by number.')
  if (!MULTI.includes(screen) && chosen.length > 1) return refuse('That reply names more than one choice. Pick one.')

  const acts = chosen.map((i) => opts[i].act)
  if (MULTI.includes(screen)) {
    if (screen === 'q6') {
      const ids = acts.map((a) => (a as { id: ReservationId | 'none' }).id)
      if (ids.includes('none') && ids.length > 1) return refuse('"None of these" goes alone. Pick it, or pick the reservations you have.')
      return event(state, { type: 'tend', key: 'q6', reservations: ids.includes('none') ? 'none' : (ids as ReservationId[]) }, { asking: undefined })
    }
    return event(state, { type: 'tend', key: screen as 'q2' | 'q4', elements: acts.map((a) => (a as { el: Element }).el) }, { asking: undefined })
  }
  const act = acts[0]
  switch (act.k) {
    case 'plant': {
      const round = state.rounds.length + 1
      const step = apply(replay(barIdOf(round), []).session, { id: 'e1', type: 'plant', barId: barIdOf(round) })
      if (!step.ok) return refuse(step.refusal)
      return { state: { rounds: [...state.rounds, { events: [{ id: 'e1', type: 'plant', barId: barIdOf(round) }] }] } }
    }
    case 'skipQ5': return { state: patch(state, { skippedQ5: true }) }
    case 'ask': return { state: patch(state, { asking: act.q }) }
    case 'keep': return { state: patch(state, { rechoose: undefined }) }
    case 'rechoose': return { state: patch(state, { rechoose: true }) }
    case 'move': return event(state, { type: 'choose_move', moveId: act.id }, { rechoose: undefined })
    case 'out': return event(state, { type: 'confirm', outcome: act.id }, {})
    default: return refuse('That reply names none of the choices on offer. Pick by number.')
  }
}

function answer(state: PlayState, screen: Screen, s: CultivationSession, text: string): Said {
  if (screen === 'q1' || screen === 'q3') return event(state, { type: 'tend', key: screen, text }, {})
  if (screen === 'q5') return event(state, { type: 'tend', key: 'q5', objects: { [q5Open(s)[0]]: text } }, {})
  return event(state, { type: 'practice', observation: text }, {})
}

type NewEvent = CultivationEvent extends infer E ? (E extends { id: string } ? Omit<E, 'id'> : never) : never

function event(state: PlayState, ev: NewEvent, flags: Partial<PlayRound>): Said {
  const r = state.rounds[state.rounds.length - 1]
  const full = { ...ev, id: `e${r.events.length + 1}` } as CultivationEvent
  const step = apply(sessionOf(state)!, full)
  if (!step.ok) return { state, error: step.refusal }
  return { state: patch(state, { ...flags, events: [...r.events, full] }) }
}

function patch(state: PlayState, flags: Partial<PlayRound>): PlayState {
  const rounds = state.rounds.slice()
  const r = { ...rounds[rounds.length - 1], ...flags }
  for (const k of Object.keys(r) as (keyof PlayRound)[]) if (r[k] === undefined) delete r[k]
  rounds[rounds.length - 1] = r
  return { rounds }
}
