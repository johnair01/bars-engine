/**
 * @file "What's next?" as one answer (ticket cmy26y3fo0r9d9o99w6mcv6k5): one act for him, one for whoever asks.
 * @description A fixed ladder, not a score, so anyone can check why a line was picked. For the caller: finish the loop
 * they already hold; check a hold whose named block has cleared, or whose own change has merged; take the ready ticket
 * that makes the most other work ready. A closed ticket clears a hold only when its change is shown to have landed. A due ship batch comes before the
 * holds. For him: the ship question, then a step past its date, then the top open decision. Whatever was not read is named. It claims, lifts and answers nothing.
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
  /** The result of each closed ticket a held ticket waits on, by `ticket:<id>`. */
  results?: Record<string, string>
  /** The pull requests each held ticket was built by, by ticket id. */
  own?: Record<string, string[]>
  pulls: Pull[]
  decision: { id: string; title: string; ask: string } | null
  /** His reports per logged move, yesterday then today. */
  rates?: DayRate[]
  /** Today, `YYYY-MM-DD` UTC. A step is past due when its date is before this. */
  today?: string
  /** His open steps. Absent when the list was not read. */
  steps?: { id: string; do: string; due: string }[]
  /** Open ship-next pull requests: how many count, and how many GitHub has not judged yet. Absent when not read. */
  queue?: { counted: number; waiting: number; unsure: number }
  /** The one open `Read ship batch <n>` ticket, if there is one. */
  batch?: { id: string; n: number; state: string; answered: boolean } | null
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

const URLS = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g
const NO_CODE = /\bno code change/i
const AWAITS_MERGE = /\bwaiting on merge\b:?([^.\n]*)/gi

/** Every pull request a text names, by link or by repo word and number. */
export function namedPulls(text: string): string[] {
  const nodes = new Set([...text.matchAll(URLS)].map(m => `pr:${m[1]}#${m[2]}`))
  for (const m of text.matchAll(NAMED)) {
    const repo = m[1].toLowerCase().startsWith('bars') ? 'johnair01/bars-engine' : 'wendell-britt/six-faces-council'
    for (const n of m[2].match(/\d+/g) ?? []) nodes.add(`pr:${repo}#${n}`)
  }
  return [...nodes]
}

/** The pull requests a held ticket's own work is in: what it was built by, and what its hold says awaits a merge. */
export const ownPulls = (why: string, builtBy: string[] = []) =>
  [...new Set([...builtBy, ...[...why.matchAll(AWAITS_MERGE)].flatMap(m => namedPulls(m[1]))])]

/** At least one merged, none still open, all of them read. A closed, unmerged one beside a merged one was replaced. */
function landed(nodes: string[], pulls: Map<string, Pull>): 'yes' | 'no' | 'unread' {
  const read = nodes.map(n => pulls.get(n))
  if (read.some(p => !p || p.unread)) return 'unread'
  return read.some(p => p!.merged) && !read.some(p => p!.state === 'open' && !p!.merged) ? 'yes' : 'no'
}

/** The pull requests a hold says it waits on. A number with no repo word beside it is left alone rather than guessed. */
export function waitedPulls(why: string): string[] {
  if (!WAITS.test(why)) return []
  return namedPulls(why.replace(URLS, ''))
}

