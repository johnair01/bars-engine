/**
 * @file Quest context reconcile: compare what a quest last inherited with what the campaign graph holds now
 * (ticket cmxmh95f600mz1lobqt9q9mmy; Wendell via chat: "be graph aware in aligning quests that haven't updated the new
 * contexts they find themselves in").
 * @description Pure and read-only. It sits on the snapshot the graph-aware resolver reads (resolver.ts, PR #1156) and
 * builds no second graph engine: the caller loads the edges, rulings and records it already has and hands them in.
 * It tells stale context (the world moved) from changed desire (the quest's own ask was ruled differently), and only
 * proposes. It never writes, never mints, and never turns a campaign id into a LensGoal.
 * Identity rules: an id the store cannot place, or one this reader may not see, never enters a refreshed context. The
 * collective campaign (`campaign`) and the personal LensGoal (`personalGoal`) are two alignments; neither fills in for
 * the other. context-reconcile-db.ts resolves both from the store and calls this at work entry and resumption.
 * Proposals: retain, refresh_inheritance, integrate, defer, realign_authorized.
 */

export type Proposal = 'retain' | 'refresh_inheritance' | 'integrate' | 'defer' | 'realign_authorized'
export type Status = 'current' | 'stale' | 'changed_desire' | 'conflict' | 'unmapped' | 'busy'

export interface Ruling { id: string; subject: string; value: string; superseded?: boolean }
export interface Bar { id: string; charge?: string }

/** What a quest holds from the last time it looked at its surroundings. */
export interface Inherited {
  at: string
  /** The collective campaign's record id. Never a LensGoal. */
  campaign?: string
  /** The personal LensGoal's id, as the lens_goals table holds it. Never a campaign. */
  personalGoal?: string
  ancestors: string[]
  dependencies: string[]
  rulings: Ruling[]
  creations: string[]
  bars: Bar[]
  /** Charge reference carried by id; reconcile never copies it into a second record. */
  chargeRef?: string
  fingerprint?: string
}

/** The same fields read from the graph now, plus what replaced what. */
export interface Current extends Omit<Inherited, 'at' | 'fingerprint'> {
  asOf: string
  /** old id -> the id that supersedes it (a `supersedes` edge read backwards). */
  supersededBy: Record<string, string>
  /** Ids the graph cannot place (no edge evidence). Never forced into a mapping. */
  unplaced?: string[]
  /** Ids that exist and are private to this reader. Named so a repair can find them; never inherited. */
  unauthorized?: string[]
  /** Why the collective root cannot be relied on, when it cannot. While set, nothing is refreshed. */
  unresolvedRoot?: string
  /** Subjects the graph answers in more than one way (two campaigns, neither inside the other). */
  ambiguous?: { subject: string; ids: string[] }[]
}

export interface Quest {
  id: string
  state: string
  /** A worker holds it now. Reconcile still reports, and proposes nothing that touches it. */
  activeWorker?: boolean
  /** The subject of the ruling that states this quest's own desire; a changed value there is changed desire. */
  desireSubject: string
  inherited: Inherited
}

export interface Change { kind: string; id: string; from?: string; to?: string; evidence: string[] }
export interface Delta {
  quest: string
  status: Status
  proposal: Proposal
  changes: Change[]
  conflicts: { subject: string; rulings: string[] }[]
  /** The inheritance that would replace the old one; null unless the proposal is refresh_inheritance or integrate. */
  refreshed: Inherited | null
  /** Why a write is not offered, when it is not. */
  held: string | null
  /** Stable for the same evidence, so a replay is recognised and writes nothing. */
  fingerprint: string
}

const uniq = (a: string[]) => [...new Set(a)].sort()
const barIds = (b: Bar[]) => b.map(x => x.id).sort()

function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

export type AlignmentStatus = 'resolved' | 'unresolved' | 'ambiguous' | 'unauthorized'

/** The columns of a LensGoal that decide its identity. */
export interface GoalRow { id: string; stableKey: string; playerId: string; title: string; cadence: string; status: string; supersededById: string | null }
export interface PersonalAlignment {
  status: AlignmentStatus
  /** What the ticket's contract says, untouched. */
  declared: string | null
  /** The LensGoal's own id; null unless resolved. */
  goal: string | null
  title?: string
  cadence?: string
  reason?: string
  /** True when the resolved LensGoal can still serve new work; false when it is closed history. */
  eligibleForFutureWork?: boolean
  /** The stored LensGoal status when its identity resolved. */
  goalStatus?: string
  /** The id that replaced a superseded goal, when its row names one. */
  supersededBy?: string | null
  /** True when the goal is closed to future work and resolved only for historical attribution. */
  historicalOnly?: boolean
}

/** `future` (the default) answers whether a goal can serve work now; `historical` also resolves a closed goal's identity. */
export type GoalPurpose = 'future' | 'historical'
export interface GoalResolutionOptions { purpose?: GoalPurpose }

