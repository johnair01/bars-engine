/**
 * oracle-route-01: graph state + a three-coin cast + its RTCM toss -> one hexagram BAR and one next atom.
 * Pure but for the pool it is handed, and it writes nothing: the caller keeps the receipt it gets back.
 */
import { z } from 'zod'
import {
  HexagramBarRefSchema,
  OracleInputSchema,
  OracleRouteOutputSchema,
  RtcmReceiptSchema,
  type OracleInput,
  type OracleRouteOutput,
  type RtcmReceipt,
} from './schema'

/** The cast as castFromSeed in the Cosmic Way engine answers it, under the bridge spec's names. */
export const CastSchema = HexagramBarRefSchema.pick({ hexagramId: true, seed: true, changingLines: true, relatingHexagramId: true })

export const OracleRouteArgsSchema = z.strictObject({
  input: OracleInputSchema,
  cast: CastSchema,
  rtcm: RtcmReceiptSchema,
  targetTicketId: z.string().trim().min(1).max(200).optional(),
})

export interface PoolBar { barId: string; title: string }
export type HexagramPool = (hexagramId: number) => Promise<PoolBar | null>

export type OracleRouteResult =
  | { status: 'routed'; output: OracleRouteOutput }
  | { status: 'interpret'; rtcm: RtcmReceipt; reason: string }
  | { status: 'refused'; code: 'invalid_input'; issues: { path: string; message: string }[] }
  | { status: 'refused'; code: 'hexagram_bar_missing'; hexagramId: number; rtcm: RtcmReceipt; reason: string }

/** A stable id for the matrix cell under this hexagram. No atom registry exists yet: the id names the move. */
export const atomId = (signal: OracleInput['activeStuckSignal'], hexagramId: number): string =>
  `oracle-route-01:${signal.gmFace}:${signal.quadrant}:${signal.trigger}:hex-${String(hexagramId).padStart(2, '0')}`

export async function oracleRoute(args: unknown, pool: HexagramPool): Promise<OracleRouteResult> {
  const parsed = OracleRouteArgsSchema.safeParse(args)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
    return { status: 'refused', code: 'invalid_input', issues }
  }
  const { input, cast, rtcm, targetTicketId } = parsed.data
  if (!rtcm.confirmed) {
    return { status: 'interpret', rtcm, reason: `${rtcm.heads} of 3 heads: go back to interpretation, narrow the hypothesis and toss again` }
  }
  const bar = await pool(cast.hexagramId)
  if (!bar) {
    return { status: 'refused', code: 'hexagram_bar_missing', hexagramId: cast.hexagramId, rtcm, reason: `the pool holds no BAR for hexagram ${cast.hexagramId}` }
  }
  const signal = input.activeStuckSignal
  const output = OracleRouteOutputSchema.parse({
    gmFace: signal.gmFace,
    quadrant: signal.quadrant,
    nextAtomId: atomId(signal, cast.hexagramId),
    ...(targetTicketId ? { targetTicketId } : {}),
    hexagram: {
      ...cast,
      barId: bar.barId,
      title: bar.title,
      transition: cast.relatingHexagramId && cast.relatingHexagramId !== cast.hexagramId ? `${cast.hexagramId}->${cast.relatingHexagramId}` : `${cast.hexagramId}`,
    },
    rtcm,
  })
  return { status: 'routed', output }
}