const short = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > 90 ? `${t.slice(0, 89)}…` : t
}
const pullName = (node: string) => node.replace(/^pr:[\w.-]+\//, '')

/** Whether every closed ticket this hold waits on really delivered. Records keep the graph's own answer. */
function proof(s: NextSnapshot, id: string, pulls: Map<string, Pull>): { ok: true; read: string[] } | { ok: false; because: string } {
  const read: string[] = []
  for (const { from } of s.blocks.filter(e => e.to === `ticket:${id}` && e.from.startsWith('ticket:'))) {
    const result = s.results?.[from]
    if (result !== undefined && NO_CODE.test(result)) continue
    const named = namedPulls(result ?? '')
    const short = from.slice('ticket:'.length)
    if (!named.length) return { ok: false, because: `closed ticket ${short} names no pull request and does not say no code change was needed` }
    const got = landed(named, pulls)
    const names = named.map(pullName).join(', ')
    if (got === 'unread') return { ok: false, because: `${names}, named by closed ticket ${short}, could not be read` }
    if (got === 'no') return { ok: false, because: `${names}, named by closed ticket ${short}, has not merged` }
    read.push(...named.map(pullName))
  }
  return { ok: true, read }
}

const capped = (list: string[]) => `${list.slice(0, 5).join('; ')}${list.length > 5 ? `, and ${list.length - 5} more` : ''}`

/** The queue is due at this many, the same number scripts/ship-queue.py holds. */
export const SHIP_THRESHOLD = 5

function ship(s: NextSnapshot): Move | null {
  const b = s.batch
  if (b?.state === 'ready') return b.answered
    ? { do: `Ship batch ${b.n}.`, why: 'He answered its ship question.', blockedBy: null, ref: `ticket:${b.id}` }
    : { do: `Read ship batch ${b.n}.`, why: 'It is full and nobody holds it.', blockedBy: null, ref: `ticket:${b.id}` }
  if (b?.state === 'held' && b.answered)
    return { do: `Continue ship batch ${b.n} from its saved answer and close its carrier when its checks pass.`,
      why: 'He already answered its ship question.', blockedBy: null, ref: `ticket:${b.id}` }
  if (b === null && s.queue && s.queue.counted >= SHIP_THRESHOLD)
    return { do: 'File and read the next ship batch: python3 scripts/ship-queue.py --join.', why: `${s.queue.counted} finished changes wait in the queue.`, blockedBy: null, ref: 'queue' }
  return null
}

const pastDue = (s: NextSnapshot) => (s.steps ?? []).filter(t => t.due && s.today && t.due < s.today).sort((a, b) => a.due.localeCompare(b.due))

function his(s: NextSnapshot): Move | null {
  if (s.batch?.state === 'held' && !s.batch.answered)
    return { do: `Answer the ship question for batch ${s.batch.n}.`, why: 'Finished work waits on it.', blockedBy: null, ref: `row:ship-batch-${s.batch.n}` }
  const late = pastDue(s)[0]
  if (late) return { do: `Do your step "${short(late.do)}".`, why: `It was due ${late.due}.`, blockedBy: null, ref: `step:${late.id}` }
  return s.decision
    ? { do: `Answer "${short(s.decision.title || s.decision.ask)}".`, why: 'It is the top open decision.', blockedBy: null, ref: `row:${s.decision.id}` }
    : null
}

function queueLine(s: NextSnapshot): string[] {
  if (!s.queue) return []
  const { counted, waiting, unsure } = s.queue
  const parts = [`${counted} of ${SHIP_THRESHOLD} count`, waiting ? `${waiting} labelled do not` : '', unsure ? `GitHub has not judged ${unsure}` : '',
    s.batch ? `batch ${s.batch.n} is ${s.batch.state}` : '']
  return [`Ship queue: ${parts.filter(Boolean).join(', ')}.`]
}

function stepsLine(s: NextSnapshot): string[] {
  if (!s.steps) return []
  const late = pastDue(s).length
  const next = s.steps.filter(t => t.due && s.today && t.due >= s.today).sort((a, b) => a.due.localeCompare(b.due))[0]
  return [`His steps: ${s.steps.length} open, ${late} past due${next ? `; next due ${next.due}: "${short(next.do)}"` : ''}.`]
}

function mine(s: NextSnapshot, unseen: string[]): Move | null {
  const loop = s.loops[0]
  if (loop) return { do: `Finish "${short(loop.title)}".`, why: `You hold its loop at ${loop.stage}.`, blockedBy: null, ref: `ticket:${loop.ticketId}` }
  const due = ship(s)
  if (due) return due

  const pulls = new Map(s.pulls.map(p => [p.node, p]))
  const unreadHolds: string[] = []
  const unproven: string[] = []
  let unreadOwn = 0
  let cleared: Move | null = null
  for (const t of s.held) {
    const check = (why: string): Move => ({ do: `Check the hold on "${short(t.title)}".`, why, blockedBy: null, ref: `ticket:${t.id}` })
    const own = ownPulls(t.why, s.own?.[t.id])
    const shipped = own.length ? landed(own, pulls) : 'no'
    if (shipped === 'unread') unreadOwn++
    if (shipped === 'yes') {
      cleared ??= { do: `Close "${short(t.title)}", or write what is left.`, why: `It shipped: ${own.map(pullName).join(', ')} merged and it is waiting to be closed.`, blockedBy: null, ref: `ticket:${t.id}` }
      continue
    }
    if (s.blockersDone.includes(t.id)) {
      const p = proof(s, t.id, pulls)
      if (p.ok) cleared ??= check(p.read.length ? `What it waits on is finished, and ${p.read.join(', ')} merged.` : 'Everything the graph says it waits on is finished.')
      else unproven.push(`"${short(t.title)}" (ticket ${t.id}): ${p.because}`)
      continue
    }
    const waits = waitedPulls(t.why)
    if (!waits.length) continue
    const read = waits.map(n => pulls.get(n))
    if (read.some(p => !p || p.unread)) { unreadHolds.push(`${waits.map(pullName).join(', ')} (ticket ${t.id})`); continue }
    if (read.every(p => p!.merged)) cleared ??= check(`${waits.map(pullName).join(', ')} merged, and it was waiting on that.`)
  }
  if (unproven.length) unseen.push(`Holds not called clear, though the ticket they wait on is closed: ${capped(unproven)}.`)
  if (unreadOwn) unseen.push(`Whether ${unreadOwn} held tickets' own pull requests merged.`)
  if (unreadHolds.length) {
    const why = s.pulls.find(p => p.unread)?.unread
    unseen.push(`Pull requests that ${unreadHolds.length} held tickets wait on${why ? ` (${why})` : ''}. Read them with your own GitHub tools: ${capped(unreadHolds)}.`)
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
  const yours = his(s)
  const line = (who: string, m: Move | null, none: string) => m ? `${who}: ${m.do} ${m.why} ${m.blockedBy ? `Blocked by ${m.blockedBy}.` : 'Nothing blocks it.'}` : `${who}: ${none}`
  const text = [
    line('His', yours, 'no open decision was found.'),
    line('Yours', own, 'nothing is ready to take.'),
    ...queueLine(s),
    ...stepsLine(s),
    ...(s.rates ?? []).map(rateLine),
    ...(unseen.length ? ['Not read:', ...unseen.map(u => `- ${u}`)] : []),
  ].join('\n')
  return { yours, mine: own, rates: s.rates ?? [], unseen, text }
}
