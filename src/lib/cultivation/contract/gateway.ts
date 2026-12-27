/**
 * The Council Gateway's read-only view of the shared BAR cultivation contract (spec FR-010).
 * Design-time discovery only: the contract, the moves for a pair of element lists, and the sanitized fixture.
 * No player data is read or written here; player operations need their own authenticated API.
 */
import {
  CONTRACT, ELEMENTS, MOVES, applicableMoves, unreachedSatisfactions, practicePrompt, replay, publicView,
  type Element,
} from './index'
import { WORKSHOP_BAR_ID, WORKSHOP_TENDING, WORKSHOP_MOVE, workshopRefinement } from './fixtures'

export const CULTIVATION_TOOLS = ['get_bar_cultivation_contract', 'list_applicable_bar_moves', 'get_cultivation_fixture'] as const

export function getContract() {
  return { ...CONTRACT, moves: MOVES, moves_source: 'src/lib/quest-grammar/move-table.json (copy of six-faces-council schema/move-table.json)' }
}

function elementList(v: unknown): Element[] | { error: string } {
  if (!Array.isArray(v)) return { error: 'a list of elements: wood, fire, earth, metal, water' }
  const bad = v.find((x) => !ELEMENTS.includes(x as Element))
  if (bad !== undefined) return { error: `${String(bad)} is not one of wood, fire, earth, metal, water` }
  return v as Element[]
}

export function listApplicableMoves(args: Record<string, unknown>): object | { error: string } {
  const current = elementList(args.current)
  if ('error' in current) return { error: `current needs ${current.error}` }
  const desired = elementList(args.desired)
  if ('error' in desired) return { error: `desired needs ${desired.error}` }
  const learned = Array.isArray(args.learned) ? args.learned.filter((x): x is string => typeof x === 'string') : undefined
  const moves = applicableMoves({ current, desired, learned }).map((m) => ({ ...m, practice: practicePrompt(m.id) }))
  return {
    contractVersion: CONTRACT.version,
    moves,
    unreached: unreachedSatisfactions({ current, desired }),
    note: '`cost` is the family\'s proposed relative cost: control costs more than generative (Wendell, 2026-12-23) and no number is ruled yet. A move carries no charge, energy, price or reward number: those stay unknown until a player reports them. `steps` is the move table\'s state step, never a claimed shift. This contract mints nothing.',
  }
}

export function getFixture() {
  const outcomes = (['shift_confirmed', 'partial', 'no_shift', 'declined'] as const).map((o) => {
    const r = replay(WORKSHOP_BAR_ID, [...WORKSHOP_TENDING, ...workshopRefinement(o)])
    return { outcome: o, ok: r.ok, result: publicView(r.session) }
  })
  return {
    id: 'workshop',
    contractVersion: CONTRACT.version,
    sanitized: 'Every player line is an agent-written stand-in, not the playtest answers.',
    move: WORKSHOP_MOVE,
    practice: practicePrompt(WORKSHOP_MOVE),
    events: [...WORKSHOP_TENDING, ...workshopRefinement('shift_confirmed')],
    outcomes,
  }
}
