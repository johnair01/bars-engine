import { createHash } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from './execution-fence'
import { isAttendedLane, isInteractiveLane, LANES } from './lanes'
import { needsLocalPg, obligationOf } from './concept-art'
import { contractOf } from './contract'
import { browserProbeFault, canonicalJson, decideQualification, obligationKey, QUALIFICATION_RECIPES, readQualification } from '../../../scripts/box/capability-routing.mjs'

export type Db = PrismaClient | Prisma.TransactionClient


export interface ClaimedTicket {
  id: string; title: string; brief: string; basis: unknown; lanes: string[]; lane: string
  claimedBy: string | null; leaseUntil: Date | null; attempts: number
}

/**
 * Lanes that only a standing worker can empty. Their lamp reads out when no worker has beaten in HEARTBEAT_STALE_MS, so
 * nothing is routed or steered there to wait out a 45-minute lease for nobody (2026-12-12: DeepAI has no worker; seven
 * village fixes were routed to it and failed "lane timed out after 2700s", while lane_availability read every lane lit).
 * The Claude lane is woken per ticket and the others are named alone, so they are not listed; add a lane here once it
 * heartbeats. Override with WORKER_HEARTBEAT_LANES (comma-separated).
 */
export const HEARTBEAT_LANES: readonly string[] = (process.env.WORKER_HEARTBEAT_LANES ?? 'deepai').split(',').map(x => x.trim()).filter(Boolean)
/** The same 45 minutes worker-health calls a heartbeat stale. */
export const HEARTBEAT_STALE_MS = 45 * 60 * 1000

/** True when a standing-worker lane has no heartbeat inside HEARTBEAT_STALE_MS (a lane row with no note never beat). */
export function silentLane(lane: string, row: { note?: string | null; updatedAt?: Date | null } | undefined, now: Date): boolean {
  if (isAttendedLane(lane)) return false
  if (!HEARTBEAT_LANES.includes(lane)) return false
  if (!row || row.note == null || !row.updatedAt) return true
  return now.getTime() - row.updatedAt.getTime() > HEARTBEAT_STALE_MS
}

/**
 * The lanes whose lamp is out now: a dry mark not yet lapsed, or a standing-worker lane that has gone silent. An
 * attended lane is always open, so neither a dry mark nor a missing heartbeat ever puts it out.
 */
export async function dryLanes(db: Db, now = new Date()): Promise<Set<string>> {
  const rows = await db.workLane.findMany({})
  const out = new Set(rows.filter(r => r.dry && (!r.dryUntil || r.dryUntil > now) && !isAttendedLane(r.lane)).map(r => r.lane))
  for (const lane of HEARTBEAT_LANES) if (!isAttendedLane(lane) && silentLane(lane, rows.find(r => r.lane === lane), now)) out.add(lane)
  return out
}

/** Ready plus claimed, per lane: the number a ceiling is measured against, so a lane holding a crew's hands counts as full. */
export async function laneDepth(db: Db): Promise<Record<string, number>> {
  const rows = await db.workTicket.groupBy({ by: ['lane'], where: { lane: { not: EXECUTION_LANE }, state: { in: ['ready', 'claimed'] } }, _count: { _all: true } })
  return Object.fromEntries(rows.map(r => [r.lane, r._count._all]))
}

/** The result line on a ticket admitted while every lane in its order has its lamp out. */
export const NO_ELIGIBLE_LANE = 'admission-hold: no eligible lane; every lane in this ticket\'s order has its lamp out. Hold it, or light a lane and unhold it.'

/** The result line a ticket rests with when no lane is proven for its database check. */
export const NEEDS_QUALIFIED_LANE = 'needs-local-postgres-build'
/** How long a verified probe speaks for its lane. A host changes, so an old probe is not present access. */
export const PROBE_TTL_MS = 6 * 60 * 60 * 1000
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1']
type Env = Record<string, string | undefined>
type Json = Record<string, unknown>
type Recipe = { operation: string; isolation: string; commands: string[]; digest: string }
export type Obligation = { origin: { campaign_ref: string; ticket_ref: string; goal_ref: string; native_offer_ref: string };
  operation: string; recipe: string; recipe_digest: string; isolation: string; privacy: string; phase?: string; target?: unknown }
