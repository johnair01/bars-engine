import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  hexagramFromLines,
  linesOfHexagram,
  trigramsOfHexagram,
  transformLines,
  traditionalCastFromLines,
  faceForLine,
  LINE_TO_FACE,
  IChingInputError,
} from '../iching/king-wen'
import { getHexagramStructure as appStruct } from '../iching-struct'
import { getHexagramStructure as coreStruct } from '../../../packages/bars-core/src/shared/iching-struct'
import { castFromTosses } from '../../../public/between/iching/cast.js'

/**
 * Priority 0 "One Oracle, Many Worlds": one King Wen table, every consumer in step.
 * Reference = public/between/iching/hexagrams.json (64 entries, lines bottom-up, lower + upper trigram).
 */
type Hex = { n: number; lines: number[]; lower: string; upper: string; name?: string }
const ref = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public/between/iching/hexagrams.json'), 'utf8')) as {
  trigrams: Record<string, { lines: number[] }>
  hexagrams: Hex[]
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const MASKS = Array.from({ length: 64 }, (_, m) => [0, 1, 2, 3, 4, 5].filter((i) => (m >> i) & 1))
const allLines = ref.hexagrams.map((h) => h.lines)

describe('reference table is itself sound', () => {
  it('has 64 numbered 1-64 with 64 distinct line patterns', () => {
    expect(ref.hexagrams.map((h) => h.n)).toEqual(Array.from({ length: 64 }, (_, i) => i + 1))
    expect(new Set(allLines.map((l) => l.join(''))).size).toBe(64)
  })
  it('each hexagram lines are its lower trigram (lines 1-3) then upper trigram (lines 4-6)', () => {
    for (const h of ref.hexagrams) {
      expect(h.lines.slice(0, 3), `H${h.n} lower`).toEqual(ref.trigrams[h.lower]!.lines)
      expect(h.lines.slice(3), `H${h.n} upper`).toEqual(ref.trigrams[h.upper]!.lines)
    }
  })
})

describe('64 id <-> bottom-up bits <-> trigrams roundtrips', () => {
  it('id -> lines -> id and lines -> id -> lines', () => {
    for (let n = 1; n <= 64; n++) {
      expect(hexagramFromLines(linesOfHexagram(n)), `H${n}`).toBe(n)
      expect(linesOfHexagram(n)).toEqual(ref.hexagrams[n - 1]!.lines)
    }
    for (const l of allLines) expect(linesOfHexagram(hexagramFromLines(l))).toEqual(l)
  })
  it('all 64 six-bit patterns map to a distinct id 1-64 (a bijection)', () => {
    const ids = new Set<number>()
    for (let v = 0; v < 64; v++) ids.add(hexagramFromLines([0, 1, 2, 3, 4, 5].map((i) => (v >> i) & 1)))
    expect(ids.size).toBe(64)
    expect([...ids].every((n) => n >= 1 && n <= 64)).toBe(true)
  })
  it('trigrams match the lines and the reference for every hexagram', () => {
    for (const h of ref.hexagrams) {
      expect(trigramsOfHexagram(h.n)).toEqual({ lower: h.lower, upper: h.upper })
    }
  })
})

describe('384 single-line transformations and 4096 original/mask combinations', () => {
  it('flipping one line moves to a hexagram exactly one line away, and flipping back returns', () => {
    let count = 0
    for (let n = 1; n <= 64; n++) {
      const lines = linesOfHexagram(n)
      for (let i = 0; i < 6; i++) {
        const m = hexagramFromLines(transformLines(lines, [i]))
        const diff = linesOfHexagram(m).filter((b, k) => b !== lines[k]).length
        expect(diff, `H${n} line ${i + 1}`).toBe(1)
        expect(linesOfHexagram(m)[i]).toBe(1 - lines[i]!)
        expect(hexagramFromLines(transformLines(linesOfHexagram(m), [i]))).toBe(n)
        count++
      }
    }
    expect(count).toBe(384)
  })
  it('all 4096 casts: ids in range, no-change has no transformed id, all-change is the complement, lines 1-6 map to faces', () => {
    let count = 0
    for (const lines of allLines) {
      for (const mask of MASKS) {
        const c = traditionalCastFromLines(lines, mask)
        const next = transformLines(lines, mask)
        expect(c.hexagramId).toBe(hexagramFromLines(lines))
        if (mask.length === 0) expect(c.transformedHexagramId).toBeUndefined()
        else expect(c.transformedHexagramId).toBe(hexagramFromLines(next))
        if (mask.length === 6) expect(next).toEqual(lines.map((b) => 1 - b))
        expect(c.changingLines).toEqual(mask.map((i) => i + 1))
        expect(c.faceMapping).toEqual({ 1: 'shaman', 2: 'challenger', 3: 'regent', 4: 'architect', 5: 'diplomat', 6: 'sage' })
        count++
      }
    }
    expect(count).toBe(4096)
  })
})

describe('six line-to-face mapping', () => {
  it('line 1 Shaman through line 6 Sage, in the Integral order', () => {
    expect(LINE_TO_FACE).toEqual(['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'])
    ;(['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'] as const).forEach((f, i) => expect(faceForLine(i + 1)).toBe(f))
  })
  it('rejects a line outside 1-6', () => {
    for (const bad of [0, 7, -1, 1.5, NaN]) expect(() => faceForLine(bad)).toThrow(IChingInputError)
  })
})

