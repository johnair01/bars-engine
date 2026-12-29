/**
 * Shared BAR cultivation contract v0.1: one pure module every Calrunian surface inherits.
 * Spec: .specify/specs/shared-bar-cultivation/spec.md. Record: store `shared-bar-cultivation-contract-v0-1`.
 *
 * Planting, tending through the six unpacking questions, contextual Emotional Alchemy move resolution and the
 * player-confirmed refinement outcome. No database, no window, no language model: the same calls give the same answer
 * in a route, a page, a test or the Council Gateway. Moves, cycles and families are read from the move table, never copied.
 */
import contractJson from './bar-cultivation.json'
import moveTable from '../../quest-grammar/move-table.json'

export type Element = 'wood' | 'fire' | 'earth' | 'metal' | 'water'
export type SatisfactionState = 'dissatisfied' | 'neutral' | 'satisfied'
export type Family = 'transcend' | 'generative' | 'control'
export type ReservationId = 'not_good_enough' | 'not_worthy' | 'dont_belong' | 'insignificant' | 'not_ready' | 'not_capable'
export type OutcomeId = 'shift_confirmed' | 'partial' | 'no_shift' | 'declined'
export type Phase = 'seed' | 'planted' | 'tended' | 'move_chosen' | 'practiced' | 'refined'

export const CONTRACT = contractJson
export const CONTRACT_VERSION = contractJson.version
export const ELEMENTS: readonly Element[] = contractJson.elements.map((e) => e.element as Element)

type ElementDef = (typeof contractJson.elements)[number]
const BY_ELEMENT = Object.fromEntries(contractJson.elements.map((e) => [e.element, e])) as Record<Element, ElementDef>
const CHANNEL_ELEMENT = Object.fromEntries(moveTable.channels.map((c) => [c.id, c.element])) as Record<string, Element>

export function elementDef(el: Element): ElementDef {
  return BY_ELEMENT[el]
}

/** The element a feeling word names in the given state, or null. Every alias belongs to exactly one element and state. */
export function elementOfFeeling(word: string, state: 'satisfied' | 'dissatisfied'): Element | null {
  const w = word.trim().toLowerCase()
  if (!w) return null
  for (const e of contractJson.elements) {
    const s = e[state]
    if (s.name.toLowerCase() === w || s.aliases.includes(w)) return e.element as Element
  }
  return null
}

/* ---------------- moves ---------------- */

export interface ContractMove {
  id: string
  name: string
  family: Family
  from: Element
  to: Element
  /**
   * The satisfaction state this move's family steps to from each starting state, read from the move table: Transcend is
   * two steps, and Control raises one state toward satisfaction (Wendell, 2026-12-23). Null when the move is not offered
   * from that state. This is what the grammar says a step is, never a claim that the player shifted.
   */
  steps: Record<SatisfactionState, SatisfactionState | null>
  /** The family's proposed relative cost from the move table: Control costs more than Generative. */
  cost: number
}

export const MOVES: readonly ContractMove[] = moveTable.moves.map((m) => ({
  id: m.id,
  name: m.name,
  family: m.family as Family,
  from: CHANNEL_ELEMENT[m.from],
  to: CHANNEL_ELEMENT[m.to],
  steps: moveTable.families[m.family as Family].state as ContractMove['steps'],
  cost: moveTable.families[m.family as Family].cost as number,
}))

export function moveById(id: string): ContractMove | undefined {
  return MOVES.find((m) => m.id === id)
}

const FAMILY_ORDER: Record<Family, number> = { generative: 0, transcend: 1, control: 2 }

export interface ApplicableMove extends ContractMove {
  /** The dissatisfaction it starts from and the satisfaction it moves toward. */
  serves: { from: Element; toward: Element }
}

/**
 * The moves that start in an element the player feels now (q4) and land in an element they want (q2).
 * Deterministic order: by the player's own order of desired satisfactions, then family (generative, transcend,
 * control), then the order of their dissatisfactions. `learned`, when given, keeps only those move ids.
 */
export function applicableMoves(input: { current: Element[]; desired: Element[]; learned?: string[] }): ApplicableMove[] {
  const out: ApplicableMove[] = []
  for (const toward of input.desired) {
    const hits = MOVES.filter((m) => m.to === toward && input.current.includes(m.from))
      .filter((m) => !input.learned || input.learned.includes(m.id))
      .sort((a, b) => FAMILY_ORDER[a.family] - FAMILY_ORDER[b.family] || input.current.indexOf(a.from) - input.current.indexOf(b.from))
    for (const m of hits) if (!out.some((o) => o.id === m.id)) out.push({ ...m, serves: { from: m.from, toward } })
  }
  return out
}

