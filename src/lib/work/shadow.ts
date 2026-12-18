/**
 * @file Shadow gates on claim and done for game-work tickets (audit pipeline-discipline-audit-2026-12-08, rows 2 and 3).
 * @description The audit found that 0 of 100 closed Claude tickets cite a canon record and only 10 carry the full
 * contract. This file records, and never refuses: when a picture, character or place ticket is claimed it notes which of
 * repo, files, done and goal the ticket lacks; when it is done it notes the same gaps and whether the closing move
 * carried a `cites` list of canon or bible record ids. Given ids become `cites` and `built_by` edges on the ticket.
 * Findings live on `basis.shadow` of the ticket. Turning refusal on waits for Wendell's answer on the board row
 * pipeline-discipline-gates-1; `wouldRefuse` is the one line a later switch reads.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { contractGaps, contractOf, type ContractField } from './contract'
import { ticketKind } from './lanes'
import { contextFinding } from './claude-context'
import { writeEdges } from '@/lib/board/edges-write'
import { nodeId, prNode, type Edge } from '@/lib/board/edges'

type Db = PrismaClient | Prisma.TransactionClient

export type GameKind = 'picture' | 'character' | 'place'
const CHARACTER = /\b(character|npc|avatar|body|bodies|head|hair|sprite|walker|elder|giver|figure|creature|spirit|people|person|villagers?)\b/i
const PLACE = /\b(place|village|homestead|environment|sect|court|map|forest|mountain|hall|dojo|room|scene|world|terrain|building)\b/i

/** The game-work kind of a ticket, or null for anything else (a plain build, a design question, an ops ticket). */
export function gameKind(title: string, brief = '', rows: string[] = []): GameKind | null {
  if (ticketKind(title, brief, rows) === 'picture') return 'picture'
  if (CHARACTER.test(title)) return 'character'
  if (PLACE.test(title)) return 'place'
  return null
}

export interface ShadowEntry {
  at: string
  kind: GameKind
  /** Contract fields the ticket lacks (repo, files, done, goal). */
  missing: ContractField[]
  /** Done only: the closing move named no canon or bible record ids. */
  noCites?: boolean
  /** True when a switched-on gate would have refused this move. */
  wouldRefuse: boolean
}
export interface ContextEntry { at: string; receipts: number; cited: string[]; matched: string[]; ok: boolean; wouldRefuse: boolean }
export interface Shadow { claim?: ShadowEntry; done?: ShadowEntry; cites?: string[]; builtBy?: string[]; context?: ContextEntry }

