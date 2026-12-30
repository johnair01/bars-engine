/**
 * Recoverable work boundaries: one typed answer for why a ticket stopped, who may recover it and how to verify the
 * recovery. The queue and the board MCP server both read this, so steer, unhold, read and claim speak the same
 * contract without a second state machine. A declared limit stays a limit: only an authorized steer or unhold clears
 * the retry count, and it writes the previous hold and attempts into basis.recoveries first.
 */
export const MAX_ATTEMPTS = 3
export const AUTO_HELD = 'auto-held'
/** The start of the result line on a ticket whose worker crashed MAX_ATTEMPTS times in a row. It names the worker, not the ticket. */
export const WORKER_CRASH = 'worker-crash'
/** The line the runner writes when a worker's session dies: `session ended with <exit code>`, any code but 0. */
export const isCrash = (result: string | null | undefined): boolean => /^session ended with -?0*[1-9]\d*\b/i.test((result ?? '').trim())

export type BoundaryCause =
  | 'ready'
  | 'active-claim'
  | 'expired-claim'
  | 'circuit-breaker'
  | 'intentional-hold'
  | 'held'
  | 'dark-lane'
  | 'failed'
  | 'done'
  | 'unauthorized'
  | 'not-found'
  | 'wrong-lane'
  | 'lane-full'
  | 'unknown'

export type RecoveryCause = 'circuit-breaker' | 'intentional-hold' | 'held'

export interface TicketLike {
  id?: string
  state?: string | null
  lane?: string | null
  lanes?: string[] | null
  attempts?: number | null
  claimedBy?: string | null
  leaseUntil?: Date | string | null
  result?: string | null
  basis?: unknown
  updatedAt?: Date | string | null
  createdAt?: Date | string | null
}

export interface RecoveryRecord {
  action: 'steer' | 'unhold'
  cause: RecoveryCause
  at: string
  by: string
  from: { lane: string; state: string; attempts: number; result: string | null; hold: unknown }
  to: { lane: string; state: 'ready'; attempts: 0 }
  attemptsBefore: number
  attemptsAfter: 0
  previousResult: string | null
  previousHold: unknown
  fence: { previousAttempt: number; nextClaimAttempt: 1 }
}

export interface Remediation {
  action: string
  permitted: boolean
  authority: string[]
  operation: string
  detail: string
}

export interface TicketBoundary {
  cause: BoundaryCause
  reason: string
  evidence: {
    state: string
    lane: string
    lanes: string[]
    attempts: number
    /** Claims in a row that logged no move; the stop counts these, not `attempts`. */
    idleClaims?: number
    maxAttempts: number
    retriesRemaining: number
    claimedBy: string | null
    leaseUntil: string | null
    result: string | null
    hold: unknown
    laneDry: boolean
    recoveries: number
    targetLane?: string
    targetLaneDry?: boolean
  }
  authority: string[]
  remediation: Remediation[]
  verification: string[]
  continuation: string
}

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {}

const stringOf = (value: unknown): string => (typeof value === 'string' ? value : '')

function dateOf(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}

function holdOf(basis: unknown): unknown {
  const hold = recordOf(basis).hold
  return hold && typeof hold === 'object' ? hold : null
}