/** The desired satisfactions no single move reaches from what the player feels now. */
export function unreachedSatisfactions(input: { current: Element[]; desired: Element[] }): Element[] {
  return input.desired.filter((d) => !MOVES.some((m) => m.to === d && input.current.includes(m.from)))
}

/** The question a move's practice asks, built from the two logics it joins (contract practice_prompt). */
export function practicePrompt(moveId: string): string | null {
  const m = moveById(moveId)
  if (!m) return null
  if (m.family === 'transcend') return BY_ELEMENT[m.to].logic.ask_satisfied.text
  return contractJson.practice_prompt.template
    .replace('{from.phrase_object}', BY_ELEMENT[m.from].logic.phrase_object)
    .replace('{to.phrase_relation}', BY_ELEMENT[m.to].logic.phrase_relation)
}

/* ---------------- the session: plant, tend, choose, practice, confirm ---------------- */

/** Player-authored meaning: their own words and picks. Private by default. */
export interface Authored {
  desiredCreation?: string
  desiredSatisfactions?: Element[]
  currentReality?: string
  currentDissatisfactions?: Element[]
  /** q5: one perception per chosen feeling, keyed `satisfied:wood`, `dissatisfied:water` and so on. */
  emotionalObjects?: Record<string, string>
  reservations?: ReservationId[] | 'none'
  observation?: string
}

/** System-derived metadata. Carries no player words. */
export interface Derived {
  contractVersion: string
  phase: Phase
  answered: string[]
  applicable: string[]
  chosenMove?: string
  outcome?: OutcomeId
  /** How much changed. Null means unknown: this session asks whether something moved, never how much, and no number is made up. */
  measuredChange: null
  /** Always false in v0.1: the contract mints nothing (mint.policy 'none'). */
  mintEligible: false
  /** The ids of the events already applied, so a retried event changes nothing. */
  seen: string[]
}

export interface CultivationSession {
  barId: string
  kind: 'inspiration'
  authored: Authored
  derived: Derived
}

export type CultivationEvent =
  | { id: string; type: 'plant'; barId: string }
  | { id: string; type: 'tend'; key: 'q1' | 'q3'; text: string }
  | { id: string; type: 'tend'; key: 'q2' | 'q4'; elements: Element[] }
  | { id: string; type: 'tend'; key: 'q5'; objects: Record<string, string> }
  | { id: string; type: 'tend'; key: 'q6'; reservations: ReservationId[] | 'none' }
  | { id: string; type: 'choose_move'; moveId: string }
  | { id: string; type: 'practice'; observation: string }
  | { id: string; type: 'confirm'; outcome: OutcomeId }

export type Step = { ok: true; session: CultivationSession } | { ok: false; session: CultivationSession; refusal: string }

const RESERVATION_IDS = contractJson.reservations.map((r) => r.id)
const OUTCOMES = Object.fromEntries(contractJson.outcomes.map((o) => [o.id, o]))

export function seed(barId: string): CultivationSession {
  return {
    barId,
    kind: 'inspiration',
    authored: {},
    derived: { contractVersion: CONTRACT_VERSION, phase: 'seed', answered: [], applicable: [], measuredChange: null, mintEligible: false, seen: [] },
  }
}

function recompute(s: CultivationSession): CultivationSession {
  const current = s.authored.currentDissatisfactions ?? []
  const desired = s.authored.desiredSatisfactions ?? []
  return { ...s, derived: { ...s.derived, applicable: applicableMoves({ current, desired }).map((m) => m.id) } }
}

function allowedObjectKeys(a: Authored): string[] {
  return [
    ...(a.desiredSatisfactions ?? []).map((e) => `satisfied:${e}`),
    ...(a.currentDissatisfactions ?? []).map((e) => `dissatisfied:${e}`),
  ]
}

/**
 * Apply one event. Pure: returns a new session. An event whose id was already applied returns the session unchanged
 * (a retry never counts twice). A refused event leaves the session as it was and says why.
 */