type Loop = { id: string; sessionId: string; claimId: string; ticketId: string; evidence: unknown; createdAt: Date }
const asJson = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {})
export const evidenceOf = (r: { evidence: unknown }, key: string): Json | null => {
  const v = asJson(r.evidence)[key]
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Json : null
}
export const bareTicket = (ref: string) => ref.replace(/^ticket:/, '')

/**
 * The steward's list of which lane may run which recipe, as `lane=recipe` pairs split by commas; `+private` lets the lane
 * hold a private fixture. Read from the server's environment, as capability-view.ts reads its own list. With nothing set,
 * no lane is granted. A probe never adds to it: proof and permission are separate, and taking a pair out revokes it.
 */
export function qualificationGrants(env: Env = process.env): Map<string, { private: boolean }> {
  const out = new Map<string, { private: boolean }>()
  for (const part of (env.QUALIFICATION_GRANTS ?? '').split(',')) {
    const m = part.trim().match(/^([a-z-]+)=([a-z][a-z0-9_./-]*@[1-9][0-9]*)(\+private)?$/)
    if (m) out.set(`${m[1]}=${m[2]}`, { private: !!m[3] })
  }
  return out
}

/**
 * The latest verdict another chat recorded on a loop receipt, or null. It counts only when it names the exact content
 * (`payload`) and was written under a different chat's own claim; a later `verified: false` takes an earlier yes back.
 */
