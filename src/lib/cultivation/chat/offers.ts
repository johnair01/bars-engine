/**
 * The chat-played core loop's offers (spec kit .specify/specs/chat-core-loop, FR-007). From one cultivation session,
 * the numbered moves a player may pick next. Pure and deterministic: the same session gives the same offers in the same
 * order, so every chat client shows the same list. Every offer comes from the BAR cultivation contract: plant, the six
 * UNPACKING_QUESTIONS, the moves list_applicable_bar_moves answers (same order), practice, the four outcomes.
 */
import { UNPACKING_QUESTIONS } from '@/lib/quest-grammar/unpacking-constants'
import {
  CONTRACT, applicableMoves, elementDef, moveById, practicePrompt, type CultivationSession, type Element,
} from '../contract'

/** What words a pick needs after its number. */
export type Needs = 'none' | 'text' | 'feelings-want' | 'feelings-now' | 'insight' | 'reservations'

export interface Offer {
  /** Stable id a reply may name instead of the number, e.g. `plant`, `q2`, `water_wood`, `partial`. */
  id: string
  kind: 'plant' | 'tend' | 'choose_move' | 'practice' | 'confirm'
  /** The line the player sees, without its number. */
  line: string
  needs: Needs
  /** q5 only: the chosen feeling this insight answers, e.g. `dissatisfied:fire`. */
  objectKey?: string
  /**
   * The artifactType this move manufactures (inheritance-requirements PROFILES). Null for every loop move: the loop
   * makes no governed artifact. A move that ever names one finishes only through the inheritance gate (play.ts).
   */
  manufactures: string | null
}

const Q = Object.fromEntries(UNPACKING_QUESTIONS.map((q) => [q.key, q])) as Record<(typeof UNPACKING_QUESTIONS)[number]['key'], (typeof UNPACKING_QUESTIONS)[number]>

/** A chosen feeling's name as the player sees it: "Frustration (fire)". */
export const feelingName = (el: Element, state: 'satisfied' | 'dissatisfied') => `${elementDef(el)[state].name} (${el})`

/** The q5 keys the player can still answer: one per chosen feeling, wanted first, in the order they were picked. */
export function openInsights(s: CultivationSession): string[] {
  const keys = [
    ...(s.authored.desiredSatisfactions ?? []).map((e) => `satisfied:${e}`),
    ...(s.authored.currentDissatisfactions ?? []).map((e) => `dissatisfied:${e}`),
  ]
  return keys.filter((k) => !(s.authored.emotionalObjects ?? {})[k])
}

const NEEDS: Record<string, Needs> = { q1: 'text', q2: 'feelings-want', q3: 'text', q4: 'feelings-now', q6: 'reservations' }

function tendOffers(s: CultivationSession): Offer[] {
  const out: Offer[] = []
  for (const key of ['q1', 'q2', 'q3', 'q4'] as const) {
    if (s.derived.answered.includes(key)) continue
    out.push({ id: key, kind: 'tend', line: `Answer: ${Q[key].label}`, needs: NEEDS[key], manufactures: null })
  }
  for (const k of openInsights(s)) {
    const [state, el] = k.split(':') as ['satisfied' | 'dissatisfied', Element]
    out.push({ id: `q5:${el}:${state === 'satisfied' ? 'want' : 'now'}`, kind: 'tend', objectKey: k, needs: 'insight', manufactures: null,
      line: `Answer for ${feelingName(el, state)}: ${Q.q5.label}` })
  }
  if (!s.derived.answered.includes('q6')) out.push({ id: 'q6', kind: 'tend', line: `Answer: ${Q.q6.label}`, needs: 'reservations', manufactures: null })
  return out
}

function chooseOffers(s: CultivationSession): Offer[] {
  const current = s.authored.currentDissatisfactions ?? []
  const desired = s.authored.desiredSatisfactions ?? []
  return applicableMoves({ current, desired }).map((m) => ({
    id: m.id, kind: 'choose_move' as const, needs: 'none' as const, manufactures: null,
    line: `Choose the move ${m.name}: from ${feelingName(m.from, 'dissatisfied')} toward ${feelingName(m.serves.toward, 'satisfied')}`,
  }))
}

/** The moves open now, in the order the player sees them. */
export function offersFor(s: CultivationSession): Offer[] {
  const d = s.derived
  switch (d.phase) {
    case 'seed':
      return [{ id: 'plant', kind: 'plant', line: 'Plant this BAR', needs: 'none', manufactures: null }]
    case 'planted':
    case 'tended':
      return [...tendOffers(s), ...chooseOffers(s)]
    case 'move_chosen': {
      const m = moveById(d.chosenMove!)!
      return [{ id: 'practice', kind: 'practice', needs: 'text', manufactures: null,
        line: `Practice ${m.name}. ${practicePrompt(m.id)} Then say what you noticed.` }]
    }
    case 'practiced':
      return CONTRACT.outcomes.map((o) => ({ id: o.id, kind: 'confirm' as const, line: o.says, needs: 'none' as const, manufactures: null }))
    case 'refined':
      return []
  }
}
