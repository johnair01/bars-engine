/**
 * @file A player's dissatisfaction report as a charge-bearing BAR (council ticket cmxnug37j02kckv9nd36653gb, part 3 of 4 of
 * cmxnplzkn00v6kv9nxyosqrc2; map in record dissatisfaction-wake-up-map-2026-12-14).
 * @description Wendell, 2026-12-14: "I need to be able to report my dissatisfaction in a way that updates the grid with the bar that
 * holds that charge." Pure rules, so vitest runs them with no database. Reuses the board Charge in src/lib/board/charge.ts: the report
 * is a `CustomBar` (type `dissatisfaction_report`) whose provenance holds a `charge`. Nothing here mints, scores or writes Cred:
 * `mintsVibeulon` stays false with no confirmed shift, a report carries no numeric value, and unknown stays unknown.
 */
import { createHash } from 'node:crypto'
import { chargeErrors, mintsVibeulon, shiftChange, type Charge } from '@/lib/board/charge'

export const BAR_TYPE = 'dissatisfaction_report'
/** The capture channels (src/actions/charge-capture.ts). A dissatisfaction names one; none is inferred. */
export const CHANNELS = ['anger', 'fear', 'sadness', 'joy', 'neutrality'] as const
export type Channel = (typeof CHANNELS)[number]
export const MOVES = ['Wake Up', 'Open Up', 'Clean Up', 'Grow Up', 'Show Up'] as const
export const MAX_WORDING = 4000
const REF = /^(quest|campaign|record|live|ticket|bar|row):[A-Za-z0-9._:-]{1,160}$/

export interface CleanDissatisfaction {
  /** The author's exact words, kept as given (trimmed only at the ends). */
  wording: string
  channel: Channel
  /** The emotional object: what the dissatisfaction is about. */
  object: string
  /** What would satisfy, in the author's words; null when the author gave none. */
  desired: string | null
  /** 1 to 5 when the author gave one; null is unknown, never zero. */
  intensity: number | null
  /** Shared projection only when true. Anything else, or absent, is private. */
  consent: boolean
  move: (typeof MOVES)[number] | null
  /** Where it came from: the quest or campaign, the author qualification, the execution (live page or encounter). */
  quest: string | null
  campaign: string | null
  qualification: string | null
  execution: string | null
  /** The revision of the thing reported on (a hash or version the page shows), when known. */
  revision: string | null
  /** Optional client key so a resubmit is the same report. */
  clientKey: string | null
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const ref = (v: unknown) => (typeof v === 'string' && REF.test(v.trim()) ? v.trim() : null)

/** Reads what a form sent into the one shape kept, or an error naming what is missing. Wording, channel and object are required. */
export function cleanDissatisfaction(raw: unknown): { ok: true; report: CleanDissatisfaction } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'a report is an object' }
  const r = raw as Record<string, unknown>
  const wording = str(r.wording, MAX_WORDING)
  if (!wording) return { ok: false, error: 'the report needs the author\'s own words' }
  const channel = CHANNELS.find(c => c === r.channel)
  if (!channel) return { ok: false, error: `pick a channel: ${CHANNELS.join(', ')}` }
  const object = str(r.object, 300)
  if (!object) return { ok: false, error: 'name what the dissatisfaction is about' }
  const i = r.intensity
  const intensity = typeof i === 'number' && Number.isInteger(i) && i >= 1 && i <= 5 ? i : null
  if (i !== undefined && i !== null && intensity === null) return { ok: false, error: 'intensity is a whole number from 1 to 5, or left out' }
  return {
    ok: true,
    report: {
      wording, channel, object,
      desired: str(r.desired, 600) || null,
      intensity,
      consent: r.consent === true,
      move: MOVES.find(m => m === r.move) ?? null,
      quest: ref(r.quest), campaign: ref(r.campaign), qualification: ref(r.qualification), execution: ref(r.execution),
      revision: str(r.revision, 120) || null,
      clientKey: str(r.clientKey, 120) || null,
    },
  }
}

