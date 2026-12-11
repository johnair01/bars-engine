/**
 * Replay receipt: a deterministic summary of a Self-Allyship walk. Metadata only by default, so it carries no player
 * words; `includeWords` is the player's explicit choice and copies their exact text unchanged.
 * Four things stay apart: the card (template), the BAR the player owns, the move the player says they performed,
 * and the observable evidence. Satisfaction is a fifth, separate thing. Nothing here marks completion on the player's behalf.
 */
import { resolveCampaign, type Answer, type SelfAllyshipState } from './resolver'
import { RECIPE_VERSION } from './recipe'

export type Observed = 'seen' | 'not_seen' | 'unknown' | 'declined'

export interface PracticeEntry {
  cardId: string
  /** Player's claim that they performed it. The resolver never sets this. */
  performedByPlayer: boolean
  /** Evidence a person other than the player could observe, e.g. "a message was sent". */
  evidence: { observed: Observed; note?: string }
  /** How satisfied the player says they are, 0..10. A separate answer from evidence. */
  satisfaction: Answer<number>
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null'
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`
}

/** FNV-1a 32-bit over UTF-16 code units, hex. Same in Node and the browser, so a receipt replays anywhere. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

export interface Receipt {
  receipt: 'self-allyship-replay'
  recipeVersion: string
  deckVersion: string
  rootId: string
  creationId: string
  beneficiary: string
  domains: string[]
  cardCount: number
  cardIds: string[]
  instructionCardCount: number
  desiredSatisfactions: string[]
  currentDissatisfactions: string[]
  wake: string[]
  q6HeldSubBarIds: string[]
  reservationEdges: string[]
  baselineGap: number | null
  creationKnown: 'value' | 'unknown' | 'declined'
  practice: {
    cardId: string
    template: string
    performedByPlayer: boolean
    evidence: { observed: Observed; note?: string }
    satisfaction: string
  }[]
  wordsIncluded: boolean
  words?: { creation?: string; express?: string; currentReality?: string; q5?: Record<string, string>; practical?: string[] }
  checksum: string
}

const sat = (a: Answer<number>) => (a.kind === 'value' ? String(a.value) : a.kind)

export function buildReceipt(s: SelfAllyshipState, practice: PracticeEntry[] = [], opts: { includeWords?: boolean } = {}): Receipt {
  const c = resolveCampaign(s)
  const body: Omit<Receipt, 'checksum'> = {
    receipt: 'self-allyship-replay',
    recipeVersion: RECIPE_VERSION,
    deckVersion: c.deckVersion,
    rootId: s.rootId,
    creationId: s.creationId,
    beneficiary: s.beneficiary,
    domains: c.domains,
    cardCount: c.cardIds.length,
    cardIds: c.cardIds,
    instructionCardCount: c.instructionCardIds.length,
    desiredSatisfactions: [...s.desiredSatisfactions],
    currentDissatisfactions: [...s.currentDissatisfactions],
    wake: s.wake.map((w) => `${w.state}:${w.element}`),
    q6HeldSubBarIds: c.subBars.filter((b) => b.held).map((b) => b.id),
    reservationEdges: s.reservationEdges.map((e) => `${e.reservation}>${e.domain}`),
    baselineGap: c.baselineGap,
    creationKnown: s.creation.kind,
    practice: practice.map((p) => ({
      cardId: p.cardId,
      template: p.cardId,
      performedByPlayer: p.performedByPlayer === true,
      evidence: { observed: p.evidence.observed, ...(opts.includeWords && p.evidence.note ? { note: p.evidence.note } : {}) },
      satisfaction: sat(p.satisfaction),
    })),
    wordsIncluded: opts.includeWords === true,
  }
  if (opts.includeWords) {
    const t = (a: Answer<string>) => (a.kind === 'value' ? a.value : undefined)
    body.words = {
      creation: t(s.creation),
      express: t(s.express),
      currentReality: t(s.currentReality),
      q5: Object.fromEntries(s.q5.filter((q) => q.object.kind === 'value').map((q) => [`${q.state}:${q.element}`, (q.object as { value: string }).value])),
      practical: [...s.practical],
    }
  }
  return { ...body, checksum: fnv1a(stableStringify(body)) }
}

export function receiptText(r: Receipt): string {
  return stableStringify(r)
}