describe('named hexagrams', () => {
  const cases: [number, number[], string, string][] = [
    [1, [1, 1, 1, 1, 1, 1], 'heaven', 'heaven'],
    [2, [0, 0, 0, 0, 0, 0], 'earth', 'earth'],
    [31, [0, 0, 1, 1, 1, 0], 'mountain', 'lake'], // Lake over Mountain
    [39, [0, 0, 1, 0, 1, 0], 'mountain', 'water'], // Water over Mountain
    [63, [1, 0, 1, 0, 1, 0], 'fire', 'water'],
    [64, [0, 1, 0, 1, 0, 1], 'water', 'fire'],
  ]
  it.each(cases)('H%i lines, trigrams and old-binary bug', (n, lines, lower, upper) => {
    expect(hexagramFromLines(lines)).toBe(n)
    expect(linesOfHexagram(n)).toEqual(lines)
    expect(trigramsOfHexagram(n)).toEqual({ lower, upper })
    expect(appStruct(n)).toEqual({ lower: cap(lower), upper: cap(upper) })
    expect(coreStruct(n)).toEqual({ lower: cap(lower), upper: cap(upper) })
  })
})

describe('parity across consumers', () => {
  it('app table, shared-core table and reference agree for all 64', () => {
    for (const h of ref.hexagrams) {
      const e = { upper: cap(h.upper), lower: cap(h.lower) }
      expect(appStruct(h.n), `app H${h.n}`).toEqual(e)
      expect(coreStruct(h.n), `core H${h.n}`).toEqual(e)
    }
  })
  it('coin-table cast (public/between/iching/cast.js) agrees with the app cast for all 4096 combinations', () => {
    // Build tosses that give each line its value: 7 young yang, 8 young yin, 9 old yang (changing), 6 old yin (changing).
    const toss = (yang: number, changing: boolean) =>
      yang ? (changing ? [3, 3, 3] : [2, 2, 3]) : changing ? [2, 2, 2] : [2, 3, 3]
    const table = { trigrams: ref.trigrams, hexagrams: ref.hexagrams }
    let count = 0
    for (const lines of allLines) {
      for (const mask of MASKS) {
        const cast = castFromTosses(lines.map((b, i) => toss(b, mask.includes(i))), table)
        const app = traditionalCastFromLines(lines, mask)
        expect(cast.n, `coin primary`).toBe(app.hexagramId)
        expect(cast.changing_lines).toEqual(app.changingLines)
        if (mask.length) expect(cast.becomes.n).toBe(app.transformedHexagramId)
        else expect(cast.becomes).toBeUndefined()
        count++
      }
    }
    expect(count).toBe(4096)
  })
  it('the generated shared-core derivative matches the reference (scripts/gen-iching-king-wen.ts --check)', () => {
    const r = spawnSync('npx', ['tsx', 'scripts/gen-iching-king-wen.ts', '--check'], { cwd: process.cwd(), encoding: 'utf8' })
    expect(r.stderr + r.stdout).toContain('matches hexagrams.json')
    expect(r.status).toBe(0)
  })
})

describe('invalid input rejection', () => {
  it('rejects wrong length, non-binary values and bad changing indices', () => {
    for (const bad of [[], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 1, 1], [2, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, -1], [0, 0, 0, 0, 0, 0.5], [0, 0, 0, 0, 0, NaN]]) {
      expect(() => hexagramFromLines(bad as number[])).toThrow(IChingInputError)
    }
    const ok = [1, 0, 1, 0, 1, 0]
    for (const bad of [[6], [-1], [1.5], [NaN], [2, 2]]) expect(() => transformLines(ok, bad)).toThrow(IChingInputError)
    expect(() => linesOfHexagram(0)).toThrow(IChingInputError)
    expect(() => linesOfHexagram(65)).toThrow(IChingInputError)
    expect(() => trigramsOfHexagram(1.5)).toThrow(IChingInputError)
  })
})

describe('DB seed numbering (content/iching-canonical.json -> Bar ids)', () => {
  const seed = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'content/iching-canonical.json'), 'utf8')) as { id: number; name: string }[]
  it('seeds Bar ids 1-64 once each, so Bar.id is the King Wen number', () => {
    expect(seed.map((s) => s.id).sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_, i) => i + 1))
  })
  it('spot checks: the seeded name at each named id belongs to the King Wen hexagram of that number', () => {
    const name = (n: number) => seed.find((s) => s.id === n)!.name
    expect(name(1)).toBe('Creative Power')
    expect(name(2)).toBe('Supportive Power')
    expect(name(31)).toBe('Mutual Accord') // Xian / Influence, Lake over Mountain
    expect(name(39)).toBe('An Impasse') // Jian / Obstruction, Water over Mountain
    expect(name(63)).toBe('After the Ending') // Ji Ji / After Completion
    expect(name(64)).toBe('Toward an End') // Wei Ji / Before Completion
  })
})

describe('regression record: the retired binary id formula', () => {
  // 1 + sum(bit * 2^i) with line 1 as the low bit was the cast id before the repair. Kept here only to prove the numbers
  // in the Priority 0 audit: 63 of 64 differ from King Wen, and only H53 (Wind over Mountain) kept its number by coincidence.
  const oldId = (l: number[]) => 1 + l.reduce((a, b, i) => a + b * 2 ** i, 0)
  it('was wrong for 63 of 64 hexagrams and is a permutation of 1-64', () => {
    const wrong = ref.hexagrams.filter((h) => oldId(h.lines) !== h.n)
    expect(wrong).toHaveLength(63)
    expect(new Set(ref.hexagrams.map((h) => oldId(h.lines))).size).toBe(64)
    const fixed = ref.hexagrams.filter((h) => oldId(h.lines) === h.n).map((h) => h.n)
    expect(fixed).toEqual([FIXED_POINT])
  })
})
const FIXED_POINT = 53
