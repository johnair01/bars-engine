/**
 * @file Vibeulons from his felt reports per logged move, for one day (ticket cmy288dtk0rew9o99cwkra6ns).
 * @description A round is one logged move. Only a player's own report counts: the colorless coin every agent BAR
 * is born with is not in this number. Days are UTC, as move record ids are.
 */

export interface AwardRow { at: string; vibeulons: number }
export interface DayRate { day: string; moves: number; reports: number; vibeulons: number; perMove: number | null }

const MOVE = /^move-.+-(?:wakeup|openup|cleanup|growup|showup)-(\d{4}-\d{2}-\d{2})/

export function dayRate(day: string, moveIds: string[], awards: AwardRow[]): DayRate {
  const moves = moveIds.filter(id => MOVE.exec(id)?.[1] === day).length
  const mine = awards.filter(a => a.at.startsWith(day))
  const vibeulons = mine.reduce((n, a) => n + a.vibeulons, 0)
  return { day, moves, reports: mine.length, vibeulons, perMove: moves ? Math.round((vibeulons / moves) * 100) / 100 : null }
}

/** One award record as a row, or null when it is not a player's report. */
export function awardRow(data: unknown): AwardRow | null {
  const p = (data as { provenance?: { charge?: { at?: unknown; reporter?: { kind?: unknown } }; vibeulons?: unknown } } | null)?.provenance
  const at = p?.charge?.at
  if (typeof at !== 'string' || p?.charge?.reporter?.kind !== 'player') return null
  return { at, vibeulons: Array.isArray(p.vibeulons) ? p.vibeulons.length : 0 }
}

export function rateLine(r: DayRate): string {
  const per = r.perMove === null ? 'no move was logged' : `${r.perMove} per move`
  return `${r.day}: ${r.vibeulons} vibeulons from ${r.reports} of his reports over ${r.moves} logged moves (${per})`
}
