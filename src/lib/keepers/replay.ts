/**
 * One keeper plays a real ticket's logged moves on its own farm. Ticket cmy3mubrw0sxz9o99lo5jhytf.
 *
 * Each frame of the ticket is one BAR. Its first Wake Up plants it. Open Up, Clean Up, Grow Up and a later Wake Up water
 * it, and Show Up ripens it. Closing the ticket picks the ticket's own BAR, so work that is shown and not closed stays
 * ripe on the plant. A child frame's BAR has nothing further to close, so its Show Up picks it. A Show Up that says how far
 * it reached waters the BAR until it says ripened, and a child's is picked only when it says picked.
 *
 * Every farm act goes through src/lib/between/farm.ts, and the ticket's state is never used to choose an act: it says
 * when the pick is tried, and the farm says whether the BAR can be picked. Pure: no clock, network or store. The keeper
 * claims nothing and mints nothing. Days are UTC days, as the board's move ids are.
 */
import * as F from '../between/farm'
import { ledgerEntry } from '../board/move-log'
import { frameOf, LEGACY_FRAME, MOVE_LABEL, ROOT_FRAME, type Move, type Stage } from '../board/move-rules'

export type LoggedMove = { move: Move; frame: string; at: string; reached?: Stage }
export type RealTicket = { id: string; title: string; state: string; doneAt: string | null; moves: LoggedMove[] }
export type Ending = 'picked' | 'ripe' | 'growing' | 'weeded' | 'never planted'
export type Replay = {
  ticket: string; title: string; state: string; moves: number
  /** Where the ticket's own BAR ended. */
  ending: Ending
  /** True when the BAR is picked exactly when the ticket is done. */
  matches: boolean
  /** Moves the farm would not take as an act, by its own reason. They are findings about the farm, not faults in the run. */
  refused: { day: string; what: string; why: string }[]
  /** Moves logged before the board's current rules. They carry no frame, so they are counted and not played. */
  oldMoves: number
  daysPlayed: number; manaLeft: number
  broke: string[]; log: string[]
}

/** Read the moves out of the board's records. A record that names another ticket is left out. */
export function movesFrom(ticket: string, records: Record<string, unknown>): LoggedMove[] {
  return Object.entries(records).flatMap(([id, data]) => {
    const p = (data as { provenance?: { ticket?: unknown; at?: unknown } } | null)?.provenance
    if (String(p?.ticket ?? '').replace(/^ticket:/, '') !== ticket) return []
    const entry = ledgerEntry(data)
    if (!entry) return []
    if (typeof p?.at !== 'string' || !Number.isFinite(Date.parse(p.at))) throw new Error(`${id} has no readable time`)
    return [{ move: entry.move as Move, frame: frameOf(entry), at: new Date(p.at).toISOString(), ...(entry.reached ? { reached: entry.reached } : {}) }]
  }).sort((a, b) => a.at.localeCompare(b.at))
}

/** A Show Up ripens its BAR unless it says it only planted or watered it. */
const ripens = (m: LoggedMove) => m.move === 'showUp' && m.reached !== 'planted' && m.reached !== 'watered'
const dayOf = (at: string) => at.slice(0, 10)

