import { describe, expect, it, vi } from 'vitest'
import fixtures from '../fixtures.json'
import MATRIX from '../matrix.json'
import { hexagramPool } from '../pool'
import { oracleRoute, type HexagramPool } from '../route'
import { HexagramBarRefSchema, OracleInputSchema, OracleRouteOutputSchema, RTCM_VERDICTS, RtcmReceiptSchema, StuckSignalSchema } from '../schema'

const SCHEMAS = { OracleInput: OracleInputSchema, HexagramBarRef: HexagramBarRefSchema, RtcmReceipt: RtcmReceiptSchema, OracleRouteOutput: OracleRouteOutputSchema }

for (const [name, schema] of Object.entries(SCHEMAS)) {
  const f = fixtures[name as keyof typeof SCHEMAS]
  const valid = f.valid as Record<string, unknown>
  describe(name, () => {
    it('takes the valid fixture', () => expect(schema.safeParse(valid).success).toBe(true))
    it.each(f.required)('requires %s', (field) => {
      const { [field]: _, ...rest } = valid
      expect(schema.safeParse(rest).success).toBe(false)
    })
    const bad = Object.entries(f.invalid as Record<string, unknown[]>).flatMap(([field, values]) => values.map((v) => [field, JSON.stringify(v), v] as const))
    it.each(bad)('refuses %s = %s', (field, _, value) => expect(schema.safeParse({ ...valid, [field]: value }).success).toBe(false))
  })
}

it('takes all 24 matrix cells and no crossed trigger', () => {
  const cells = Object.entries(MATRIX).flatMap(([gmFace, q]) => Object.entries(q).map(([quadrant, trigger]) => ({ gmFace, quadrant, trigger })))
  expect(cells).toHaveLength(24)
  cells.forEach((cell, i) => {
    expect(StuckSignalSchema.safeParse(cell).success).toBe(true)
    expect(StuckSignalSchema.safeParse({ ...cell, trigger: cells[(i + 1) % 24].trigger }).success).toBe(false)
  })
})

const toss = (heads: number) => ({
  seed: `h${heads}`,
  coins: [0, 1, 2].map((i) => (i < heads ? 'heads' : 'tails')),
  heads,
  verdict: RTCM_VERDICTS[heads],
  confirmed: heads >= 2,
})
const args = (heads: number) => ({ input: fixtures.OracleInput.valid, cast: { hexagramId: 41, seed: 'c1', changingLines: [1], relatingHexagramId: 4 }, rtcm: toss(heads) })
const full: HexagramPool = async (n) => ({ barId: `bar-${n}`, title: `Hexagram ${n}` })

describe('oracle-route-01', () => {
  it.each([2, 3])('routes on %i heads with one next atom and the pool BAR', async (heads) => {
    const r = await oracleRoute({ ...args(heads), targetTicketId: 't-1' }, full)
    expect(r).toMatchObject({
      status: 'routed',
      output: {
        nextAtomId: 'oracle-route-01:challenger:UR:unverified_claim:hex-41',
        targetTicketId: 't-1',
        hexagram: { barId: 'bar-41', transition: '41->4' },
        rtcm: { confirmed: true },
      },
    })
  })
  it.each([0, 1])('goes back to interpretation on %i heads, keeping the receipt, with no lookup', async (heads) => {
    const pool = vi.fn(full)
    const rtcm = { ...toss(heads), hypothesis: 'it means wait' }
    expect(await oracleRoute({ ...args(heads), rtcm }, pool)).toMatchObject({ status: 'interpret', rtcm })
    expect(pool).not.toHaveBeenCalled()
  })
  it.each(['frontier', 'activeStuckSignal'])('refuses input without %s', async (field) => {
    const { [field]: _, ...input } = fixtures.OracleInput.valid as Record<string, unknown>
    const pool = vi.fn(full)
    expect(await oracleRoute({ ...args(3), input }, pool)).toMatchObject({ status: 'refused', code: 'invalid_input' })
    expect(pool).not.toHaveBeenCalled()
  })
  it('refuses, and invents no BAR, when the pool has none', async () => {
    expect(await oracleRoute(args(3), async () => null)).toMatchObject({ status: 'refused', code: 'hexagram_bar_missing', hexagramId: 41 })
  })
})

it('takes from the pool only a BAR whose provenance names the hexagram', async () => {
  const rows = [
    { id: 'quest', title: 'a campaign quest', strandMetadata: null },
    { id: 'junk', title: 'bad json', strandMetadata: '{' },
    { id: 'other', title: 'another hexagram', strandMetadata: JSON.stringify({ provenance: { hex_id: 2 } }) },
    { id: 'pool', title: 'Decreasing', strandMetadata: JSON.stringify({ provenance: { hex_id: 41 } }) },
  ]
  const findMany = vi.fn(async (_: Record<string, unknown>) => rows)
  expect(await hexagramPool({ customBar: { findMany } })(41)).toEqual({ barId: 'pool', title: 'Decreasing' })
  expect(findMany.mock.calls[0][0]).toMatchObject({ where: { creatorId: 'test-admin', hexagramId: 41, visibility: 'public' } })
  expect(await hexagramPool({ customBar: { findMany } })(7)).toBeNull()
})
