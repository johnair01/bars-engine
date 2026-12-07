/**
 * The Patreon demo's launch-day funnel (council ticket cmxcbn4hx00ieukmnq6pt9znm). The demo page tells the server each time a
 * guest first reaches a step. A step counts once per guest: the table's key is (hash of the guest's return code, step), so a
 * reload or a second tap never adds a second. No name, text, IP or Player id is stored. Pure helpers only, so vitest runs them.
 */
import { createHash } from 'node:crypto'

export const FUNNEL_STEPS = [
  { key: 'opened', label: 'Opened the demo' },
  { key: 'body', label: 'Picked a body' },
  { key: 'named', label: 'Named a stuck thing' },
  { key: 'planted', label: 'Planted' },
  { key: 'tended', label: 'Tended' },
  { key: 'chapter1', label: 'Reached Chapter 1' },
  { key: 'contribute', label: 'Tapped Contribute on Patreon' },
] as const

export type FunnelStepKey = (typeof FUNNEL_STEPS)[number]['key']

export const STEP_KEYS: string[] = FUNNEL_STEPS.map((s) => s.key)

export function isStepKey(x: unknown): x is FunnelStepKey {
  return typeof x === 'string' && STEP_KEYS.includes(x)
}

/** One-way hash of the guest's return code, so the event table never holds a code that could resume a save. */
export function hashGuest(code: string): string {
  return createHash('sha256').update('patreon-demo-event:' + code).digest('hex').slice(0, 32)
}

export type FunnelRow = {
  key: FunnelStepKey
  label: string
  today: number
  total: number
  /** Share of the people who opened the demo who reached this step, 0 to 100. */
  pctOfOpened: number
  /** Share of the people who reached the step before this one who reached this one, 0 to 100 (null for the first step). */
  pctOfPrev: number | null
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0)

/** Turns per-step counts into the funnel table. Missing steps count zero. */
export function buildFunnel(today: Record<string, number>, total: Record<string, number>): FunnelRow[] {
  const opened = total.opened ?? 0
  return FUNNEL_STEPS.map((s, i) => {
    const t = total[s.key] ?? 0
    const prev = i === 0 ? null : total[FUNNEL_STEPS[i - 1].key] ?? 0
    return { key: s.key, label: s.label, today: today[s.key] ?? 0, total: t, pctOfOpened: pct(t, opened), pctOfPrev: prev === null ? null : pct(t, prev) }
  })
}

/** Midnight at the start of the given instant's day in Pacific time (Wendell's day), as a Date. */
export function startOfPacificDay(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  const sinceMidnightMs = ((g('hour') * 60 + g('minute')) * 60 + g('second')) * 1000 + now.getMilliseconds()
  return new Date(now.getTime() - sinceMidnightMs)
}