export async function verdictOn(db: Db, receipt: Loop, payload: string): Promise<{ id: string; by: string; at: Date; ref: string } | null> {
  const rows = await db.workLoopReceipt.findMany({
    where: { kind: 'move', evidence: { path: ['qualificationVerdict', 'receipt'], equals: receipt.id } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20 }) as Loop[]
  const players = new Map((await db.workLoopSession.findMany({
    where: { id: { in: [receipt.sessionId, ...rows.map(r => r.sessionId)] } }, select: { id: true, playerId: true } })).map(s => [s.id, s.playerId]))
  const author = players.get(receipt.sessionId)
  const row = rows.find(r => evidenceOf(r, 'qualificationVerdict')?.receipt === receipt.id && players.get(r.sessionId) && players.get(r.sessionId) !== author)
  const v = row && evidenceOf(row, 'qualificationVerdict')
  if (!row || !author || !v || v.verified !== true || v.payload !== payload || typeof v.evidence_ref !== 'string' || !v.evidence_ref) return null
  return { id: row.id, by: `player:${players.get(row.sessionId)}`, at: row.createdAt, ref: v.evidence_ref }
}

/** What is wrong with a probe, or null: every command of the recipe exited 0, against a database on this machine only. */
export function probeFault(probe: Json, o: Obligation, recipe: Recipe): string | null {
  if (probe.recipe !== o.recipe || probe.recipe_digest !== recipe.digest) return 'probe-of-another-recipe'
  if (probe.isolation !== recipe.isolation) return 'probe-isolation-mismatch'
  if (recipe.isolation === 'disposable_db') {
    const at = asJson(probe.db)
    if (!LOCAL_HOSTS.includes(String(at.host)) || typeof at.name !== 'string' || !at.name) return 'probe-not-on-a-disposable-local-database'
  } else if (recipe.operation === 'browser/offline-webgl@1') {
    const fault = browserProbeFault(probe, o, recipe)
    if (fault) return fault
  } else return 'probe-recipe-isolation-unimplemented'
  if (typeof probe.environment !== 'string' || !probe.environment || !/^[0-9a-f]{40}$/.test(String(probe.revision)) || !/^[0-9a-f]{40}$/.test(String(probe.tree))) return 'probe-names-no-exact-build'
  const ran = Array.isArray(probe.commands) ? probe.commands.map(asJson) : []
  // A recipe that runs a named check is proved with any one check, so only the words before the blank must match.
  const passed = recipe.commands.every(c => { const [head] = c.split('<check_id>'); return ran.some(r => typeof r.command === 'string'
    && (c.includes('<check_id>') ? r.command.startsWith(head) && r.command.length > head.length : r.command === c) && r.exit === 0) })
  return passed ? null : 'probe-did-not-pass'
}

/** The origin the store holds for this obligation, or why it does not. The links are read here, never taken from the text. */
export async function originFault(db: Db, o: Obligation): Promise<string | null> {
  const id = bareTicket(o.origin.ticket_ref)
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t || t.lane === EXECUTION_LANE) return 'origin-ticket-unknown'
  if (contractOf(t.basis, t.brief).goal !== o.origin.goal_ref.replace(/^goal:/, '')) return 'origin-serves-another-goal'
  const link = await db.boardEdge.findFirst({ where: { board: 'council', fromNode: `ticket:${id}`, toNode: o.origin.campaign_ref, kind: 'serves', retiredAt: null } })
  if (!link) return 'origin-campaign-not-linked'
  const m = o.origin.native_offer_ref.match(/^next_move:([\w-]+)#(.+)#(\w+)$/)
  if (!m || m[1] !== id) return 'native-offer-unreadable'
  const { readLedgerWitnesses } = await import('@/lib/board/move-log')
  const { nextMove } = await import('@/lib/board/move-rules')
  const ledger = (await readLedgerWitnesses(db as never, id)).map(w => w.record)
  // Offered now, or offered and since taken: either way the engine named this move in this frame.
  const taken = ledger.some(r => r.move === m[3] && ((r as { frame?: string }).frame ?? 'root') === m[2])
  return taken || nextMove(ledger, m[2]).next === m[3] ? null : 'native-offer-not-made'
}

/**
 * What the store can prove about lanes for one obligation, at `asOf`. A route needs four separate things: the steward's
 * grant, a fresh probe on a fenced receipt from that lane, another chat's verdict on it, and a lit lamp.
 */
export async function qualificationSnapshot(db: Db, o: Obligation, opts: { now?: Date; asOf?: Date; env?: Env } = {}) {
  const now = opts.now ?? new Date(), asOf = opts.asOf ?? now
  const recipe = (QUALIFICATION_RECIPES as Record<string, Recipe>)[o.recipe]
  const key = obligationKey(o) as string
  const gaps: string[] = [], routes: Json[] = []
  const registered = !!recipe && recipe.digest === o.recipe_digest && recipe.operation === o.operation && recipe.isolation === o.isolation
  if (!registered) gaps.push('recipe-not-registered')
  const origin = await originFault(db, o)
  if (origin) gaps.push(origin)
  if (registered) {
    const grants = qualificationGrants(opts.env), dry = await dryLanes(db, now)
    const probes = await db.workLoopReceipt.findMany({
      where: { kind: 'move', createdAt: { gt: new Date(asOf.getTime() - PROBE_TTL_MS), lte: asOf }, evidence: { path: ['qualificationProbe', 'recipe'], equals: o.recipe } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }) as Loop[]
    const laneOf = new Map((await db.workLoopSession.findMany({ where: { id: { in: probes.map(p => p.sessionId) } }, select: { id: true, lane: true } })).map(s => [s.id, s.lane]))
    for (const lane of LANES) {
      const grant = grants.get(`${lane}=${o.recipe}`)
      if (!grant) { gaps.push(`${lane}:recipe-not-granted`); continue }
      let why = 'no-fresh-probe'
      for (const row of probes.filter(p => laneOf.get(p.sessionId) === lane)) {
        const probe = evidenceOf(row, 'qualificationProbe')!
        const fault = probeFault(probe, o, recipe)
        // The newest probe speaks for the lane: a failed one is not passed over for an older one that passed.
        if (fault) { why = fault; break }
        const verdict = await verdictOn(db, row, hashOf(probe))
        if (!verdict) { why = 'probe-not-verified'; break }
        const pull = isAttendedLane(lane) || isInteractiveLane(lane)
        routes.push({ route_id: `lane:${lane}`, kind: pull ? 'attended' : 'unattended', instrument_id: probe.environment, principal: `lane:${lane}`, lane,
          request_key: key, allowed_recipe: o.recipe, recipe_digest: recipe.digest, grant_ref: `env:QUALIFICATION_GRANTS#${lane}=${o.recipe}`,
          capability_receipt_ref: `loop-receipt:${row.id}`, authorization_readback_ref: `loop-receipt:${verdict.id}`, verifier: verdict.by,
          observed_at: row.createdAt.toISOString(), expires_at: new Date(row.createdAt.getTime() + PROBE_TTL_MS).toISOString(),
          revoked: false, available: !dry.has(lane), can_access_private: grant.private, allowed_isolation: recipe.isolation, automatic_dispatch_allowed: !pull })
        why = ''
        break
      }
      if (why) gaps.push(`${lane}:${why}`)
    }
  }
  const snapshot = { at: now.toISOString(), expires_at: new Date(now.getTime() + 60_000).toISOString(), requester_session: 'server',
    coverage_complete: recipe?.operation === 'browser/offline-webgl@1' ? routes.length > 0 && gaps.length === 0 : true, source_refs: ['work_loop_receipts', 'env:QUALIFICATION_GRANTS'], routes, authorized_request_keys: origin ? [] : [key], ship_authorities: [] }
  return { key, snapshot, gaps }
}
/** The digest a verdict must name for a probe. */
export const hashOf = (v: unknown): string => createHash('sha256').update(canonicalJson(v)).digest('hex')

export type QualificationFit = { key: string | null; obligation: Obligation | null; lane: string | null; offers: string[]; reason: string }
/**
 * Which lanes may take this ticket now. Null when the ticket needs no database check, so every other ticket is untouched.
 * The one question asked at filing, at each claim, and when a hold lifts, a ticket is steered or a failure is retried.
 */
export async function qualificationFit(db: Db, t: { basis: unknown; brief?: string | null }, opts: { now?: Date; env?: Env; named?: readonly string[] } = {}): Promise<QualificationFit | null> {
  const brief = t.brief ?? ''
  if (!needsLocalPg(t.basis, brief)) return null
  const unfit = (why: string, key: string | null = null, obligation: Obligation | null = null): QualificationFit =>
    ({ key, obligation, lane: null, offers: [], reason: `${NEEDS_QUALIFIED_LANE}: ${why}`.slice(0, 1000) })
  let o: Obligation
  try { o = readQualification('Obligation', obligationOf(t.basis, brief)) as Obligation }
  catch (e) { return unfit(`the ticket carries no readable qualification obligation (${(e as Error).message}). See docs/LOCAL_FIRST_TESTING.md, section 6.`) }
  const now = opts.now ?? new Date()
  const { key, snapshot, gaps } = await qualificationSnapshot(db, o, { now, env: opts.env })
  const routes = snapshot.routes.filter(r => !opts.named || opts.named.includes(r.lane as string))
  const ask = (rs: Json[]) => decideQualification(o, { ...snapshot, routes: rs }, now.toISOString()) as { state: string; route_id: string | null; reasons: string[] }
  const best = ask(routes)
  const offers = routes.filter(r => ask([r]).route_id).map(r => r.lane as string)
  const lane = best.route_id ? best.route_id.replace(/^lane:/, '') : null
  if (lane) return { key, obligation: o, lane, offers, reason: '' }
  return unfit(`${best.state}: ${[...gaps, ...best.reasons.filter(r => r !== 'no_routes_observed')].join('; ')}. Prove a lane with the registered scoped probe, then lift the hold.`, key, o)
}
/** Why a ticket may not rest ready in this lane, or null when it may. */
export async function qualificationRefusal(db: Db, t: { basis: unknown; brief?: string | null }, lane: string, now = new Date()): Promise<string | null> {
  const fit = await qualificationFit(db, t, { now })
  if (!fit || fit.offers.includes(lane)) return null
  return fit.lane ? `${NEEDS_QUALIFIED_LANE}: ${lane} is not proven for this check. Steer it to ${fit.offers.join(' or ')}.` : fit.reason
}