const ID = /^[A-Za-z0-9._:\/#@-]{1,200}$/
/** A list of ids from a list or a comma string: trimmed, shaped like an id, no repeats, at most 50. */
export function cleanIds(v: unknown): string[] {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []
  const out: string[] = []
  for (const x of raw) {
    const s = typeof x === 'string' ? x.trim() : ''
    if (s && ID.test(s) && !out.includes(s)) out.push(s)
  }
  return out.slice(0, 50)
}

interface T { id: string; title: string; brief: string; basis: unknown }
const basisRows = (basis: unknown): string[] => {
  const r = (basis as { rows?: unknown } | null)?.rows
  return Array.isArray(r) ? r.filter((x): x is string => typeof x === 'string') : []
}

/** Pure: what a claim of this ticket lacks, or null when it is not game work. */
export function claimFinding(t: T, now = new Date()): ShadowEntry | null {
  const kind = gameKind(t.title, t.brief, basisRows(t.basis))
  if (!kind) return null
  const missing = contractGaps(contractOf(t.basis, t.brief))
  return { at: now.toISOString(), kind, missing, wouldRefuse: missing.length > 0 }
}

/** Pure: what a done move lacks, or null when the ticket is not game work. */
export function doneFinding(t: T, cites: string[], now = new Date()): ShadowEntry | null {
  const kind = gameKind(t.title, t.brief, basisRows(t.basis))
  if (!kind) return null
  const missing = contractGaps(contractOf(t.basis, t.brief))
  const noCites = cites.length === 0
  return { at: now.toISOString(), kind, missing, noCites, wouldRefuse: missing.length > 0 || noCites }
}

/** The edges a done move names: ticket cites each record, and is built_by each pull request or record. */
export function shadowEdges(ticketId: string, cites: string[], builtBy: string[]): Edge[] {
  const from = `ticket:${ticketId}`
  return [
    ...cites.map(c => ({ from, to: nodeId(c, 'record'), kind: 'cites' as const })),
    ...builtBy.map(b => ({ from, to: prNode(b) ?? nodeId(b, 'record'), kind: 'built_by' as const })),
  ]
}

async function save(db: Db, t: T, patch: Partial<Shadow>) {
  const basis = (t.basis ?? {}) as Record<string, unknown>
  const shadow = { ...((basis.shadow ?? {}) as Shadow), ...patch }
  await db.workTicket.update({ where: { id: t.id }, data: { basis: { ...basis, shadow } as unknown as Prisma.InputJsonValue } })
}

/** Record a claim's gaps. Never throws and never refuses: the claim has already happened. */
export async function recordClaimShadow(db: Db, t: T, now = new Date()) {
  try {
    const f = claimFinding(t, now)
    if (f) await save(db, t, { claim: f })
  } catch { /* a shadow check never stops work */ }
}

/** Record a done move's gaps and write its `cites` and `built_by` edges. Never throws and never refuses. */
export async function recordDoneShadow(db: Db, t: T, body: { cites?: unknown; built_by?: unknown; context?: unknown }, now = new Date()) {
  try {
    // Every ticket, not only game work: a done move is checked for the context receipt the server wrote (claude-context.ts).
    const ctx = contextFinding(t.basis, cleanIds(body.context))
    const context: ContextEntry = { at: now.toISOString(), receipts: ctx.receipts, cited: ctx.cited, matched: ctx.matched, ok: ctx.ok, wouldRefuse: !ctx.ok }
    const cites = cleanIds(body.cites), builtBy = cleanIds(body.built_by)
    const f = doneFinding(t, cites, now)
    if (cites.length || builtBy.length) await writeEdges(db, shadowEdges(t.id, cites, builtBy), 'ticket')
    await save(db, t, { context, ...(f ? { done: f } : {}), ...(cites.length ? { cites } : {}), ...(builtBy.length ? { builtBy } : {}) })
  } catch { /* a shadow check never stops work */ }
}

export interface ShadowCount { lane: string; claims: number; claimsWouldRefuse: number; dones: number; donesWouldRefuse: number; noCites: number; noContext: number }

/** Pure: would-refuse counts per lane from tickets' stored shadows, for entries at or after `since`. */
export function tallyShadow(rows: { lane: string; basis: unknown }[], since: Date): ShadowCount[] {
  const by = new Map<string, ShadowCount>()
  for (const r of rows) {
    const s = ((r.basis ?? {}) as { shadow?: Shadow }).shadow
    if (!s) continue
    const c = by.get(r.lane) ?? { lane: r.lane, claims: 0, claimsWouldRefuse: 0, dones: 0, donesWouldRefuse: 0, noCites: 0, noContext: 0 }
    if (s.claim && new Date(s.claim.at) >= since) { c.claims++; if (s.claim.wouldRefuse) c.claimsWouldRefuse++ }
    if (s.done && new Date(s.done.at) >= since) {
      c.dones++
      if (s.done.wouldRefuse) c.donesWouldRefuse++
      if (s.done.noCites) c.noCites++
    }
    if (s.context && new Date(s.context.at) >= since && !s.context.ok) c.noContext++
    by.set(r.lane, c)
  }
  return [...by.values()].sort((a, b) => a.lane.localeCompare(b.lane))
}

/** The would-refuse counts per lane over the last `days`. */
export async function shadowCounts(db: PrismaClient, days = 1, now = new Date()) {
  const since = new Date(now.getTime() - days * 86_400_000)
  const rows = await db.workTicket.findMany({ where: { lane: { not: 'box-execution' }, updatedAt: { gte: since } }, select: { lane: true, basis: true } })
  return { days, since: since.toISOString(), lanes: tallyShadow(rows, since) }
}