export function replayTicket(t: RealTicket, asOf: string): Replay {
  const log: string[] = [], broke: string[] = [], refused: Replay['refused'] = []
  let farm = F.newFarm()
  const barOf = (frame: string) => (frame === ROOT_FRAME ? `ticket:${t.id}` : frame)
  const root = barOf(ROOT_FRAME)
  const slotOf = (bar: string) => Object.keys(farm.slots).find((k) => farm.slots[k].plant?.barId === bar)
  const done = t.state === 'done'

  const played = t.moves.filter((m) => m.frame !== LEGACY_FRAME)
  const oldMoves = t.moves.length - played.length
  const events: { at: string; move?: LoggedMove }[] = played.map((move) => ({ at: move.at, move }))
  if (done) {
    if (!t.doneAt) throw new Error(`${t.id} is done and has no closing time`)
    events.push({ at: new Date(t.doneAt).toISOString() })
  }
  // A move logged at the closing minute comes before the close.
  events.sort((a, b) => a.at.localeCompare(b.at) || Number(!a.move) - Number(!b.move))

  const pick = (bar: string, today: string) => {
    const slot = slotOf(bar)
    const r = slot === undefined ? null : F.pick(farm, Number(slot), today)
    if (!r?.ok) return refused.push({ day: today, what: `Pick ${bar}`, why: r?.why ?? 'It was never planted' })
    farm = F.credit(r.farm, r.mint, today) // the farm's own next-day mana; no vibeulon is stored
    log.push(`${today} picked ${bar}`)
  }

  for (const { at, move } of events) {
    const today = dayOf(at)
    farm = F.settle(farm, today)
    if (!move) { log.push(`${today} the ticket closed`); pick(root, today); continue }
    const bar = barOf(move.frame), name = `${MOVE_LABEL[move.move]} on ${bar}`
    const no = (why = '') => refused.push({ day: today, what: name, why })
    const slot = slotOf(bar)

    if (slot === undefined) {
      if (farm.harvests.some((h) => h.fromBarId === bar)) { no('Its BAR is already picked'); continue }
      if (move.move !== 'wakeUp') { no('Nothing was planted: no Wake Up came first'); continue }
      const bed = Object.keys(farm.slots).find((k) => farm.slots[k].state === 'tilled')
      const free = bed ?? String(Array.from({ length: F.SLOTS }, (_, i) => i).find((i) => !farm.slots[String(i)]))
      const r = F.tillAndPlant(farm, Number(free), bar, bar === root ? t.title : bar, at, today)
      if (!r.ok) { no(r.why); continue }
      farm = r.farm
      log.push(`${today} ${name}: planted in slot ${free}`)
      continue
    }

    const i = Number(slot)
    if (farm.slots[slot].state === 'weeded') {
      const r = F.reclear(farm, i, `Back with ${MOVE_LABEL[move.move]}`, today)
      if (!r.ok) { no(r.why); continue }
      farm = F.credit(r.farm, r.mint, today)
      log.push(`${today} ${name}: cleared the weeds, which waters it`)
      if (!ripens(move)) continue
    }
    if (ripens(move)) {
      if (!farm.slots[slot].plant?.ripe) {
        const r = F.ripen(farm, i, 'Show Up', today)
        if (!r.ok) { no(r.why); continue }
        farm = r.farm
        log.push(`${today} ${name}: ripe`)
      }
      if (bar !== root && move.reached !== 'ripened') pick(bar, today)
    } else {
      const r = F.water(farm, i, 'mana', today)
      if (!r.ok) { no(r.why); continue }
      farm = r.farm
      log.push(`${today} ${name}: watered`)
    }
  }
  farm = F.settle(farm, asOf)

  const slot = slotOf(root)
  const ending: Ending = farm.harvests.some((h) => h.fromBarId === root) ? 'picked'
    : slot === undefined ? 'never planted'
    : farm.slots[slot].plant!.ripe ? 'ripe'
    : farm.slots[slot].state === 'weeded' ? 'weeded' : 'growing'
  const matches = ending !== 'never planted' && (ending === 'picked') === done
  if (!matches) {
    broke.push(ending === 'never planted'
      ? `The ticket is ${t.state} and has no Wake Up to plant${oldMoves ? `; its ${oldMoves} moves are from before the board's current rules` : ''}`
      : `The ticket is ${t.state} and its BAR is ${ending}${done ? ': it closed with no Show Up' : ''}`)
  }
  if (farm.mana < 0) broke.push('Mana went under zero')
  return {
    ticket: t.id, title: t.title, state: t.state, moves: played.length, ending, matches, refused, oldMoves,
    daysPlayed: new Set(events.map((e) => dayOf(e.at))).size, manaLeft: farm.mana, broke, log,
  }
}
