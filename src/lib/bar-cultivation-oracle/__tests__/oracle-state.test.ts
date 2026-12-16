import { describe, it, expect } from 'vitest'
import { ORACLE_FACES } from '../faces'
import {
  cultivatedText, entryFrom, freshState, parseMeta, readOracleState, rollFace, seedFingerprint, writeOracleState,
} from '../state'

describe('oracle state', () => {
  it('keeps other strandMetadata keys when writing', () => {
    const raw = JSON.stringify({ strand: 'x', goldIds: [1] })
    const out = parseMeta(writeOracleState(raw, freshState('t', 'd')))
    expect(out.strand).toBe('x')
    expect(out.goldIds).toEqual([1])
    expect(readOracleState(JSON.stringify(out))?.version).toBe(1)
  })
  it('reads nothing from junk or a wrong version', () => {
    expect(readOracleState('not json')).toBeNull()
    expect(readOracleState(JSON.stringify({ cultivationOracle: { version: 9, entries: [] } }))).toBeNull()
  })
  it('rolls a face from the injected pick, all twenty reachable', () => {
    const seen = new Set(Array.from({ length: 20 }, (_, i) => rollFace(() => i).id))
    expect(seen.size).toBe(20)
  })
  it('seed fingerprint changes when the seed changes', () => {
    expect(seedFingerprint('a', 'b')).not.toBe(seedFingerprint('a', 'c'))
  })
  it('cultivated text is the seed untouched with applied reflections appended; declines add nothing', () => {
    const f = ORACLE_FACES[0]
    const e1 = entryFrom(f, 1, 'r1', 'applied', 't', 'I noticed X')
    const e2 = entryFrom(f, 2, 'r2', 'declined', 't')
    expect(e2.reflection).toBeUndefined()
    expect(cultivatedText('SEED', [e1, e2])).toBe('SEED\n\nWake Up: I noticed X')
    expect(cultivatedText('SEED', [])).toBe('SEED')
  })
})
