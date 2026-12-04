
import { KING_WEN_ROWS } from './iching-king-wen.generated'

export type Trigram = 'Heaven' | 'Earth' | 'Thunder' | 'Water' | 'Mountain' | 'Wind' | 'Fire' | 'Lake'

export const TRIGRAMS: Trigram[] = ['Heaven', 'Earth', 'Thunder', 'Water', 'Mountain', 'Wind', 'Fire', 'Lake']

export type HexagramIntegrityResult = {
    hexagram: number
    upperTrigram: Trigram
    lowerTrigram: Trigram
    upperArchetype: string | null
    lowerArchetype: string | null
    valid: boolean
    errors: string[]
}

interface HexagramStruct {
    upper: Trigram
    lower: Trigram
}

const cap = (t: string) => (t.charAt(0).toUpperCase() + t.slice(1)) as Trigram

// The King Wen table for all 64 hexagrams, derived from public/between/iching/hexagrams.json through
// iching-king-wen.generated.ts (scripts/gen-iching-king-wen.ts). The binary fallback that used to guess entries 9-64
// (wrong for 54 of 64, Priority 0 "One Oracle, Many Worlds") is gone. src/lib/__tests__/iching-parity.test.ts keeps
// this, the app table and the reference in step.
export const HEXAGRAM_STRUCTURE: Record<number, HexagramStruct> = Object.fromEntries(
    KING_WEN_ROWS.map(([n, , lower, upper]) => [n, { upper: cap(upper), lower: cap(lower) }]),
)

/** The King Wen trigram pair for hexagram 1-64. A number outside 1-64 wraps onto a real hexagram (as the app table does). */
export function getHexagramStructure(id: number): HexagramStruct {
    const k = Number.isFinite(id) ? Math.trunc(id) : 1
    const n = ((((k - 1) % 64) + 64) % 64) + 1
    return HEXAGRAM_STRUCTURE[n]!
}

const SPOT_CHECKS: Partial<Record<number, {
    upperTrigram: Trigram
    lowerTrigram: Trigram
    upperArchetype: string
    lowerArchetype: string
}>> = {
    20: {
        upperTrigram: 'Wind',
        lowerTrigram: 'Earth',
        upperArchetype: 'The Subtle Influence',
        lowerArchetype: 'The Devoted Guardian',
    },
    15: {
        upperTrigram: 'Earth',
        lowerTrigram: 'Mountain',
        upperArchetype: 'The Devoted Guardian',
        lowerArchetype: 'The Still Point',
    },
}

export function verifyHexagramIntegrity(
    hexagramNumber: number,
    trigramToArchetype: Record<string, string> = {}
): HexagramIntegrityResult {
    const structure = getHexagramStructure(hexagramNumber)
    const upperTrigram = structure.upper
    const lowerTrigram = structure.lower
    const upperArchetype = trigramToArchetype[upperTrigram.toLowerCase()] || null
    const lowerArchetype = trigramToArchetype[lowerTrigram.toLowerCase()] || null
    const errors: string[] = []

    if (!upperArchetype) {
        errors.push(`Missing archetype mapping for upper trigram "${upperTrigram}"`)
    }
    if (!lowerArchetype) {
        errors.push(`Missing archetype mapping for lower trigram "${lowerTrigram}"`)
    }

    if (
        upperTrigram !== lowerTrigram &&
        upperArchetype &&
        lowerArchetype &&
        upperArchetype.toLowerCase() === lowerArchetype.toLowerCase()
    ) {
        errors.push(
            `Distinct trigrams map to same archetype ("${upperTrigram}" and "${lowerTrigram}" -> "${upperArchetype}")`
        )
    }

    const expected = SPOT_CHECKS[hexagramNumber]
    if (expected) {
        if (upperTrigram !== expected.upperTrigram || lowerTrigram !== expected.lowerTrigram) {
            errors.push(
                `Hexagram ${hexagramNumber} expected ${expected.upperTrigram} over ${expected.lowerTrigram}, got ${upperTrigram} over ${lowerTrigram}`
            )
        }
        if (upperArchetype && upperArchetype !== expected.upperArchetype) {
            errors.push(
                `Hexagram ${hexagramNumber} upper trigram archetype expected "${expected.upperArchetype}", got "${upperArchetype}"`
            )
        }
        if (lowerArchetype && lowerArchetype !== expected.lowerArchetype) {
            errors.push(
                `Hexagram ${hexagramNumber} lower trigram archetype expected "${expected.lowerArchetype}", got "${lowerArchetype}"`
            )
        }
    }

    return {
        hexagram: hexagramNumber,
        upperTrigram,
        lowerTrigram,
        upperArchetype,
        lowerArchetype,
        valid: errors.length === 0,
        errors,
    }
}
