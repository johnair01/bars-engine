/**
 * @file "What's next?" as one answer (ticket cmy26y3fo0r9d9o99w6mcv6k5): one act for him, one for whoever asks.
 * @description A fixed ladder, not a score, so anyone can check why a line was picked. For the caller: finish the loop
 * they already hold; check a hold whose named block has cleared; take the ready ticket that makes the most other work
 * ready. For him: the top open decision. Whatever was not read is named. It claims, lifts and answers nothing.
 *
 * Pure: the same snapshot always answers the same words. Reading the store is whats-next-db.ts's job.
 */
import type { Pull } from './pr-state'
import { bottlenecks } from './bottlenecks'
import { rateLine, type DayRate } from './vibeulon-rate'

export interface NextSnapshot {
  /** The caller's own open loops, oldest first. */
  loops: { ticketId: string; title: string; stage: string }[]
  /** Held tickets, oldest first, with the words that say why each rests. */
  held: { id: string; title: string; why: string }[]
  /** Ready tickets the caller's lane could claim, oldest first. */
  ready: { id: string; title: string; goal: boolean }[]
  /** `blocks` links, and the state of every node at either end: false is finished, null is unknown. */
  blocks: { from: string; to: string }[]
  open: (node: string) => boolean | null
  /** Held tickets the graph already shows as waiting on finished work only. */
  blockersDone: string[]
  pulls: Pull[]
  decision: { id: string; title: string; ask: string } | null
  /** His reports per logged move, yesterday then today. */
  rates?: DayRate[]
  /** What this call did not read, in plain words. */
  unread: string[]
}

export interface Move {
  do: string
  why: string
  blockedBy: string | null
  /** The node to open: `ticket:<id>` or `row:<id>`. */
  ref: string
}

export interface NextAnswer { yours: Move | null; mine: Move | null; rates: DayRate[]; unseen: string[]; text: string }

const WAITS = /not (?:yet )?merged|until\b.{0,60}?(?:merge|ship)|after\b.{0,60}?(?:merge|ship)|\bwaits? (?:on|for)\b|\bstill (?:all )?open\b|open with ship-next|once\b.{0,60}?(?:merge|ship)/i
const NAMED = /\b(bars-engine|bars|council|six-faces-council)\s+(?:PR\s*)?((?:#\d{2,5}(?:\s*[/,]\s*)?)+)/gi

/** The pull requests a hold says it waits on. A number with no repo word beside it is left alone rather than guessed. */
export function waitedPulls(why: string): string[] {
  if (!WAITS.test(why)) return []
  const nodes = new Set<string>()
  for (const m of why.matchAll(NAMED)) {
    const repo = m[1].toLowerCase().startsWith('bars') ? 'johnair01/bars-engine' : 'wendell-britt/six-faces-council'
    for (const n of m[2].match(/\d+/g) ?? []) nodes.add(`pr:${repo}#${n}`)
  }
  return [...nodes]
}

const short = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > 90 ? `${t.slice(0, 89)}…` : t
}
const pullName = (node: string) => node.replace(/^pr:[\w.-]+\//, '')

function mine(s: NextSnapshot, unseen: string[]): Move | null {
  const loop = s.loops[0]
  if (loop) return { do: `Finish "${short(loop.title)}".`, why: `You hold its loop at ${loop.stage}.`, blockedBy: null, ref: `ticket:${loop.ticketId}` }

  const pulls = new Map(s.pulls.map(p => [p.node, p]))
  const unreadHolds: string[] = []
  let cleared: Move | null = null
  for (const t of s.held) {
    const check = (why: string): Move => ({ do: `Check the hold on "${short(t.title)}".`, why, blockedBy: null, ref: `ticket:${t.id}` })
    if (s.blockersDone.includes(t.id)) { cleared ??= check('Everything the graph says it waits on is finished.'); continue }
    const waits = waitedPulls(t.why)
    if (!waits.length) continue
    const read = waits.map(n => pulls.get(n))
    if (read.some(p => !p || p.unread)) { unreadHolds.push(`${waits.map(pullName).join(', ')} (ticket ${t.id})`); continue }
    if (read.every(p => p!.merged)) cleared ??= check(`${waits.map(pullName).join(', ')} merged, and it was waiting on that.`)
  }
  if (unreadHolds.length) {
    const more = unreadHolds.length > 5 ? `, and ${unreadHolds.length - 5} more` : ''
    unseen.push(`Pull requests that ${unreadHolds.length} held tickets wait on. Read them with your own GitHub tools: ${unreadHolds.slice(0, 5).join('; ')}${more}.`)
  }
  if (cleared) return cleared

  const rank = bottlenecks(s.blocks, s.open).bottlenecks
  const ready = new Map(s.ready.map(t => [`ticket:${t.id}`, t]))
  const top = rank.find(b => b.ready && ready.has(b.node))
  if (top) {
    const n = top.readies.length
    return { do: `Take "${short(ready.get(top.node)!.title)}".`, why: n ? `Finishing it makes ${n} more ready.` : `${top.reach} others wait behind it.`, blockedBy: null, ref: top.node }
  }
  const blocked = new Set(rank.flatMap(b => b.open === false ? [] : s.blocks.filter(e => e.from === b.node).map(e => e.to)))
  const oldest = s.ready.find(t => t.goal && !blocked.has(`ticket:${t.id}`))
  return oldest ? { do: `Take "${short(oldest.title)}".`, why: 'Nothing ready unblocks other work, so the oldest with a goal goes first.', blockedBy: null, ref: `ticket:${oldest.id}` } : null
}

export function whatsNext(s: NextSnapshot): NextAnswer {
  const unseen = [...s.unread]
  const own = mine(s, unseen)
  const yours: Move | null = s.decision
    ? { do: `Answer "${short(s.decision.title || s.decision.ask)}".`, why: 'It is the top open decision.', blockedBy: null, ref: `row:${s.decision.id}` }
    : null
  const line = (who: string, m: Move | null, none: string) => m ? `${who}: ${m.do} ${m.why}` : `${who}: ${none}`
  const text = [
    line('His', yours, 'no open decision was found.'),
    line('Yours', own, 'nothing is ready to take.'),
    ...(s.rates ?? []).map(rateLine),
    ...(unseen.length ? ['Not read:', ...unseen.map(u => `- ${u}`)] : []),
  ].join('\n')
  return { yours, mine: own, rates: s.rates ?? [], unseen, text }
}
