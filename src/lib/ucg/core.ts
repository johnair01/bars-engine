/**
 * Universal Creative Grammar Foundry 001: neutral atlas, audit, dialect resolver.
 * Pure functions. No AI, no clock, no randomness. The original deck is read, never rewritten.
 */
import { createHash } from 'node:crypto'

export const UCG_VERSION = 'ucg/0.1.0'
export const MOVES = ['wake_up', 'open_up', 'clean_up', 'grow_up', 'show_up'] as const
export const FACES = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] as const
export const DOMAINS = ['RAISE_AWARENESS', 'SKILLFUL_ORGANIZING', 'DIRECT_ACTION', 'GATHERING_RESOURCES'] as const
export const CAP_TO_CHANNEL: Record<string, string> = {
  agency: 'fire', connection: 'water', exploration: 'metal', rest: 'earth', participation: 'wood',
}
const OUTPUT_BY_MOVE: Record<string, string> = {
  wake_up: 'awareness', open_up: 'experience', clean_up: 'insight', grow_up: 'wisdom', show_up: 'artifact',
}
export const DIALECT_FIELDS = ['title', 'primaryQuestion', 'campaignQuestion', 'action', 'flavor'] as const
export type DialectField = (typeof DIALECT_FIELDS)[number]

export interface DeckCard { id: string; kind: string; num?: string; move?: string; operation?: string; domain?: string; outputBar?: string;
  title?: string; submovePrompt?: string; primaryQuestion?: string; campaignQuestion?: string; optimizesFor?: string;
  forbiddenMoves?: string[]; failureModes?: string[]; remediation?: string; action?: string; flavor?: string;
  capabilities?: string[]; applications?: { context: string; example: string }[]; status?: string; defaultSubject?: string }
export interface Deck { version: string; counts: Record<string, number>; cards: DeckCard[] }
export interface NeutralOps { ops: Record<string, Record<string, { label: string; question: string }>>;
  domains: Record<string, { abbr: string; definition: string; short: string }> }
export interface Dialect { id: string; label: string; status: string; source: string; inherits: string; note: string;
  entries?: Record<string, Partial<Record<DialectField, string>> & { proposed?: boolean }> }

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const neutralId = (move: string, domainAbbr: string, face: string) => `ucg1:${move}:${domainAbbr}:${face}`

export interface AtlasRow {
  neutralId: string; sourceId: string; num: string
  move: string; face: string; domain: string; domainAbbr: string
  stableOperation: string        // move x face, same in every domain
  outputType: string             // fixed by move
  invariantRecipe: string        // what must hold in every dialect
  neutral: { title: string; prompt: string; domainDefinition: string; derived: true }
  authored: Pick<DeckCard, 'title' | 'primaryQuestion' | 'campaignQuestion' | 'action' | 'flavor' | 'submovePrompt'>
  capabilities: string[]
  channelsRestorable: string[]   // derived from capabilities with the canonical table, not authored on the card
  flags: string[]
}

export function buildAtlas(deck: Deck, n: NeutralOps): AtlasRow[] {
  const moves = deck.cards.filter((c) => c.kind === 'move')
  return moves.map((c) => {
    const d = n.domains[c.domain!]
    const op = n.ops[c.move!][c.operation!]
    const caps = c.capabilities ?? []
    return {
      neutralId: neutralId(c.move!, d.abbr, c.operation!), sourceId: c.id, num: c.num as string,
      move: c.move!, face: c.operation!, domain: c.domain!, domainAbbr: d.abbr,
      stableOperation: `${c.move}.${c.operation}`,
      outputType: c.outputBar!,
      invariantRecipe: `${op.label}; ends with one named action; output is one ${c.outputBar} BAR; the player decides to continue`,
      neutral: { title: `${op.label} · ${d.short}`, prompt: `${op.question} Domain: ${d.definition}.`, domainDefinition: d.definition, derived: true },
      authored: { title: c.title, primaryQuestion: c.primaryQuestion, campaignQuestion: c.campaignQuestion, action: c.action,
        flavor: c.flavor, submovePrompt: c.submovePrompt },
      capabilities: caps,
      channelsRestorable: caps.map((k) => CAP_TO_CHANNEL[k]),
      flags: [],
    }
  })
}

