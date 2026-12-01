/**
 * The one King Wen authority for application code (Priority 0, "One Oracle, Many Worlds").
 *
 * Source of truth: public/between/iching/hexagrams.json (64 entries, King Wen order, lines bottom-up with 1 = unbroken,
 * lower and upper trigram, authored readings). Everything here is derived from it; nothing is typed by hand.
 *
 * The hexagram number IS the King Wen number IS `Bar.id` (content/iching-canonical.json seeds Bar ids 1-64 in that
 * order). It is NOT a binary value of the lines: the old `1 + sum(bit * 2^i)` cast gave the right number for 1 of 64.
 */
import table from '../../../public/between/iching/hexagrams.json'
import type { GameMasterFace } from '@/lib/quest-grammar/types'

export type Line = 0 | 1
export type TrigramKey = 'heaven' | 'lake' | 'fire' | 'thunder' | 'wind' | 'water' | 'mountain' | 'earth'

type Row = { n: number; lines: number[]; lower: string; upper: string }
const ROWS = table.hexagrams as Row[]

/** Line 1 (bottom) to line 6 (top): Shaman, Challenger, Regent, Architect, Diplomat, Sage. */
export const LINE_TO_FACE: readonly GameMasterFace[] = ['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage']

const byKey = new Map<string, number>(ROWS.map((r) => [r.lines.join(''), r.n]))

export class IChingInputError extends Error {}

export function assertLines(lines: readonly number[]): asserts lines is readonly Line[] {
  if (!Array.isArray(lines) || lines.length !== 6) throw new IChingInputError('Must provide 6 lines')
  for (const b of lines) if (b !== 0 && b !== 1) throw new IChingInputError('Each line must be 0 (broken) or 1 (unbroken)')
}

/** Six lines bottom-up to the King Wen number (also the Bar id). Throws IChingInputError on bad input. */
export function hexagramFromLines(lines: readonly number[]): number {
  assertLines(lines)
  return byKey.get(lines.join(''))!
}

/** King Wen number to six lines bottom-up. */
export function linesOfHexagram(n: number): Line[] {
  const r = ROWS[n - 1]
  if (!Number.isInteger(n) || !r) throw new IChingInputError(`Hexagram must be an integer 1-64, got ${n}`)
  return [...r.lines] as Line[]
}

export function trigramsOfHexagram(n: number): { lower: TrigramKey; upper: TrigramKey } {
  const r = ROWS[n - 1]
  if (!Number.isInteger(n) || !r) throw new IChingInputError(`Hexagram must be an integer 1-64, got ${n}`)
  return { lower: r.lower as TrigramKey, upper: r.upper as TrigramKey }
}

/** Flip the lines at `changingIndices` (0-5, 0 = bottom). Rejects out-of-range or repeated indices. */
export function transformLines(lines: readonly number[], changingIndices: readonly number[]): Line[] {
  assertLines(lines)
  const seen = new Set<number>()
  for (const i of changingIndices) {
    if (!Number.isInteger(i) || i < 0 || i > 5) throw new IChingInputError(`Changing line index must be 0-5, got ${i}`)
    if (seen.has(i)) throw new IChingInputError(`Changing line index ${i} repeated`)
    seen.add(i)
  }
  return lines.map((b, i) => (seen.has(i) ? ((1 - b) as Line) : b)) as Line[]
}

export type TraditionalCast = {
  hexagramId: number
  transformedHexagramId?: number
  changingLines: number[]
  faceMapping: Record<number, GameMasterFace>
}

/** The pure part of the traditional cast: lines and changing indices to King Wen ids, 1-based changing lines and faces. */
export function traditionalCastFromLines(lines: readonly number[], changingIndices: readonly number[]): TraditionalCast {
  const hexagramId = hexagramFromLines(lines)
  const next = transformLines(lines, changingIndices)
  const faceMapping: Record<number, GameMasterFace> = {}
  LINE_TO_FACE.forEach((f, i) => { faceMapping[i + 1] = f })
  return {
    hexagramId,
    transformedHexagramId: changingIndices.length > 0 ? hexagramFromLines(next) : undefined,
    changingLines: [...changingIndices].map((i) => i + 1),
    faceMapping,
  }
}

/** Face for a 1-6 line number; throws outside 1-6. */
export function faceForLine(lineNumber: number): GameMasterFace {
  if (!Number.isInteger(lineNumber) || lineNumber < 1 || lineNumber > 6) throw new IChingInputError(`Line must be 1-6, got ${lineNumber}`)
  return LINE_TO_FACE[lineNumber - 1]!
}
