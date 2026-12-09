/**
 * Versioned provenance for BAR Cultivation Oracle tending, stored inside the existing BAR's
 * `strandMetadata` JSON under the key `cultivationOracle`. No new column, no migration, no second BAR.
 * Other keys of strandMetadata are preserved untouched. The BAR's title, description (the seed), id,
 * maturity and gardenId are never written here.
 */
import { createHash, randomInt, randomUUID } from 'crypto'
import { ORACLE_FACES, getFace, type OracleFace } from './faces'

export const ORACLE_STATE_VERSION = 1
/** The qualified prototype this integration inherits (author qualification 2026-12-09). */
export const ORACLE_SOURCE = 'bar-cultivation-oracle-003@663179b005cd7a392b0f79025f631050671759fcaac31170773ee539122ac57c'
export const MAX_REFLECTION = 2000

export interface OracleEntry {
  n: number
  rollId: string
  faceId: string
  status: 'applied' | 'declined'
  loopMove: string
  /** Element keys, e.g. ['earth','metal','water']. */
  grammar: string[]
  invitation: string
  /** Player-authored. Present only when status is applied. */
  reflection?: string
  at: string
}

export interface OraclePending {
  rollId: string
  faceId: string
  rolledAt: string
}

export interface OracleState {
  version: number
  source: string
  /** sha256 of title + description when tending began: proves the seed was not rewritten. */
  seedSha: string
  pending: OraclePending | null
  entries: OracleEntry[]
}

export function seedFingerprint(title: string, description: string): string {
  return createHash('sha256').update(`${title}\n${description}`).digest('hex')
}

export function parseMeta(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {}
  try {
    const o = JSON.parse(raw)
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function readOracleState(raw: string | null | undefined): OracleState | null {
  const s = parseMeta(raw).cultivationOracle as Partial<OracleState> | undefined
  if (!s || typeof s !== 'object' || s.version !== ORACLE_STATE_VERSION || !Array.isArray(s.entries)) return null
  return {
    version: ORACLE_STATE_VERSION,
    source: typeof s.source === 'string' ? s.source : ORACLE_SOURCE,
    seedSha: typeof s.seedSha === 'string' ? s.seedSha : '',
    pending: s.pending && typeof s.pending.rollId === 'string' && getFace(s.pending.faceId) ? s.pending : null,
    entries: s.entries,
  }
}

/** Serialize state back into strandMetadata, keeping every other key. */
export function writeOracleState(raw: string | null | undefined, state: OracleState): string {
  return JSON.stringify({ ...parseMeta(raw), cultivationOracle: state })
}

export function freshState(title: string, description: string): OracleState {
  return { version: ORACLE_STATE_VERSION, source: ORACLE_SOURCE, seedSha: seedFingerprint(title, description), pending: null, entries: [] }
}

/** Fair d20: crypto.randomInt rejects modulo bias. Injectable for tests. */
export function rollFace(pick: () => number = () => randomInt(0, ORACLE_FACES.length)): OracleFace {
  return ORACLE_FACES[pick()]
}

export function newRollId(): string {
  return randomUUID()
}

export function entryFrom(face: OracleFace, n: number, rollId: string, status: OracleEntry['status'], at: string, reflection?: string): OracleEntry {
  return {
    n,
    rollId,
    faceId: face.id,
    status,
    loopMove: face.loopMove,
    grammar: [...face.grammar],
    invitation: face.invocation,
    ...(status === 'applied' && reflection ? { reflection } : {}),
    at,
  }
}

/** The cultivated view: the original seed, unchanged, then authored reflections appended in order. */
export function cultivatedText(seed: string, entries: OracleEntry[]): string {
  const lines = entries.filter((e) => e.status === 'applied' && e.reflection).map((e) => `${e.loopMove}: ${e.reflection}`)
  return lines.length ? `${seed}\n\n${lines.join('\n\n')}` : seed
}
