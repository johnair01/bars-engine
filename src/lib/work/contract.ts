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
  const repo = str(o.repo, 200), done = str(o.done, 1000), goal = str(o.goal, 120)
  if (repo) out.repo = repo
  if (files.length) out.files = files
  if (done) out.done = done
  if (goal) out.goal = goal
  return out
}

/**
 * A contract written into a brief as `repo:`, `files:`, `done:` and `goal:` lines, so a `then` line on a board row can
 * carry one without a new field. Lines must start the line; anything else in the brief is left alone.
 */
export function contractFromBrief(brief: string): TicketContract {
  const found: Record<string, string> = {}
  for (const line of brief.split('\n')) {
    const m = line.match(/^\s*[-*]?\s*(repo|files|done|goal)\s*:\s*(.+)$/i)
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

/** A read-only projection of the existing queue. External evidence must be verified by
 * the caller: a ready state or a shared LensGoal alone is not campaign admission. */
export interface HumanStartChild {
  id: string
  title: string
  lane: string
  state: string
  brief: string
  basis: unknown
  campaign?: string
  prerequisites: 'verified' | 'blocked' | 'unknown'
  authority: 'verified' | 'blocked' | 'unknown'
}

export function freebuffLaunch(child: HumanStartChild) {
  const contract = contractOf(child.basis, child.brief)
  const gaps = contractGaps(contract)
  const blockers = [
    ...(child.lane !== 'freebuff' || child.state !== 'ready' ? ['not-ready-in-freebuff'] : []),
    ...gaps.map(g => 'missing-' + g),
    ...(child.prerequisites !== 'verified' ? ['prerequisites-' + child.prerequisites] : []),
    ...(child.authority !== 'verified' ? ['authority-' + child.authority] : []),
  ]
  const snapshot = { id: child.id, contract, campaign: child.campaign ?? null }
  return {
    ...snapshot,
    humanStartRequired: true as const,
    stage: child.lane === 'freebuff' && child.state === 'ready' ? 'awaiting-human-start' as const : 'not-staged' as const,
    executionAuthorized: false as const,
    state: blockers.length ? 'blocked' as const : 'awaiting-human-start' as const,
    blockers,
    prompt: [
      'Open Freebuff yourself. This is staged work, not a running agent.',
      'Read ticket ' + JSON.stringify(child.id) + ' and compare its current contract with this snapshot:',
      JSON.stringify(snapshot),
      'Read its original brief, ruling, provenance and graph prerequisites. Verify current ownership, capability, file scope and authorization; stop if anything is stale, blocked or unknown.',
      'Only after those checks pass, use work_begin with lane freebuff and this exact ticketId. Never claim on behalf of another session.',
      'Use the returned native work loop; preserve the child contract and separate evidence receipt. Do not widen scope, merge, mint or claim qualification without evidence.',
    ].join('\n'),
  }
}

// Conservative path collision: parent directories and any wildcard prefix overlap.
const scopePrefix = (path: string) => path.split(/[*?\[]/)[0].replace(/\/+$/, '')
export function scopesOverlap(a: string[], b: string[]) {
  return a.some(x => b.some(y => {
    const p = scopePrefix(x), q = scopePrefix(y)
    return !p || !q || p === q || p.startsWith(q + '/') || q.startsWith(p + '/')
      || (p !== x && q.startsWith(p)) || (q !== y && p.startsWith(q))
  }))
}

/** One proposed launch of existing children, never a new WorkTicket or a claim.
 * Threshold is an explicit caller choice; an empty/unknown campaign cannot batch.
 * Overlapping writers are left separate for coordination, not silently merged. */
export function freebuffBatch(children: HumanStartChild[], threshold: number) {
  if (!Number.isSafeInteger(threshold) || threshold < 2) throw new Error('explicit threshold >= 2 required')
  const ordered = [...children].sort((a, b) => a.id.localeCompare(b.id))
  const unique = new Set(ordered.map(c => c.id))
  if (unique.size !== ordered.length) throw new Error('duplicate child')
  const launches = ordered.map(freebuffLaunch)
  const groups: typeof launches[] = []
  for (const launch of launches) {
    if (launch.state !== 'awaiting-human-start' || !launch.campaign) continue
    const group = groups.find(g => g[0].campaign === launch.campaign
      && g[0].contract.goal === launch.contract.goal
      && g[0].contract.repo === launch.contract.repo
      && !g.some(c => scopesOverlap(c.contract.files ?? [], launch.contract.files ?? [])))
    if (group) group.push(launch)
    else groups.push([launch])
  }
  const batches = groups.filter(g => g.length >= threshold).map(g => ({
    state: 'awaiting-human-start' as const,
    humanStartRequired: true as const,
    executionAuthorized: false as const,
    campaign: g[0].campaign!,
    goal: g[0].contract.goal!,
    children: g.map(({ id, contract }) => ({ id, contract })),
    prompt: [
      'Open Freebuff yourself. This is one proposed sequential launch, not a new ticket or a running agent.',
      'Re-read every child and verify the campaign, contract, dependency and authority evidence before starting. Stop on any change or refusal.',
      'Complete and qualify one child before claiming the next via its own work_begin. Never substitute a batch receipt for a child receipt.',
      ...g.map(c => c.prompt),
    ].join('\n\n'),
  }))
  return { threshold, launches, batches }
}
