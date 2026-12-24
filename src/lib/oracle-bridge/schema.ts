/**
 * The oracle bridge's four shapes (BAR cmy0bbaz80o8y9o99slnq4gb7). council/oracle/bridge.py holds the Pydantic v2
 * twins; both suites run src/lib/oracle-bridge/fixtures.json, so a change to one shape must change the other.
 */
import { z } from 'zod'
import MATRIX from './matrix.json'

const Id = z.string().trim().min(1).max(200)
const Count = z.number().int().min(0)
const HexagramId = z.number().int().min(1).max(64)

export const GmFaceSchema = z.enum(['shaman', 'challenger', 'regent', 'architect', 'diplomat', 'sage'])
export const QuadrantSchema = z.enum(['UL', 'UR', 'LL', 'LR'])

/** One cell of the 6x4 AQAL matrix (BAR cmy0an04d0o879o99aou8sxrg). The trigger must be the one that cell names. */
export const StuckSignalSchema = z
  .strictObject({ gmFace: GmFaceSchema, quadrant: QuadrantSchema, trigger: z.string() })
  .superRefine((s, ctx) => {
    const expected = MATRIX[s.gmFace][s.quadrant]
    if (s.trigger !== expected) {
      ctx.addIssue({ code: 'custom', path: ['trigger'], message: `the ${s.gmFace} ${s.quadrant} cell's trigger is ${expected}` })
    }
  })

/** The graph comes first: every field but `deltaNote` is required, and no other conversational field is accepted. */
export const OracleInputSchema = z.strictObject({
  targetGoalId: Id,
  // The counts the board's `frontier` read answers: served, bottlenecks.edges.stored and bottlenecks.edges.declared.
  frontier: z.strictObject({ served: Count, edgesStored: Count, edgesDeclared: Count }),
  openDecisionIds: z.array(Id).max(200),
  activeStuckSignal: StuckSignalSchema,
  deltaNote: z.string().trim().min(1).max(1000).optional(),
})

const ChangingLines = z
  .array(z.number().int().min(1).max(6))
  .max(6)
  .refine((lines) => new Set(lines).size === lines.length, 'a changing line is named once')

export const HexagramBarRefSchema = z.strictObject({
  hexagramId: HexagramId,
  barId: Id,
  title: z.string().trim().min(1),
  transition: z.string().trim().min(1),
  seed: Id.optional(),
  changingLines: ChangingLines.optional(),
  relatingHexagramId: HexagramId.optional(),
})

export const RTCM_VERDICTS = ['definitive_no', 'basically_no', 'basically_yes', 'definitive_yes'] as const

/**
 * One Retrospective-Three-Coin toss, as rtcmFromSeed in the Cosmic Way engine (/live/iching-cosmic-way/engine.js)
 * answers it. Loose, so the loop's full receipt (practice, hypothesis, campaign) is kept whole.
 */
export const RtcmReceiptSchema = z
  .looseObject({
    seed: Id,
    coins: z.array(z.enum(['heads', 'tails'])).length(3),
    heads: z.number().int().min(0).max(3),
    verdict: z.enum(RTCM_VERDICTS),
    confirmed: z.boolean(),
  })
  .superRefine((r, ctx) => {
    const heads = r.coins.filter((c) => c === 'heads').length
    if (r.heads !== heads) ctx.addIssue({ code: 'custom', path: ['heads'], message: `the coins show ${heads} heads` })
    if (r.verdict !== RTCM_VERDICTS[heads]) ctx.addIssue({ code: 'custom', path: ['verdict'], message: `${heads} heads is ${RTCM_VERDICTS[heads]}` })
    if (r.confirmed !== heads >= 2) ctx.addIssue({ code: 'custom', path: ['confirmed'], message: 'confirmed is heads >= 2' })
  })

/** A routed reading. It exists only past the RTCM gate, so an unconfirmed receipt is refused here too. */
export const OracleRouteOutputSchema = z
  .strictObject({
    gmFace: GmFaceSchema,
    quadrant: QuadrantSchema,
    nextAtomId: Id,
    targetTicketId: Id.optional(),
    hexagram: HexagramBarRefSchema,
    rtcm: RtcmReceiptSchema,
  })
  .superRefine((o, ctx) => {
    if (!o.rtcm.confirmed) ctx.addIssue({ code: 'custom', path: ['rtcm', 'confirmed'], message: 'an unconfirmed reading is not routed' })
  })

export type OracleInput = z.infer<typeof OracleInputSchema>
export type HexagramBarRef = z.infer<typeof HexagramBarRefSchema>
export type RtcmReceipt = z.infer<typeof RtcmReceiptSchema>
export type OracleRouteOutput = z.infer<typeof OracleRouteOutputSchema>