export function apply(s: CultivationSession, ev: CultivationEvent): Step {
  if (s.derived.seen.includes(ev.id)) return { ok: true, session: s }
  const no = (refusal: string): Step => ({ ok: false, session: s, refusal })
  const mark = (next: CultivationSession): Step => ({
    ok: true,
    session: { ...next, derived: { ...next.derived, seen: [...next.derived.seen, ev.id] } },
  })
  const d = s.derived

  switch (ev.type) {
    case 'plant':
      if (d.phase !== 'seed') return no('This BAR is already planted.')
      return mark({ ...s, barId: ev.barId, derived: { ...d, phase: 'planted' } })

    case 'tend': {
      if (d.phase === 'seed') return no('Plant the BAR before tending it.')
      if (d.phase === 'refined') return no('This cultivation is finished; start a new one to tend again.')
      const a: Authored = { ...s.authored }
      if (ev.key === 'q1' || ev.key === 'q3') {
        if (!ev.text.trim()) return no('An answer in your own words is needed.')
        if (ev.key === 'q1') a.desiredCreation = ev.text
        else a.currentReality = ev.text
      } else if (ev.key === 'q2' || ev.key === 'q4') {
        if (!ev.elements.length || ev.elements.some((e) => !ELEMENTS.includes(e))) return no('Pick one or more of the five feelings.')
        const unique = [...new Set(ev.elements)]
        if (ev.key === 'q2') a.desiredSatisfactions = unique
        else a.currentDissatisfactions = unique
        if (d.chosenMove) return no('A move is already chosen; finish or decline it before changing these feelings.')
      } else if (ev.key === 'q5') {
        const allowed = allowedObjectKeys(a)
        const bad = Object.keys(ev.objects).find((k) => !allowed.includes(k))
        if (bad) return no(`Answer q5 only for feelings you chose (${bad} was not chosen).`)
        a.emotionalObjects = { ...(a.emotionalObjects ?? {}), ...ev.objects }
      } else if ('reservations' in ev) {
        if (ev.reservations !== 'none' && ev.reservations.some((r) => !RESERVATION_IDS.includes(r))) return no('That reservation is not one of the six.')
        a.reservations = ev.reservations === 'none' ? 'none' : [...new Set(ev.reservations)]
      }
      const answered = d.answered.includes(ev.key) ? d.answered : [...d.answered, ev.key].sort()
      const phase: Phase = d.phase === 'planted' ? 'tended' : d.phase
      return mark(recompute({ ...s, authored: a, derived: { ...d, answered, phase } }))
    }

    case 'choose_move': {
      if (!(d.phase === 'tended' || d.phase === 'move_chosen')) return no('Tend the BAR through its feelings before choosing a move.')
      if (!d.applicable.includes(ev.moveId)) return no('That move does not start from a feeling you named and land on one you want.')
      return mark({ ...s, derived: { ...d, chosenMove: ev.moveId, phase: 'move_chosen' } })
    }

    case 'practice':
      if (d.phase !== 'move_chosen') return no('Choose a move before practicing it.')
      if (!ev.observation.trim()) return no('Say what you noticed, in your own words.')
      return mark({ ...s, authored: { ...s.authored, observation: ev.observation }, derived: { ...d, phase: 'practiced' } })

    case 'confirm': {
      if (d.phase !== 'practiced') return no('Practice the move before saying whether anything shifted.')
      const o = OUTCOMES[ev.outcome]
      if (!o) return no('That outcome is not one of the four.')
      return mark({ ...s, derived: { ...d, outcome: ev.outcome, phase: 'refined' } })
    }
  }
}

/** Apply events in order; stops at the first refusal. */
export function replay(barId: string, events: CultivationEvent[]): Step {
  let step: Step = { ok: true, session: seed(barId) }
  for (const ev of events) {
    step = apply(step.session, ev)
    if (!step.ok) return step
  }
  return step
}

/** What any other player, surface log or the Gateway may see: elements, ids, phase and outcome; never player words. */
export function publicView(s: CultivationSession) {
  return {
    barId: s.barId,
    kind: s.kind,
    contractVersion: s.derived.contractVersion,
    phase: s.derived.phase,
    desiredSatisfactions: s.authored.desiredSatisfactions ?? [],
    currentDissatisfactions: s.authored.currentDissatisfactions ?? [],
    reservationCount: s.authored.reservations === 'none' ? 0 : (s.authored.reservations?.length ?? 0),
    answered: s.derived.answered,
    applicable: s.derived.applicable,
    chosenMove: s.derived.chosenMove ?? null,
    outcome: s.derived.outcome ?? null,
    measuredChange: s.derived.measuredChange,
    mintEligible: s.derived.mintEligible,
  }
}

/** The move-engine attempt status an outcome writes (src/lib/charge-metabolism MoveAttemptStatus). */
export function attemptStatusFor(outcome: OutcomeId): string {
  return OUTCOMES[outcome].attempt_status
}
