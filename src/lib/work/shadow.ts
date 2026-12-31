/**
 * @file Shadow gates on claim and done for game-work tickets (audit pipeline-discipline-audit-2026-12-08, rows 2 and 3).
 * @description The audit found that 0 of 100 closed Claude tickets cite a canon record and only 10 carry the full
 * contract. This file records, and never refuses: when a picture, character or place ticket is claimed it notes which of
 * repo, files, done and goal the ticket lacks; when it is done it notes the same gaps and whether the closing move
 * carried a `cites` list of canon or bible record ids. Given ids become `cites` and `built_by` edges on the ticket.
 * Findings live on `basis.shadow` of the ticket. Turning refusal on waits for Wendell's answer on the board row
 * pipeline-discipline-gates-1; `wouldRefuse` is the one line a later switch reads.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { allTicketPages, ticketPages } from './ticket-read'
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
/**
 * Design-contract shadow (ticket cmxt8xpb108i7kv9njq7vub8f): at claim, done and close, whether a character or place
 * ticket is pinned to a design contract (artifactType character, environment or ui-surface; inheritance-requirements.ts)
 * and, once done, what the conformance tier logged in shadow mode. Never refuses; CONTRACT_GATES=enforce is the switch.
 */
export interface ContractEntry { at: string; move: 'claim' | 'done' | 'close'; pinned: boolean; findings: string[]; wouldRefuse: boolean }
export interface Shadow {
  claim?: ShadowEntry; done?: ShadowEntry; cites?: string[]; builtBy?: string[]; context?: ContextEntry
  contract?: { claim?: ContractEntry; done?: ContractEntry; close?: ContractEntry }
}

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

type PinLike = { requirements?: unknown } | null | undefined
type ReceiptLike = { shadow?: { tier?: string; requirement?: string; reason?: string }[]; tiers?: { conformance?: unknown[] } } | null | undefined

/** Pure: the design-contract finding for a move, or null when the ticket is neither character/place work nor pinned to a contract. */
export function contractFinding(t: T, move: ContractEntry['move'], now = new Date()): ContractEntry | null {
  const basis = (t.basis ?? {}) as { inheritance?: { pin?: PinLike; receipt?: ReceiptLike } }
  const reqs = Array.isArray(basis.inheritance?.pin?.requirements) ? (basis.inheritance!.pin!.requirements as unknown[]) : []
  const pinned = reqs.some((r) => typeof r === 'string' && r.endsWith('-design-contract'))
  const kind = gameKind(t.title, t.brief, basisRows(t.basis))
  if (!pinned && kind !== 'character' && kind !== 'place') return null
  const findings: string[] = []
  if (!pinned) findings.push(`no-contract-pin: ${kind} work without artifactType character, environment or ui-surface, so no design contract is required of it`)
  if (pinned && move !== 'claim') {
    const receipt = basis.inheritance?.receipt
    if (!receipt?.tiers?.conformance) findings.push('no-conformance-tier: the ticket finished with no inheritance receipt carrying the conformance tier')
    for (const m of receipt?.shadow ?? []) if (m.tier === 'conformance') findings.push(`conformance ${m.requirement}: ${m.reason}`)
  }
  return { at: now.toISOString(), move, pinned, findings, wouldRefuse: findings.length > 0 }
}

/**
 * True when CONTRACT_GATES=enforce: close_ticket and a look row refuse what the contract finding would refuse. Claim
 * stays record-only (the claim has happened by the time it is checked). Rollback: unset CONTRACT_GATES.
 */
export const contractGatesEnforced = (env: Record<string, string | undefined> = process.env) => env.CONTRACT_GATES === 'enforce'

/** A look names its contract as `contract: "<contract_id>@<sha>"` (the contract's sha256, at least 7 hex). */
export const CONTRACT_REF = /^[a-z0-9][a-z0-9._-]*@[0-9a-f]{7,64}$/

