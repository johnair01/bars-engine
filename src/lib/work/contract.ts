/**
 * @file The ticket contract: what a lane must be told before it can work a ticket (council pass mcp-graph-1,
 * 2026-12-01, store records/mcp-graph-1_2026-12-01; Wendell: "Let's work those").
 * @description On 2026-12-01, 22 tickets sat ready in the freebuff lane, the oldest since 2026-11-16, and the freebuff
 * waker refused each with the same reason: "Missing: which repo; the files a lane may change; a brief with a goal and
 * what done looks like." A ticket carried only the rows it rests on, so the deck looked empty while it was full of
 * work no lane without the project's context could start. The contract names the four things, and the queue keeps a
 * ticket that lacks them out of the lanes with no project memory, so a lane that can read the record finishes it.
 */

/** What a lane is told: the repo it works in, the paths it may change, one sentence a check can test, the goal served. */
export interface TicketContract {
  repo?: string
  files?: string[]
  done?: string
  /** A LensGoal id (bars-engine /api/lenses/goals), e.g. `career-q1`. */
  goal?: string
  /** The milestone this ticket attempts, as a name or node id; it becomes `milestone:<name>` in the graph. */
  milestone?: string
}

/** The fields a lane without the project's context needs before it can start. `goal` is asked for, not required yet. */
export const CONTRACT_REQUIRED = ['repo', 'files', 'done'] as const
export type ContractField = 'repo' | 'files' | 'done' | 'goal'

/** Lanes with no project memory, which refuse a ticket that lacks the contract (the freebuff waker's refusals,
 * 2026-11-16 to 2026-12-01; DeepAI takes only plain builds). Claude, Zo and Calrunian read the record themselves. */
export const CONTRACT_LANES = ['freebuff', 'deepai'] as const
const needsContract = (l: string) => (CONTRACT_LANES as readonly string[]).includes(l)

const REPO = /^[\w.-]+\/[\w.-]+$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** A contract from loose input (a tool's arguments, a row's `contract`): strings trimmed, files split on commas. */
export function cleanContract(v: unknown): TicketContract {
  if (!v || typeof v !== 'object') return {}
  const o = v as Record<string, unknown>
  const files = (Array.isArray(o.files) ? o.files : typeof o.files === 'string' ? o.files.split(',') : [])
    .map(f => str(f, 300)).filter(Boolean).slice(0, 50)
  const out: TicketContract = {}
  const repo = str(o.repo, 200), done = str(o.done, 1000), goal = str(o.goal, 120), milestone = str(o.milestone, 200)
  if (repo) out.repo = repo
  if (files.length) out.files = files
  if (done) out.done = done
  if (goal) out.goal = goal
  if (milestone) out.milestone = milestone
  return out
}

/**
 * A contract written into a brief as `repo:`, `files:`, `done:` and `goal:` lines, so a `then` line on a board row can
 * carry one without a new field. Lines must start the line; anything else in the brief is left alone.
 */
export function contractFromBrief(brief: string): TicketContract {
  const found: Record<string, string> = {}
  for (const line of brief.split('\n')) {
    const m = line.match(/^\s*[-*]?\s*(repo|files|done|goal|milestone)\s*:\s*(.+)$/i)
    if (m && !found[m[1].toLowerCase()]) found[m[1].toLowerCase()] = m[2].replace(/`/g, '')
  }
  return cleanContract(found)
}

/** The ticket's contract: what its basis carries, filled from the brief's lines where the basis is silent. */
export function contractOf(basis: unknown, brief = ''): TicketContract {
  const held = cleanContract((basis as { contract?: unknown } | null)?.contract)
  return { ...contractFromBrief(brief), ...held }
}

/** The fields a contract lacks, required ones first, then `goal`. A repo that is not owner/name counts as missing. */
export function contractGaps(c: TicketContract): ContractField[] {
  const gaps: ContractField[] = []
  if (!c.repo || !REPO.test(c.repo)) gaps.push('repo')
  if (!c.files?.length) gaps.push('files')
  if (!c.done) gaps.push('done')
  if (!c.goal) gaps.push('goal')
  return gaps
}

/** True when every required field is there, so a lane without the project's context can start. */
export function contractComplete(c: TicketContract): boolean {
  const gaps = contractGaps(c)
  return CONTRACT_REQUIRED.every(f => !gaps.includes(f))
}

/** True when a lane may take a ticket with this contract. */
export function laneTakes(lane: string, c: TicketContract): boolean {
  return !needsContract(lane) || contractComplete(c)
}

/**
 * The lanes a ticket may enter: all of its order when the contract is complete; otherwise its order without the lanes
 * that need a contract, and Claude when nothing is left, so a ticket never waits in a lane that will refuse it.
 */
export function lanesForContract<L extends string>(lanes: L[], c: TicketContract): L[] {
  if (contractComplete(c)) return lanes
  const kept = lanes.filter(l => !needsContract(l))
  return kept.length ? kept : (['claude'] as L[])
}

/** One line a worker or the board can show: what the ticket lacks and who may take it meanwhile. */
export function contractLine(c: TicketContract): string {
  const gaps = contractGaps(c)
  if (!gaps.length) return 'Contract complete: any lane may take it.'
  const req = gaps.filter(g => g !== 'goal')
  const names: Record<ContractField, string> = {
    repo: 'the repo (owner/name)', files: 'the files a lane may change', done: 'what done looks like', goal: 'the goal it serves',
  }
  const lacks = `Lacks ${gaps.map(g => names[g]).join(', ')}.`
  return req.length ? `${lacks} Freebuff and DeepAI skip it until those are named.` : `${lacks} Any lane may take it.`
}

/**
 * The line a ticket's reader sees. A ticket another chat holds says that first: on 2027-01-01 read_ticket answered "any
 * lane may take it" for a claimed ticket, and a second chat built the same work.
 */
export function ticketLine(t: { state: string; claimedBy?: string | null; leaseUntil?: Date | null }, c: TicketContract, now = new Date()): string {
  const line = contractLine(c)
  if (t.state !== 'claimed' || (t.leaseUntil && t.leaseUntil <= now)) return line
  const until = t.leaseUntil ? ` until ${t.leaseUntil.toISOString().slice(0, 16)}Z unless it is renewed` : ''
  return `TAKEN: ${t.claimedBy ?? 'another chat'} is working on this${until}. If that is not this chat, build nothing for it here. `
    + 'Take another ticket with whats_next, or read this one again after the claim ends.'
}
