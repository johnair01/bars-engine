/**
 * Qualified oracle for Self-Allyship (EA D20 Cultivation Integration 001).
 *
 * The die is the 20 faces of the qualified Aligned Action Oracle 001 (store path
 * aligned-action-oracle-001/faces.json, sha 21beb116...), kept byte for byte in ./oracle/faces-001.json. No dice table is
 * made up here. Oracle 002's qualified behavior is reproduced: roll for direction, optionally roll again for clarity,
 * the player confirms a clarification and a smallest physical action, the source BAR is never overwritten.
 *
 * What is NOT recovered: the research scripts that derived the icosahedron geometry and the 3628/151/428 counts
 * (alchemical_search.py and friends exist only in the research chat). So `geometry` is reported as 'provisional'
 * and `orientation` is the face's own grammar order (source, mediator, destination), nothing computed from the lost
 * graph. Qualified behavior (the 20 faces, as the author played them) and provisional geometry are kept apart in every
 * receipt.
 *
 * Pure and deterministic given an injected random source. No model, no clock, no network.
 */
import facesJson from './oracle/faces-001.json'
import contractJson from '../cultivation/contract/bar-cultivation.json'
import { stableStringify, fnv1a } from './receipt'
import { unionCards, type DeckMoveCard } from './resolver'
import type { AllyshipDomainKey, Element } from './recipe'

export const ORACLE_VERSION = '0.1.0'
/** Die revision: the qualified artifact the faces were recovered from. */
export const DIE_REVISION = {
  artifact: 'aligned-action-oracle-001/faces.json',
  sha256: '21beb1168315f999fe8f01557b7ca579de31cd052278869b0a15d2e93f816adb',
  qualifiedBy: 'aligned-action-oracle-002-author-qualification',
  geometry: 'provisional' as const,
}

export type GrammarWord = 'Bliss' | 'Triumph' | 'Peace' | 'Wonder' | 'Poignance'
export type MoveName = 'Wake Up' | 'Open Up' | 'Clean Up' | 'Grow Up' | 'Show Up'

export interface OracleFace {
  id: string
  face: number
  move: MoveName
  grammar: [GrammarWord, GrammarWord, GrammarWord]
  title: string
  invocation: string
  done: string
}
export const FACES = facesJson as unknown as OracleFace[]

const MOVE_KEY: Record<MoveName, string> = { 'Wake Up': 'wake_up', 'Open Up': 'open_up', 'Clean Up': 'clean_up', 'Grow Up': 'grow_up', 'Show Up': 'show_up' }

/* ---------------------- Wonder vs Excitement, reconciled in the open ---------------------- */

export interface WordReading {
  /** The word the die uses. Never rewritten. */
  dieWord: GrammarWord
  element: Element
  /** The contract's canonical name for that element's satisfied feeling. */
  contractName: string
  /** 'name' = same word; 'alias' = the contract lists the die's word as an alias of its canonical name. */
  via: 'name' | 'alias'
}

/**
 * Reads each die word against the BAR cultivation contract. Wonder is not renamed: the contract names Metal's satisfied
 * feeling "Excitement" and lists "wonder" as an alias, so the die keeps saying Wonder and the receipt records both.
 * A word that matches nothing is an error, never a guess.
 */
export function readWord(w: GrammarWord): WordReading {
  for (const e of contractJson.elements) {
    for (const side of [e.satisfied, e.dissatisfied]) {
      if (side.name === w) return { dieWord: w, element: e.element as Element, contractName: side.name, via: 'name' }
      if (side.aliases.map((a: string) => a.toLowerCase()).includes(w.toLowerCase()))
        return { dieWord: w, element: e.element as Element, contractName: side.name, via: 'alias' }
    }
  }
  throw new Error(`die word "${w}" has no reading in the contract`)
}

export const WORD_READINGS: Record<GrammarWord, WordReading> = Object.fromEntries(
  (['Bliss', 'Triumph', 'Peace', 'Wonder', 'Poignance'] as GrammarWord[]).map((w) => [w, readWord(w)]),
) as Record<GrammarWord, WordReading>

