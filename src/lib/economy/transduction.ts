/**
 * Transduction Foundry 001, first-build rules (pure, no database, no clock).
 * Spec: store record council/research/transduction-foundry-001 (rulings tf001-seat-gift-2 A, 2026-12-12).
 *
 * Rule 1, no gifts: a seat comes only from an earned coin (path "play") or an outside pass
 * (path "access-pass"). There is no gift path; any other path is refused.
 * Rule 2, day limit first: at most three paying events per player per day pay. The fourth pays
 * nothing, and the shift is still recorded. The day counter ships with the first build
 * (migration), so the limit holds from day one.
 */

export const DAILY_PAYING_EVENT_LIMIT = 3
const TIER = [0, 1, 2, 2, 3, 3] as const
const CAP_BY_CAPACITY: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 3 }

export type SeatPath = 'play' | 'access-pass'
export const SEAT_PATHS: readonly SeatPath[] = ['play', 'access-pass']

export type TransductionEvent = {
  key: string
  day: string
  initialCharge: number | null
  satisfiedIntensity: number | null
  feltShift: boolean
  capacity: number
  verifiedBy?: string
}

export type TransductionState = {
  seen: Record<string, boolean>
  /** Paying events counted per day. This is the day counter the migration stores. */
  today: Record<string, number>
  coins: { spent: boolean }[]
  seats: Record<string, { path: SeatPath }>
}

export function newState(): TransductionState {
  return { seen: {}, today: {}, coins: [], seats: {} }
}

function transformed(ev: TransductionEvent): number {
  if (ev.initialCharge == null || ev.satisfiedIntensity == null) return 1
  return Math.max(0, Math.min(ev.initialCharge, ev.satisfiedIntensity))
}

export function yieldCoins(ev: TransductionEvent, s: TransductionState): { coins: number; why: string } {
  if (!ev.feltShift) return { coins: 0, why: 'no felt shift' }
  if (ev.verifiedBy && ev.verifiedBy !== 'self') return { coins: 0, why: 'only the player can affirm a shift' }
  if (s.seen[ev.key]) return { coins: 0, why: 'duplicate source' }
  if ((s.today[ev.day] || 0) >= DAILY_PAYING_EVENT_LIMIT) return { coins: 0, why: 'daily limit reached' }
  const raw = TIER[Math.min(5, Math.max(0, transformed(ev)))]
  const cap = CAP_BY_CAPACITY[ev.capacity] || 1
  return { coins: raw === 0 ? 0 : Math.max(1, Math.min(raw, cap)), why: 'bounded yield' }
}

export function refine(s: TransductionState, ev: TransductionEvent) {
  const r = yieldCoins(ev, s)
  if (r.coins > 0) {
    s.today[ev.day] = (s.today[ev.day] || 0) + 1
    s.seen[ev.key] = true
    for (let i = 0; i < r.coins; i++) s.coins.push({ spent: false })
  }
  return r
}

/** Grants one seat on one tree. `path` is untyped on purpose: a caller can send anything, and only two paths work. */
export function grantSeat(s: TransductionState, tree: string, path: string): { ok: boolean; why?: string } {
  if (!SEAT_PATHS.includes(path as SeatPath)) return { ok: false, why: 'no such path; seats cannot be gifted' }
  if (s.seats[tree]) return { ok: false, why: 'tree already has a seat' }
  if (path === 'play') {
    const coin = s.coins.find((c) => !c.spent)
    if (!coin) return { ok: false, why: 'no coin to spend' }
    coin.spent = true
  }
  s.seats[tree] = { path: path as SeatPath }
  return { ok: true }
}