/** Goals a ticket can no longer serve: what goalFrontier leaves out, and a goal already completed. A draft or parked goal
 * is not closed, so a ticket that already names one keeps it; goalOptions offers active goals and proposed ones (draft). */
export const CLOSED_GOALS = ['archived', 'superseded', 'skipped', 'complete']

/**
 * Resolve a declared goal against the rows the lens_goals table answered for that exact id or stable key. The shape of
 * the string proves nothing: a goal is one because its row exists and belongs to a person the council serves, and only
 * an open goal is eligible for future work. A historical read also resolves a closed goal as identity, never as future
 * eligibility; unresolved, ambiguous and unauthorized stay as they are.
 */
export function resolveGoal(declared: string | undefined | null, rows: GoalRow[], owners: string[], opts: GoalResolutionOptions = {}): PersonalAlignment {
  const key = (declared ?? '').trim().replace(/^goal:/, '')
  const none = (status: AlignmentStatus, reason: string): PersonalAlignment => ({ status, declared: key || null, goal: null, reason,
    ...(opts.purpose === 'historical' ? { eligibleForFutureWork: false } : {}) })
  if (!key) return none('unresolved', 'the ticket names no goal')
  const hits = rows.filter(g => g.id === key || g.stableKey === key)
  if (!hits.length) return none('unresolved', 'no LensGoal has this id or stable key')
  if (new Set(hits.map(g => g.id)).size > 1) return none('ambiguous', 'more than one LensGoal answers to this key')
  const g = hits[0]
  if (!owners.includes(g.playerId)) return none('unauthorized', 'the LensGoal belongs to a player the council does not serve')
  if (CLOSED_GOALS.includes(g.status)) {
    const closed = `the LensGoal is ${g.status}${g.supersededById ? `; ${g.supersededById} replaced it` : ''}`
    if (opts.purpose !== 'historical') return none('unresolved', closed)
    return {
      status: 'resolved', declared: key, goal: g.id, title: g.title, cadence: g.cadence,
      eligibleForFutureWork: false, goalStatus: g.status, supersededBy: g.supersededById, historicalOnly: true,
      reason: `${closed}; historical identity only, not eligible for future work`,
    }
  }
  return { status: 'resolved', declared: key, goal: g.id, title: g.title, cadence: g.cadence,
    eligibleForFutureWork: true, goalStatus: g.status }
}

/** The ids that may not be inherited: those the store cannot place and those this reader may not see. */
const blockedIds = (cur: Current) => new Set([...(cur.unplaced ?? []), ...(cur.unauthorized ?? [])])