function attemptsOf(t: TicketLike): number {
  const n = Number(t.attempts)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/**
 * Claims in a row that logged no move: what the three-claim stop counts. A move logged under claim N (progress.ts) starts
 * the count over from there. A mark above the current count is from before a reset, so it is not read.
 */
export function idleClaims(t: Pick<TicketLike, 'attempts' | 'basis'>): number {
  const attempts = attemptsOf(t)
  const from = loggedAt(t)
  return attempts - from - crashesOf(t).filter(n => n > from).length
}

function loggedAt(t: Pick<TicketLike, 'attempts' | 'basis'>): number {
  const logged = Number(recordOf(recordOf(t.basis).moveLogged).attempt)
  return Number.isInteger(logged) && logged > 0 && logged <= attemptsOf(t) ? logged : 0
}

/** The claims whose worker crashed, by claim number. A crash says nothing about the ticket, so the stop does not count it. */
export function crashesOf(t: Pick<TicketLike, 'attempts' | 'basis'>): number[] {
  const list = recordOf(t.basis).crashes
  const attempts = attemptsOf(t)
  return Array.isArray(list) ? [...new Set(list.filter((n): n is number => Number.isInteger(n) && n > 0 && n <= attempts))] : []
}

/** Crashes in a row up to and including the current claim. */
export function crashRun(t: Pick<TicketLike, 'attempts' | 'basis'>): number {
  const seen = new Set(crashesOf(t))
  let n = 0
  for (let a = attemptsOf(t); a > 0 && seen.has(a); a--) n++
  return n
}

/** What a hold waits on, when it was pointed after any hold a worker wrote. */
export function waitsOnNow(basis: unknown): string[] {
  const b = recordOf(basis), waits = recordOf(b.waits)
  const on = Array.isArray(waits.on) ? waits.on.filter((n): n is string => typeof n === 'string') : []
  const held = stringOf(recordOf(b.hold).at)
  return on.length && (!held || stringOf(waits.at) > held) ? on : []
}

const stoppedLine = (result: string) => result.startsWith(AUTO_HELD) || result.startsWith(WORKER_CRASH)

/** True when the stop itself is what holds this ticket, or would hold it at its next sweep. */
export const stoppedByLimit = (t: TicketLike): boolean =>
  idleClaims(t) >= MAX_ATTEMPTS || (t.state === 'held' && stoppedLine(stringOf(t.result)))

/** The prior hold and attempts copied onto every recovery so a reset is never silent. */
export function recoveryRecord(t: TicketLike, action: 'steer' | 'unhold', by: string, now: Date, toLane: string): RecoveryRecord {
  const attempts = attemptsOf(t)
  const result = typeof t.result === 'string' ? t.result : null
  const hold = holdOf(t.basis)
  const cause: RecoveryCause = idleClaims(t) >= MAX_ATTEMPTS || stoppedLine(result ?? '')
    ? 'circuit-breaker'
    : t.state === 'held' && hold ? 'intentional-hold' : 'held'
  return {
    action,
    cause,
    at: now.toISOString(),
    by,
    from: { lane: stringOf(t.lane), state: stringOf(t.state), attempts, result, hold },
    to: { lane: toLane, state: 'ready', attempts: 0 },
    attemptsBefore: attempts,
    attemptsAfter: 0,
    previousResult: result,
    previousHold: hold,
    fence: { previousAttempt: attempts, nextClaimAttempt: 1 },
  }
}

/** Keep the ticket's basis (including laneSession checkpoints and an intentional hold) and append the recovery. */
export function withRecovery(basis: unknown, entry: RecoveryRecord): Record<string, unknown> {
  const next = recordOf(basis)
  const prior = Array.isArray(next.recoveries) ? next.recoveries.filter(r => r && typeof r === 'object') : []
  next.recoveries = [...prior, entry].slice(-20)
  return next
}

/** What the state alone says, before a lane's lamp is checked. */
export function causeOf(t: TicketLike, now = new Date()): BoundaryCause {
  const state = stringOf(t.state)
  const idle = idleClaims(t)
  const result = typeof t.result === 'string' ? t.result : null
  if (state === 'claimed') {
    const lease = dateOf(t.leaseUntil)
    return lease && lease.getTime() > now.getTime() ? 'active-claim' : 'expired-claim'
  }
  if (state === 'held') {
    if (idle >= MAX_ATTEMPTS || stoppedLine(result ?? '')) return 'circuit-breaker'
    if (holdOf(t.basis)) return 'intentional-hold'
    return 'held'
  }
  if (state === 'ready') return idle >= MAX_ATTEMPTS ? 'circuit-breaker' : 'ready'
  if (state === 'failed') return 'failed'
  if (state === 'done') return 'done'
  return 'unknown'
}

export function ticketBoundary(
  t: TicketLike,
  opts: { now?: Date; dry?: ReadonlySet<string>; targetLane?: string } = {},
): TicketBoundary {
  const now = opts.now ?? new Date()
  const dry = opts.dry ?? new Set<string>()
  const state = stringOf(t.state)
  const lane = stringOf(t.lane)
  const attempts = attemptsOf(t)
  const idle = idleClaims(t)
  const result = typeof t.result === 'string' ? t.result : null
  const hold = holdOf(t.basis)
  const lease = dateOf(t.leaseUntil)
  const laneDry = !!lane && dry.has(lane)
  const targetLane = opts.targetLane
  const targetDry = !!targetLane && targetLane !== 'hold' && dry.has(targetLane)
  const basis = recordOf(t.basis)
  const recoveries = Array.isArray(basis.recoveries) ? basis.recoveries.length : 0
  const evidence: TicketBoundary['evidence'] = {
    state, lane, lanes: Array.isArray(t.lanes) ? t.lanes.filter((l): l is string => typeof l === 'string') : [],
    attempts, idleClaims: idle, maxAttempts: MAX_ATTEMPTS, retriesRemaining: Math.max(0, MAX_ATTEMPTS - idle),
    claimedBy: typeof t.claimedBy === 'string' ? t.claimedBy : null,
    leaseUntil: lease ? lease.toISOString() : null, result, hold, laneDry, recoveries,
    ...(targetLane ? { targetLane, targetLaneDry: targetDry } : {}),
  }
  const steerOp = 'POST /api/work/:id/steer or MCP steer_ticket'
  const unholdOp = 'POST /api/work/:id/unhold'
  const steerAction = (detail: string, permitted = true, authority = ['council', 'owner']): Remediation => ({
    action: 'steer', permitted, authority, operation: steerOp, detail,
  })
  const unholdAction = (detail: string, permitted = !laneDry, authority = ['council', 'owner']): Remediation => ({
    action: 'unhold', permitted, authority, operation: unholdOp, detail,
  })

  if (targetDry) {
    const reason = `The ${targetLane} lane's lamp is out, so steering there would wait with nothing said. Choose a lit lane or hold the ticket.`
    return {
      cause: 'dark-lane', reason, evidence, authority: ['council', 'owner'],
      remediation: [
        steerAction(`Steer to a lit lane. ${targetLane} is dark now.`),
        { action: 'hold', permitted: true, authority: ['council', 'owner'], operation: steerOp, detail: 'Hold the ticket back until the lamp is lit.' },
      ],
      verification: ['GET /api/work/lanes shows the target lane lit before the steer is retried.', 'read_ticket shows the ticket unchanged until a permitted steer succeeds.'],
      continuation: `Light ${targetLane} or retry the steer to a lit lane.`,
    }
  }

  const stateCause = causeOf(t, now)
  const cause: BoundaryCause = stateCause === 'ready' && laneDry ? 'dark-lane' : stateCause
  // The newest reason speaks first: a hold pointed at a ticket or a question says so, not what held it before.
  const on = state === 'held' ? waitsOnNow(t.basis) : []
  const waits = on.length ? `Waits on ${on.join(' and ')}. ` : ''

  if (cause === 'circuit-breaker') {
    const held = state === 'held'
    const reason = held && (result ?? '').startsWith(WORKER_CRASH)
      ? `${waits}${result}`
      : held
      ? `${waits}Auto-held after ${attempts} claims (limit ${MAX_ATTEMPTS} in a row with no move logged). Steer to a lit lane or unhold to clear the retry count; the previous hold and attempts stay in basis.recoveries.`
      : `Ready after ${idle} claims in a row with no move logged (limit ${MAX_ATTEMPTS}); the next claim would auto-hold it. Steer to a lit lane to clear the retry count and keep the prior evidence.`
    return {
      cause, reason, evidence, authority: ['council', 'owner'],
      remediation: [
        steerAction(`Move the ticket to a lit lane. This clears attempts to 0 and appends basis.recoveries; ${laneDry ? `${lane} is dark, so choose another lit lane.` : 'the target lane must be lit.'}`),
        unholdAction(held ? 'Lift the hold in the current lane. This clears attempts to 0 and appends basis.recoveries.' : 'Unhold is only for a held ticket; wait for the sweep to hold it first if needed.'),
      ],
      verification: [
        'read_ticket shows the new state and attempts: 0 after recovery, 1 after the next claim.',
        'basis.recoveries holds the previous result, attempt count and fence.',
      ],
      continuation: held
        ? 'Steer to a lit lane or unhold, then claim from that lane; the new claim gets a fresh lease and fencing token.'
        : 'Steer to a lit lane, then claim from that lane; the new claim gets a fresh lease and fencing token.',
    }
  }

  if (cause === 'active-claim') {
    const until = lease ? lease.toISOString() : 'an unrecorded lease end'
    return {
      cause, reason: `This ticket is claimed${t.claimedBy ? ` by ${t.claimedBy}` : ''} until ${until}. Steering an active claim is refused; the holder or the board owner must move it.`,
      evidence, authority: ['lane token', 'council', 'owner'],
      remediation: [
        { action: 'wait', permitted: true, authority: ['any authenticated reader'], operation: 'read_ticket or GET /api/work/tickets', detail: `Wait until ${until}, then let the next claim or GET /api/work/lanes sweep the expired lease.` },
        { action: 'release', permitted: true, authority: ['lane token', 'council'], operation: 'POST /api/work/:id/release', detail: 'The holding lane gives the ticket back to its deck.' },
        { action: 'close', permitted: true, authority: ['council', 'owner'], operation: 'POST /api/work/:id/close', detail: 'Close it with a result if the work is already done.' },
      ],
      verification: ['read_ticket shows state=claimed and the same leaseUntil until a permitted move changes it.', 'After release or lease expiry, read_ticket shows state=ready or a typed hold.'],
      continuation: 'Steer again after the holder releases it, or after the lease expires and the next claim or lane read sweeps it.',
    }
  }

  if (cause === 'expired-claim') {
    return {
      cause, reason: `The claim's lease ended${lease ? ` at ${lease.toISOString()}` : ''}. Steering a claimed ticket is still refused; run the existing sweep so returnLapsed can ready or auto-hold it.`,
      evidence, authority: ['lane token', 'council', 'owner'],
      remediation: [
        { action: 'sweep', permitted: true, authority: ['lane token', 'council'], operation: 'GET /api/work/lanes or POST /api/work/claim?lane=' + (lane || '<lane>'), detail: 'Run the existing lapsed-lease sweep; do not force-steer an active claim.' },
        { action: 'release', permitted: true, authority: ['lane token', 'council'], operation: 'POST /api/work/:id/release', detail: 'The holding lane can still release it directly.' },
      ],
      verification: ['read_ticket shows state=ready or held after the sweep.', 'If it becomes held at the retry limit, cause changes to circuit-breaker and steer or unhold recovers it.'],
      continuation: 'Run the sweep, then steer to a lit lane or unhold if the sweep auto-held it.',
    }
  }

  if (cause === 'intentional-hold') {
    const h = (hold ?? {}) as Record<string, unknown>
    const why = stringOf(h.reason) || result || 'held on purpose'
    return {
      cause: 'intentional-hold', reason: `${waits}${waits ? 'Held before that' : 'Held on purpose'}: ${why}. Steer to a lit lane or unhold to lift the hold; the hold record stays in basis.hold.`,
      evidence, authority: ['council', 'owner'],
      remediation: [steerAction('Lift the hold into a lit lane; the hold reason and author stay in basis.hold.'), unholdAction('Lift the hold in the current lane; the hold reason and author stay in basis.hold.')],
      verification: ['read_ticket shows state=ready or claimed with basis.hold preserved.', 'basis.recoveries records the lift action and the prior hold.'],
      continuation: 'Steer to a lit lane or unhold, then claim from the lane.',
    }
  }

  if (cause === 'held') {
    return {
      cause: 'held', reason: `${waits}${result || (waits ? '' : 'The ticket is held.')}${waits && !result ? '' : ' '}Steer to a lit lane or unhold to lift the hold.`,
      evidence, authority: ['council', 'owner'],
      remediation: [steerAction('Move the held ticket to a lit lane.'), unholdAction('Lift the hold in the current lane.')],
      verification: ['read_ticket shows state=ready or claimed after the recovery.', 'basis.recoveries records the prior state and attempts.'],
      continuation: 'Steer to a lit lane or unhold, then claim from that lane.',
    }
  }

  if (cause === 'dark-lane') {
    return {
      cause, reason: `The ${lane} lane's lamp is out; this ready ticket cannot be claimed there until the lane lights or the ticket is steered to a lit lane.`,
      evidence, authority: ['council', 'owner'],
      remediation: [
        steerAction('Steer the ready ticket to a lit lane.'),
        { action: 'light-lane', permitted: true, authority: ['council', 'owner'], operation: 'POST /api/work/lanes/:lane/dry {"dry":false}', detail: `Light ${lane} before claiming.` },
      ],
      verification: ['GET /api/work/lanes shows the lane lit.', 'read_ticket shows the ticket state and lane unchanged until a permitted move.'],
      continuation: `Light ${lane} or steer to a lit lane, then claim.`,
    }
  }

  if (cause === 'failed') {
    return {
      cause, reason: `${result || 'The ticket failed.'} Return it to the deck only through a retry with a review.`,
      evidence, authority: ['council', 'owner'],
      remediation: [{ action: 'retry', permitted: true, authority: ['council', 'owner'], operation: 'POST /api/work/:id/retry', detail: 'Retry with aar naming the review that explains the failure.' }],
      verification: ['read_ticket shows state=ready and basis.attempts with the failed result appended.'],
      continuation: 'Retry with an aar, then claim from the lane.',
    }
  }

  if (cause === 'done') {
    return {
      cause, reason: 'The ticket is done; no recovery is needed.', evidence, authority: [],
      remediation: [], verification: ['read_ticket shows state=done and result.'], continuation: 'None; the work is closed.',
    }
  }

  if (cause === 'ready') {
    return {
      cause, reason: `Ready to claim in ${lane}.`, evidence, authority: ['lane token', 'council'],
      remediation: [{ action: 'claim', permitted: true, authority: ['lane token', 'council'], operation: `POST /api/work/claim?lane=${lane || '<lane>'}`, detail: 'Claim the oldest ready ticket, or pass id to claim this one.' }],
      verification: ['Claim returns state=claimed, attempts incremented by 1 and a new leaseUntil.'],
      continuation: 'Heartbeat, release, fail or close the claim with a result.',
    }
  }

  return {
    cause: 'unknown', reason: 'The ticket state is not one this server can classify.', evidence, authority: [],
    remediation: [], verification: ['read_ticket shows the stored state, lane and attempts.'], continuation: 'Read the ticket whole before moving it.',
  }
}

export function unauthorizedBoundary(operation: string): TicketBoundary {
  return {
    cause: 'unauthorized',
    reason: `This caller cannot ${operation}: recovery needs the council token or the board owner's sign-in.`,
    evidence: { state: '', lane: '', lanes: [], attempts: 0, maxAttempts: MAX_ATTEMPTS, retriesRemaining: MAX_ATTEMPTS,
      claimedBy: null, leaseUntil: null, result: null, hold: null, laneDry: false, recoveries: 0 },
    authority: ['council', 'owner'],
    remediation: [{ action: 'authenticate', permitted: true, authority: ['council', 'owner'], operation: `authenticate before calling ${operation}`,
      detail: 'Use COUNCIL_MENU_TOKEN as a bearer token or the board owner sign-in.' }],
    verification: ['The ticket is unchanged until an authorized caller repeats the move.'],
    continuation: `Repeat ${operation} as council or the board owner.`,
  }
}

export function notFoundBoundary(id: string): TicketBoundary {
  return {
    cause: 'not-found',
    reason: `No ticket ${id} exists for an ordinary lane.`,
    evidence: { state: '', lane: '', lanes: [], attempts: 0, maxAttempts: MAX_ATTEMPTS, retriesRemaining: MAX_ATTEMPTS,
      claimedBy: null, leaseUntil: null, result: null, hold: null, laneDry: false, recoveries: 0 },
    authority: [],
    remediation: [],
    verification: ['list_tickets shows the ids this lane can read.'],
    continuation: 'Check the ticket id before moving it.',
  }
}

export function invalidLaneBoundary(to: string, lanes: readonly string[]): TicketBoundary {
  return {
    cause: 'unknown',
    reason: `to must be hold or one of ${lanes.join(', ')}; got ${JSON.stringify(to)}.`,
    evidence: { state: '', lane: '', lanes: [...lanes], attempts: 0, maxAttempts: MAX_ATTEMPTS, retriesRemaining: MAX_ATTEMPTS,
      claimedBy: null, leaseUntil: null, result: null, hold: null, laneDry: false, recoveries: 0, targetLane: to },
    authority: ['council', 'owner'],
    remediation: [{ action: 'steer', permitted: true, authority: ['council', 'owner'], operation: 'POST /api/work/:id/steer or MCP steer_ticket',
      detail: `Name hold or one of ${lanes.join(', ')}.` }],
    verification: ['read_ticket shows the ticket unchanged after the refused steer.'],
    continuation: `Repeat the steer with one of ${lanes.join(', ')} or hold.`,
  }
}
