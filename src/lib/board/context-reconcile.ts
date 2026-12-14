/**
 * @file Quest context reconcile: compare what a quest last inherited with what the campaign graph holds now
 * (ticket cmxmh95f600mz1lobqt9q9mmy; Wendell via chat: "be graph aware in aligning quests that haven't updated the new
 * contexts they find themselves in").
 * @description Pure and read-only. It sits on the snapshot the graph-aware resolver reads (resolver.ts, PR #1156) and
 * builds no second graph engine: the caller loads the edges, rulings and records it already has and hands them in.
 * It tells stale context (the world moved) from changed desire (the quest's own ask was ruled differently), and only
 * proposes. It never writes, never mints, and never turns a campaign id into a LensGoal.
 * Proposals: retain, refresh_inheritance, integrate, defer, realign_authorized.
 */

export type Proposal = 'retain' | 'refresh_inheritance' | 'integrate' | 'defer' | 'realign_authorized'
export type Status = 'current' | 'stale' | 'changed_desire' | 'conflict' | 'unmapped' | 'busy'

export interface Ruling { id: string; subject: string; value: string; superseded?: boolean }
export interface Bar { id: string; charge?: string }

/** What a quest holds from the last time it looked at its surroundings. */
export interface Inherited {
  at: string
  campaign?: string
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

/** A campaign id is a campaign node, not a LensGoal; a goal field that carries one is refused. */
export function isCampaignId(id: string): boolean { return /^(campaign|quest):/i.test(id.trim()) }
export function asGoal(id: string): string | null { return id.trim() && !isCampaignId(id) ? id.trim() : null }

export function reconcile(q: Quest, cur: Current): Delta {
  const inh = q.inherited
  const changes: Change[] = []
  const conflicts: Delta['conflicts'] = []
  const unplaced = new Set(cur.unplaced ?? [])

  if (inh.campaign !== cur.campaign && cur.campaign && !unplaced.has(cur.campaign))
    changes.push({ kind: 'campaign', id: cur.campaign, from: inh.campaign, to: cur.campaign, evidence: [`campaign:${cur.campaign}`] })

  const ancestorsNew = cur.ancestors.filter(a => !inh.ancestors.includes(a) && !unplaced.has(a))
  for (const a of ancestorsNew) changes.push({ kind: 'ancestor_added', id: a, evidence: [a] })
  for (const a of inh.ancestors.filter(a => !cur.ancestors.includes(a) && !cur.supersededBy[a]))
    changes.push({ kind: 'ancestor_removed', id: a, evidence: [a] })

  for (const d of inh.dependencies) {
    const to = cur.supersededBy[d]
    if (to) changes.push({ kind: 'dependency_superseded', id: d, from: d, to, evidence: [`supersedes:${to}>${d}`] })
  }
  for (const d of cur.dependencies.filter(d => !inh.dependencies.includes(d) && !Object.values(cur.supersededBy).includes(d) && !unplaced.has(d)))
    changes.push({ kind: 'dependency_added', id: d, evidence: [d] })

  // Rulings: two live rulings on one subject with different values conflict; nothing is chosen between them.
  const live = cur.rulings.filter(r => !r.superseded)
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

  const fingerprint = hash(JSON.stringify([q.id, cur.asOf && '', changes, conflicts]))
  const base = { quest: q.id, changes, conflicts, fingerprint }

  if (conflicts.length)
    return { ...base, status: 'conflict', proposal: 'defer', refreshed: null, held: 'Live rulings disagree on a subject; a person decides which stands.' }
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

/** The new inheritance: same shape, current values, charge reference kept by id (no copy, no mint), no goal written. */
export function refresh(inh: Inherited, cur: Current): Inherited {
  const next: Inherited = {
    at: cur.asOf,
    campaign: cur.campaign ?? inh.campaign,
    ancestors: uniq(cur.ancestors),
    dependencies: uniq(inh.dependencies.concat(cur.dependencies).map(d => cur.supersededBy[d] ?? d)),
    rulings: cur.rulings.filter(r => !r.superseded),
    creations: uniq([...inh.creations, ...cur.creations]),
    bars: [...inh.bars, ...cur.bars.filter(b => !barIds(inh.bars).includes(b.id))],
    chargeRef: inh.chargeRef ?? cur.chargeRef,
  }
  next.fingerprint = hash(JSON.stringify([next.campaign, next.ancestors, next.dependencies, barIds(next.bars), next.creations]))
  return next
}