/* ------------------------------ weighting (explicit only) ------------------------------ */

/**
 * Weighting never changes a roll and never rerolls. It only labels how the rolled face sits against what the player
 * chose. 'none' is the default; nothing is chosen for the player, and there are no sliders and no numbers.
 *  - satisfaction-first: the face's grammar carries Wonder (read by the contract as Excitement).
 *  - meaning-accomplishment: the face's grammar runs Poignance, Bliss, Triumph in that order (the recorded grammar).
 */
export type Weighting = 'none' | 'satisfaction-first' | 'meaning-accomplishment'

export function weightingFit(face: OracleFace, w: Weighting): 'not-selected' | 'fits' | 'does-not-fit' {
  if (w === 'none') return 'not-selected'
  if (w === 'satisfaction-first') return face.grammar.includes('Wonder') ? 'fits' : 'does-not-fit'
  return face.grammar.join('>') === 'Poignance>Bliss>Triumph' ? 'fits' : 'does-not-fit'
}

/* ------------------------------ rolling ------------------------------ */

export type Random32 = () => number // uniform unsigned 32-bit integer

/** Rejection sampling as Oracle 002 does it, so 20 divides the range exactly. */
export function rollFace(rand32: Random32): OracleFace {
  let n: number
  do n = rand32() >>> 0
  while (n >= 4294967280)
  return FACES[n % 20]
}

/** Web Crypto source for browsers and Node 19+. */
export const cryptoRandom32: Random32 = () => {
  const a = new Uint32Array(1)
  globalThis.crypto.getRandomValues(a)
  return a[0]
}

/** A small seeded source for replay and tests (mulberry32). Not used for a real player roll. */
export function seeded(seed: number): Random32 {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0)
  }
}

export interface RollRecord {
  /** 1 = direction, 2 = clarity. There is no third. */
  ordinal: 1 | 2
  faceId: string
  face: number
  move: MoveName
  /** The face's own grammar order: source, mediator, destination. */
  orientation: { source: GrammarWord; mediator: GrammarWord; destination: GrammarWord }
  readings: WordReading[]
  dieRevisionSha: string
  geometry: 'provisional'
  weighting: Weighting
  weightingFit: ReturnType<typeof weightingFit>
}

export function recordRoll(face: OracleFace, ordinal: 1 | 2, weighting: Weighting): RollRecord {
  const [source, mediator, destination] = face.grammar
  return {
    ordinal,
    faceId: face.id,
    face: face.face,
    move: face.move,
    orientation: { source, mediator, destination },
    readings: face.grammar.map(readWord),
    dieRevisionSha: DIE_REVISION.sha256,
    geometry: DIE_REVISION.geometry,
    weighting,
    weightingFit: weightingFit(face, weighting),
  }
}

/* ------------------------------ the session ------------------------------ */

/** The player's BAR as they made it. Held read-only: the oracle never writes to it. */
export interface SourceBar {
  id: string
  /** The player's exact words. */
  text: string
  /** Where the feeling came from, as the player recorded it: element, state, and their own note. Not inferred. */
  emotionalProvenance: { element: Element; state: 'satisfied' | 'dissatisfied'; note?: string }[]
}

export interface OracleSession {
  version: typeof ORACLE_VERSION
  source: SourceBar
  domains: AllyshipDomainKey[]
  weighting: Weighting
  rolls: RollRecord[]
  /** The player's confirmed answer to the clarity roll's question. Absent until they confirm it. */
  clarification?: { text: string; confirmedByPlayer: true }
  /** The player's smallest physical action, in their words. */
  action?: { text: string; confirmedByPlayer: true }
}

export const MAX_ROLLS = 2

export function startSession(source: SourceBar, domains: AllyshipDomainKey[], weighting: Weighting = 'none'): OracleSession {
  return { version: ORACLE_VERSION, source: structuredClone(source), domains: [...domains], weighting, rolls: [] }
}