export function reconcile(q: Quest, cur: Current): Delta {
  const inh = q.inherited
  const changes: Change[] = []
  const conflicts: Delta['conflicts'] = []
  const unplaced = blockedIds(cur)

  // A blocked id the quest already holds is taken back out, and the delta says so.
  const held = [inh.campaign, ...inh.ancestors, ...inh.dependencies, ...inh.rulings.map(r => r.id), ...inh.creations, ...barIds(inh.bars)]
  for (const id of uniq(held.filter((x): x is string => !!x && unplaced.has(x)))) changes.push({ kind: 'identity_withdrawn', id, evidence: [id] })
  if (inh.campaign && !cur.campaign && !unplaced.has(inh.campaign)) changes.push({ kind: 'campaign_withdrawn', id: inh.campaign, from: inh.campaign, evidence: [`campaign:${inh.campaign}`] })
  if (inh.personalGoal !== cur.personalGoal) {
    const id = (cur.personalGoal ?? inh.personalGoal)!
    changes.push({ kind: cur.personalGoal ? 'personal_goal' : 'personal_goal_withdrawn', id, from: inh.personalGoal, to: cur.personalGoal, evidence: [`goal:${id}`] })
  }

  if (inh.campaign !== cur.campaign && cur.campaign && !unplaced.has(cur.campaign))
    changes.push({ kind: 'campaign', id: cur.campaign, from: inh.campaign, to: cur.campaign, evidence: [`campaign:${cur.campaign}`] })

  const ancestorsNew = cur.ancestors.filter(a => !inh.ancestors.includes(a) && !unplaced.has(a))
  for (const a of ancestorsNew) changes.push({ kind: 'ancestor_added', id: a, evidence: [a] })
  for (const a of inh.ancestors.filter(a => !cur.ancestors.includes(a) && !cur.supersededBy[a] && !unplaced.has(a)))
    changes.push({ kind: 'ancestor_removed', id: a, evidence: [a] })

  for (const d of inh.dependencies) {
    const to = cur.supersededBy[d]
    if (to && !unplaced.has(to) && !unplaced.has(d)) changes.push({ kind: 'dependency_superseded', id: d, from: d, to, evidence: [`supersedes:${to}>${d}`] })
  }
  for (const d of cur.dependencies.filter(d => !inh.dependencies.includes(d) && !Object.values(cur.supersededBy).includes(d) && !unplaced.has(d)))
    changes.push({ kind: 'dependency_added', id: d, evidence: [d] })

  // Rulings: two live rulings on one subject with different values conflict; nothing is chosen between them.
  const live = cur.rulings.filter(r => !r.superseded && !unplaced.has(r.id))
  for (const a of cur.ambiguous ?? []) conflicts.push({ subject: a.subject, rulings: uniq(a.ids) })
  const bySubject = new Map<string, Ruling[]>()
  for (const r of live) bySubject.set(r.subject, [...(bySubject.get(r.subject) ?? []), r])
  for (const [subject, rs] of bySubject)
    if (new Set(rs.map(r => r.value)).size > 1) conflicts.push({ subject, rulings: rs.map(r => r.id).sort() })
  let desireMoved = false
  for (const r of live) {
    if (conflicts.some(c => c.subject === r.subject)) continue
    const known = inh.rulings.find(k => k.id === r.id)
    if (known) continue
    const before = inh.rulings.find(k => k.subject === r.subject && !k.superseded)
    if (r.subject === q.desireSubject && before && before.value !== r.value) {
      desireMoved = true
      changes.push({ kind: 'desire_ruling', id: r.id, from: before.value, to: r.value, evidence: [r.id, before.id] })
    } else changes.push({ kind: 'ruling_added', id: r.id, evidence: [r.id] })
  }

  for (const c of cur.creations.filter(c => !inh.creations.includes(c) && !unplaced.has(c)))
    changes.push({ kind: 'creation_matured', id: c, evidence: [c] })
  for (const b of cur.bars.filter(b => !barIds(inh.bars).includes(b.id) && !unplaced.has(b.id)))
    changes.push({ kind: 'bar_qualified', id: b.id, evidence: [b.id, ...(b.charge ? [`charge:${b.charge}`] : [])] })

  const fingerprint = hash(JSON.stringify([q.id, changes, conflicts, cur.unresolvedRoot ?? '', uniq([...unplaced])]))
  const base = { quest: q.id, changes, conflicts, fingerprint }

  if (conflicts.length)
    return { ...base, status: 'conflict', proposal: 'defer', refreshed: null, held: 'Live rulings or typed links disagree on a subject; a person decides which stands.' }
  // An unresolved root outranks new evidence: the delta is shown, and nothing under that root is refreshed.
  if (cur.unresolvedRoot && !desireMoved)
    return { ...base, status: 'unmapped', proposal: q.activeWorker ? 'defer' : 'retain', refreshed: null, held: cur.unresolvedRoot }
  if (!changes.length)
    return { ...base, status: unplaced.size ? 'unmapped' : 'current', proposal: 'retain', refreshed: null, held: null }
  if (desireMoved)
    return { ...base, status: 'changed_desire', proposal: 'realign_authorized', refreshed: null,
      held: 'His desire for this quest was ruled differently. Only an authorized realignment may change it; context refresh never does.' }
  if (q.activeWorker)
    return { ...base, status: 'busy', proposal: 'defer', refreshed: null, held: 'A worker holds this quest; the delta is shown and nothing is proposed against it.' }

  const onlyAdditions = changes.every(c => c.kind === 'creation_matured' || c.kind === 'bar_qualified' || c.kind === 'ruling_added')
  return { ...base, status: 'stale', proposal: onlyAdditions ? 'integrate' : 'refresh_inheritance', refreshed: refresh(inh, cur), held: null }
}

/**
 * The new inheritance: same shape, current values, charge reference kept by id (no copy, no mint). Every list passes the
 * same filter, so an id that is unplaced or unauthorized now cannot ride in from either side. A superseded dependency
 * whose replacement is blocked stays as it was.
 */
export function refresh(inh: Inherited, cur: Current): Inherited {
  const blocked = blockedIds(cur)
  const ok = (id: string) => !blocked.has(id)
  const bars = [...inh.bars, ...cur.bars.filter(b => !barIds(inh.bars).includes(b.id))].filter(b => ok(b.id))
  const chargeRef = inh.chargeRef ?? cur.chargeRef
  const next: Inherited = {
    at: cur.asOf,
    campaign: cur.campaign && ok(cur.campaign) ? cur.campaign : undefined,
    personalGoal: cur.personalGoal,
    ancestors: uniq(cur.ancestors.filter(ok)),
    dependencies: uniq(inh.dependencies.concat(cur.dependencies).filter(ok).map(d => (cur.supersededBy[d] && ok(cur.supersededBy[d]) ? cur.supersededBy[d] : d))),
    rulings: cur.rulings.filter(r => !r.superseded && ok(r.id)),
    creations: uniq([...inh.creations, ...cur.creations].filter(ok)),
    bars,
    chargeRef: chargeRef && ok(chargeRef) ? chargeRef : undefined,
  }
  next.fingerprint = hash(JSON.stringify([next.campaign, next.personalGoal, next.ancestors, next.dependencies, barIds(next.bars), next.creations]))
  return next
}