/**
 * The stable key (and BAR id): the same actor and the same client key, or with none the same actor and the same exact words,
 * object and channel, give the same id, so a resubmit never makes a second BAR or a second event.
 */
export function reportKey(actorId: string, r: Pick<CleanDissatisfaction, 'clientKey' | 'wording' | 'object' | 'channel'>): string {
  const basis = r.clientKey ? `k\n${r.clientKey}` : `w\n${r.channel}\n${r.object}\n${r.wording}`
  return 'dsr_' + createHash('sha256').update(`${actorId}\n${basis}`).digest('hex').slice(0, 24)
}

/**
 * The charge the BAR holds: reported by the player, from the channel's `dissatisfied` altitude. The report has no felt shift yet, so
 * the vector's far end repeats the near end: "still open", nothing invented about where it goes. A later confirmed shift is a
 * separate lineage entry (part 4); the original charge stays.
 */
export function buildCharge(actorId: string, r: Pick<CleanDissatisfaction, 'channel'>, at: string): Charge {
  return { vector: `${r.channel}:dissatisfied->${r.channel}:dissatisfied`, source: 'reported', reporter: { kind: 'player', id: actorId }, at }
}

/** The provenance JSON stored on the BAR (CustomBar.strandMetadata). `charge` passes the board's chargeErrors. */
export function buildProvenance(actorId: string, key: string, r: CleanDissatisfaction, at: string) {
  const charge = buildCharge(actorId, r, at)
  const problems = chargeErrors(charge)
  if (problems.length) throw new Error(problems.join('; '))
  if (mintsVibeulon(charge)) throw new Error('a dissatisfaction report never mints')
  return {
    kind: 'dissatisfaction_report',
    key,
    actor: { kind: 'player', id: actorId },
    createdAt: at,
    revision: r.revision,
    quest: r.quest, campaign: r.campaign, qualification: r.qualification, execution: r.execution,
    object: r.object, desired: r.desired, intensity: r.intensity, move: r.move,
    consent: r.consent,
    charge,
  }
}

export type GridState = 'open' | 'resolved'

export interface GridEntry {
  id: string
  kind: 'open-dissatisfaction'
  state: GridState
  /** The BAR's charge, as stored. */
  charge: Charge
  object: string
  desired: string | null
  intensity: number | null
  at: string
  /** Always null: a dissatisfaction has no Cred and no score. The grid shows it apart from numeric Cred. */
  cred: null
  minted: false
}

/** A shift confirmed later and recorded on the charge: dissatisfaction fell. Until then the report is open. */
export const stateOf = (c: Charge): GridState => (shiftChange(c).dissatisfaction !== null ? 'resolved' : 'open')

/**
 * The grid's view of a stored report: identity and charge state, never the author's wording. Null when the BAR is private and
 * the viewer is not its author (a declined consent never leaks), or when it holds no valid charge.
 */
export function projectEntry(
  bar: { id: string; type: string; visibility: string; creatorId: string; strandMetadata: string | null },
  viewerId: string | null,
): GridEntry | null {
  if (bar.type !== BAR_TYPE) return null
  let p: Record<string, unknown>
  try { p = JSON.parse(bar.strandMetadata ?? '') } catch { return null }
  const charge = p?.charge as Charge | undefined
  if (!charge || chargeErrors(charge).length) return null
  const shared = bar.visibility === 'shared' && p.consent === true
  if (!shared && bar.creatorId !== viewerId) return null
  return {
    id: bar.id, kind: 'open-dissatisfaction', state: stateOf(charge), charge,
    object: String(p.object ?? ''), desired: typeof p.desired === 'string' ? p.desired : null,
    intensity: typeof p.intensity === 'number' ? p.intensity : null,
    at: typeof p.createdAt === 'string' ? p.createdAt : charge.at, cred: null, minted: false,
  }
}