/** Roll for direction. Only once. */
export function rollDirection(s: OracleSession, rand32: Random32): OracleSession {
  if (s.rolls.length !== 0) throw new Error('direction already rolled')
  return { ...s, rolls: [recordRoll(rollFace(rand32), 1, s.weighting)] }
}

/** Optional second roll for clarity. At most one, only after the first, and never from a second roll's result. */
export function rollClarity(s: OracleSession, rand32: Random32): OracleSession {
  if (s.rolls.length !== 1) throw new Error(s.rolls.length === 0 ? 'roll direction first' : `at most ${MAX_ROLLS} rolls`)
  return { ...s, rolls: [...s.rolls, recordRoll(rollFace(rand32), 2, s.weighting)] }
}

/** The clarifying question for the last roll, from Oracle 002's qualified prompts for that move. */
export const CLARITY_PROMPTS: Record<MoveName, [string, string]> = {
  'Wake Up': ['What specific person, object or situation needs your attention for this invitation?', 'Name one observable fact about it.'],
  'Open Up': ['What do you genuinely want in relation to this invitation?', 'Name one feeling or desire you can acknowledge or express.'],
  'Clean Up': ['What specific obstacle or unnecessary obligation prevents this invitation?', 'Name one thing you can remove, renegotiate or repair.'],
  'Grow Up': ['What specific skill, resource or help would make this invitation possible?', 'Name one small practice or resource you can use now.'],
  'Show Up': ['Who or what could receive a concrete benefit from this invitation?', 'Name one action you can finish in the next ten minutes.'],
}
export function clarityQuestion(s: OracleSession): string | null {
  const last = s.rolls[s.rolls.length - 1]
  return last ? CLARITY_PROMPTS[last.move].join(' ') : null
}

/** Only the player confirms. Blank text is not a confirmation. */
export function confirmClarification(s: OracleSession, text: string): OracleSession {
  if (!text.trim()) throw new Error('a clarification needs the player\'s words')
  if (s.rolls.length === 0) throw new Error('roll first')
  return { ...s, clarification: { text, confirmedByPlayer: true } }
}
export function confirmAction(s: OracleSession, text: string): OracleSession {
  if (!text.trim()) throw new Error('an action needs the player\'s words')
  if (s.rolls.length === 0) throw new Error('roll first')
  return { ...s, action: { text, confirmedByPlayer: true } }
}

/* ------------------------------ refined BAR ------------------------------ */

export interface RefinedBar {
  id: string
  kind: 'refined_bar'
  /** The source BAR by id, hash of its exact words, and its emotional provenance, carried unchanged. */
  parent: { id: string; textHash: string; emotionalProvenance: SourceBar['emotionalProvenance'] }
  rolls: RollRecord[]
  /** Authored value (the player's words) and generated suggestion (the die's invitation) are kept apart. */
  authored: { clarification?: string; action?: string }
  suggested: { title: string; invocation: string; completion: string }[]
  /** Offered only. The oracle assigns nothing and completes nothing. */
  status: 'proposed'
  assigned: false
}

export function refinedBar(s: OracleSession): RefinedBar {
  const faces = s.rolls.map((r) => FACES.find((f) => f.id === r.faceId)!)
  return {
    id: `${s.source.id}.oracle.${fnv1a(stableStringify({ r: s.rolls.map((x) => x.faceId), a: s.action?.text ?? '', c: s.clarification?.text ?? '' }))}`,
    kind: 'refined_bar',
    parent: { id: s.source.id, textHash: fnv1a(s.source.text), emotionalProvenance: structuredClone(s.source.emotionalProvenance) },
    rolls: s.rolls,
    authored: { clarification: s.clarification?.text, action: s.action?.text },
    suggested: faces.map((f) => ({ title: f.title, invocation: f.invocation, completion: f.done })),
    status: 'proposed',
    assigned: false,
  }
}

/* ------------------------------ into the existing deck, no parallel ontology ------------------------------ */