/** Lexicon audit. Reports, never rewrites. Each hit names the card, field, category and word. */
const LEX: Record<string, RegExp> = {
  harm_deficit: /\b(broke|depleted|scarc\w*|burn\s?out|exhaust\w*|tired|harm\w*|hurt\w*|wound\w*|deficit|shame|panic|overwhelm\w*|stuck|fail\w*)\b/i,
  conflict_resistance: /\b(resist\w*|fight\w*|defensiv\w*|confront\w*|conflict\w*|enem\w*|oppos\w*|discomfort|avoid\w*|push\s?back|power dynamic\w*|attack\w*)\b/i,
  money_org: /\b(money|fund\w*|donor\w*|budget\w*|campaign\w*|organi[sz]\w*|team\w*|milestone\w*|revenue|pledge\w*)\b/i,
  activism_register: /\b(ally|allies|allyship|justice|privilege\w*|marginali[sz]\w*|oppress\w*|movement\w*|protest\w*|advocat\w*)\b/i,
}
export interface AuditHit { cardId: string; field: string; category: string; word: string }
export function textFields(c: DeckCard): [string, string][] {
  const out: [string, string][] = []
  for (const k of ['title', 'submovePrompt', 'primaryQuestion', 'campaignQuestion', 'optimizesFor', 'remediation', 'action', 'flavor'] as const)
    if (c[k]) out.push([k, c[k] as string])
  ;(c.forbiddenMoves ?? []).forEach((t, i) => out.push([`forbiddenMoves[${i}]`, t]))
  ;(c.failureModes ?? []).forEach((t, i) => out.push([`failureModes[${i}]`, t]))
  ;(c.applications ?? []).forEach((a, i) => { out.push([`applications[${i}].context`, a.context]); out.push([`applications[${i}].example`, a.example]) })
  return out
}
export function auditDeck(deck: Deck) {
  const hits: AuditHit[] = []
  for (const c of deck.cards.filter((x) => x.kind === 'move'))
    for (const [field, text] of textFields(c))
      for (const [category, re] of Object.entries(LEX)) {
        const m = text.match(re); if (m) hits.push({ cardId: c.id, field, category, word: m[0].toLowerCase() })
      }
  const byCategory: Record<string, number> = {}, cardsByCategory: Record<string, Set<string>> = {}
  for (const h of hits) { byCategory[h.category] = (byCategory[h.category] ?? 0) + 1; (cardsByCategory[h.category] ??= new Set()).add(h.cardId) }
  return { hits, byCategory, cardsByCategory: Object.fromEntries(Object.entries(cardsByCategory).map(([k, v]) => [k, [...v].sort()])) }
}

/** Cross-domain capability variance per move x face: the neutral vocabulary needs one answer, the deck gives up to four. */
export function capabilityVariance(deck: Deck) {
  const g: Record<string, Set<string>> = {}
  for (const c of deck.cards.filter((x) => x.kind === 'move')) (g[`${c.move}.${c.operation}`] ??= new Set()).add([...(c.capabilities ?? [])].sort().join('+'))
  return Object.entries(g).filter(([, v]) => v.size > 1).map(([k, v]) => ({ key: k, variants: [...v].sort() })).sort((a, b) => a.key.localeCompare(b.key))
}

export interface Resolved { cardId: string; dialect: string; fields: Record<string, { text: string; from: string }>; notes: string[] }
/** Deterministic dialect selection. A field comes from the dialect entry, else the authored card, else the neutral base; `from` always says which. */
export function resolve(rows: AtlasRow[], dialects: Dialect[], dialectId: string, cardId: string): Resolved {
  const r = rows.find((x) => x.sourceId === cardId || x.neutralId === cardId)
  if (!r) throw new Error(`unknown card ${cardId}`)
  const d = dialects.find((x) => x.id === dialectId)
  if (!d) throw new Error(`unknown dialect ${dialectId}`)
  const fields: Resolved['fields'] = {}
  const entry = d.entries?.[r.sourceId] ?? {}
  const notes: string[] = []
  for (const f of DIALECT_FIELDS) {
    const own = (entry as Record<string, unknown>)[f]
    if (typeof own === 'string') fields[f] = { text: own, from: `dialect:${d.id}` }
    else if (d.id === 'allyship-authored' || d.id === 'self-allyship') {
      const a = r.authored[f as keyof AtlasRow['authored']]
      if (a) fields[f] = { text: a, from: 'authored' }
    }
    if (!fields[f]) { fields[f] = { text: f === 'title' ? r.neutral.title : r.neutral.prompt, from: 'neutral' }; if (f !== 'title' && f !== 'primaryQuestion') delete fields[f] }
  }
  if (entry && (entry as { proposed?: boolean }).proposed) notes.push('proposed wording, not authored')
  if (d.status === 'candidate' && d.id !== 'self-allyship' && !d.entries?.[r.sourceId]) notes.push('dialect holds no entry for this card; neutral base shown')
  return { cardId: r.sourceId, dialect: d.id, fields, notes }
}

export function atlasDigest(rows: AtlasRow[]) { return sha256(JSON.stringify(rows.map((r) => [r.neutralId, r.sourceId, r.neutral.title, r.neutral.prompt]))).slice(0, 24) }