/** Pure: the finding for a look row about a character or place that names no design contract, or null. */
export function lookContractFinding(row: Record<string, unknown>): string | null {
  const text = [row.q, row.name, row.title].filter((v): v is string => typeof v === 'string').join(' ')
  const kind = gameKind(text, '')
  if (kind !== 'character' && kind !== 'place') return null
  const ref = typeof row.contract === 'string' ? row.contract.trim() : ''
  if (CONTRACT_REF.test(ref)) return null
  return ref ? `contract-shadow: contract "${ref.slice(0, 80)}" is not <contract_id>@<sha>`
    : `contract-shadow: a ${kind} look names no design contract (contract: "<contract_id>@<sha>")`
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
  // Read the basis as it is now: the done route writes the inheritance receipt after the move, and a save from the
  // ticket as it was read before would drop that receipt.
  const cur = await db.workTicket.findUnique({ where: { id: t.id }, select: { basis: true } }).catch(() => null)
  const basis = ((cur ? cur.basis : t.basis) ?? {}) as Record<string, unknown>
  const prior = (basis.shadow ?? {}) as Shadow
  const shadow = { ...prior, ...patch, ...(patch.contract ? { contract: { ...(prior.contract ?? {}), ...patch.contract } } : {}) }
  await db.workTicket.update({ where: { id: t.id }, data: { basis: { ...basis, shadow } as unknown as Prisma.InputJsonValue } })
}

/** Record a claim's gaps. Never throws and never refuses: the claim has already happened. */
export async function recordClaimShadow(db: Db, t: T, now = new Date()) {
  try {
    const f = claimFinding(t, now)
    const c = contractFinding(t, 'claim', now)
    if (f || c) await save(db, t, { ...(f ? { claim: f } : {}), ...(c ? { contract: { claim: c } } : {}) })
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
    // The contract finding reads the receipt the done route has just written, so it reads the ticket as it is now.
    const cur = await db.workTicket.findUnique({ where: { id: t.id }, select: { basis: true } }).catch(() => null)
    const c = contractFinding({ ...t, basis: cur ? cur.basis : t.basis }, 'done', now)
    await save(db, t, { context, ...(f ? { done: f } : {}), ...(cites.length ? { cites } : {}), ...(builtBy.length ? { builtBy } : {}),
      ...(c ? { contract: { done: c } } : {}) })
  } catch { /* a shadow check never stops work */ }
}

/** Record a close_ticket move's contract finding. Never throws and never refuses. */
export async function recordCloseShadow(db: Db, t: T, now = new Date()) {
  try {
    const c = contractFinding(t, 'close', now)
    if (c) await save(db, t, { contract: { close: c } })
  } catch { /* a shadow check never stops work */ }
}

export interface ShadowCount { lane: string; claims: number; claimsWouldRefuse: number; dones: number; donesWouldRefuse: number; noCites: number; noContext: number; contract: number; contractWouldRefuse: number }

/** Pure: would-refuse counts per lane from tickets' stored shadows, for entries at or after `since`. */
export function tallyShadow(rows: { lane: string; basis: unknown }[], since: Date): ShadowCount[] {
  const by = new Map<string, ShadowCount>()
  for (const r of rows) {
    const s = ((r.basis ?? {}) as { shadow?: Shadow }).shadow
    if (!s) continue
    const c = by.get(r.lane) ?? { lane: r.lane, claims: 0, claimsWouldRefuse: 0, dones: 0, donesWouldRefuse: 0, noCites: 0, noContext: 0, contract: 0, contractWouldRefuse: 0 }
    if (s.claim && new Date(s.claim.at) >= since) { c.claims++; if (s.claim.wouldRefuse) c.claimsWouldRefuse++ }
    if (s.done && new Date(s.done.at) >= since) {
      c.dones++
      if (s.done.wouldRefuse) c.donesWouldRefuse++
      if (s.done.noCites) c.noCites++
    }
    if (s.context && new Date(s.context.at) >= since && !s.context.ok) c.noContext++
    for (const e of Object.values(s.contract ?? {})) if (e && new Date(e.at) >= since) { c.contract++; if (e.wouldRefuse) c.contractWouldRefuse++ }
    by.set(r.lane, c)
  }
  return [...by.values()].sort((a, b) => a.lane.localeCompare(b.lane))
}

/** The would-refuse counts per lane over the last `days`. */
export async function shadowCounts(db: PrismaClient, days = 1, now = new Date()) {
  const since = new Date(now.getTime() - days * 86_400_000)
  // Only basis.shadow, in pages: a year of tickets' whole basis is far past 5 MB (2026-12-30).
  const rows = await allTicketPages(ticketPages<{ id: string; createdAt: Date; lane: string; basis: unknown }>(db, { page: 500,
    where: Prisma.sql`lane <> 'box-execution' AND updated_at >= ${since}`, fields: Prisma.sql`lane, jsonb_build_object('shadow', basis -> 'shadow') AS basis` }))
  return { days, since: since.toISOString(), lanes: tallyShadow(rows, since) }
}