/**
 * The authored Allyship deck cards that share the rolled move, from the player's chosen domains. The oracle's faces
 * name a move (Wake Up ... Show Up); the deck's 120 authored cards already carry the same five moves, so the oracle
 * points at them by id and invents no quest of its own. Offered for the player to pick; nothing is posted.
 */
export function deckCandidates(s: OracleSession): { rollOrdinal: 1 | 2; move: MoveName; cardIds: string[] }[] {
  return s.rolls.map((r) => ({
    rollOrdinal: r.ordinal,
    move: r.move,
    cardIds: unionCards(s.domains).filter((c: DeckMoveCard) => c.move === MOVE_KEY[r.move]).map((c) => c.id),
  }))
}

/* ------------------------------ receipt ------------------------------ */

export interface OracleReceipt {
  receipt: 'self-allyship-oracle-replay'
  oracleVersion: string
  die: typeof DIE_REVISION
  sourceBarId: string
  sourceTextHash: string
  sourceUnchanged: true
  weighting: Weighting
  rolls: RollRecord[]
  clarificationConfirmed: boolean
  actionConfirmed: boolean
  refinedBarId: string
  candidateCounts: number[]
  wordsIncluded: boolean
  words?: { source: string; clarification?: string; action?: string }
  checksum: string
}

/** Metadata only unless the player chooses to include their words. */
export function oracleReceipt(s: OracleSession, opts: { includeWords?: boolean } = {}): OracleReceipt {
  const rb = refinedBar(s)
  const body: Omit<OracleReceipt, 'checksum'> = {
    receipt: 'self-allyship-oracle-replay',
    oracleVersion: ORACLE_VERSION,
    die: DIE_REVISION,
    sourceBarId: s.source.id,
    sourceTextHash: fnv1a(s.source.text),
    sourceUnchanged: true,
    weighting: s.weighting,
    rolls: s.rolls,
    clarificationConfirmed: !!s.clarification,
    actionConfirmed: !!s.action,
    refinedBarId: rb.id,
    candidateCounts: deckCandidates(s).map((c) => c.cardIds.length),
    wordsIncluded: opts.includeWords === true,
  }
  if (opts.includeWords) (body as OracleReceipt).words = { source: s.source.text, clarification: s.clarification?.text, action: s.action?.text }
  return { ...body, checksum: fnv1a(stableStringify(body)) } as OracleReceipt
}

/**
 * Replay: the rolls in a receipt are re-derived from the die by face id, so a receipt can be checked anywhere.
 * Returns the problems found; an empty list means the receipt is internally consistent with the recovered die.
 */
export function replayCheck(r: OracleReceipt): string[] {
  const problems: string[] = []
  if (r.die.sha256 !== DIE_REVISION.sha256) problems.push('die revision differs from the recovered die')
  if (r.rolls.length < 1 || r.rolls.length > MAX_ROLLS) problems.push(`roll count ${r.rolls.length} outside 1..${MAX_ROLLS}`)
  r.rolls.forEach((x, i) => {
    const f = FACES.find((q) => q.id === x.faceId)
    if (!f) return problems.push(`roll ${i + 1}: unknown face ${x.faceId}`)
    const again = recordRoll(f, x.ordinal, x.weighting)
    if (stableStringify(again) !== stableStringify(x)) problems.push(`roll ${i + 1}: record does not match the die`)
    if (x.ordinal !== i + 1) problems.push(`roll ${i + 1}: ordinal ${x.ordinal}`)
  })
  const { checksum, ...rest } = r
  if (fnv1a(stableStringify(rest)) !== checksum) problems.push('checksum mismatch')
  return problems
}

/** Synthetic Patreon-like BAR for fixtures. Not a real person's words. */
export const SYNTHETIC_PATREON_BAR: SourceBar = {
  id: 'synthetic-patreon-bar-001',
  text: 'I want my first supporters to feel the game is real, and I am afraid I will not finish in time.',
  emotionalProvenance: [
    { element: 'metal', state: 'satisfied', note: 'synthetic: eager about the launch' },
    { element: 'metal', state: 'dissatisfied', note: 'synthetic: afraid of the deadline' },
  ],
}
