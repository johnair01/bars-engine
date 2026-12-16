/**
 * Verification of the PROVISIONAL d20 face → element/move mapping. This reads; it never canonizes.
 *
 * Each face names three satisfied states. A step between two neighbours is a move in the fifteen-move table
 * (src/lib/quest-grammar/move-engine.ts): same element twice is Transcend, a generative-cycle step is Generative,
 * a control-cycle step is Control. `checkFace` reports which move each step is, and whether the face's loop move
 * (Wake/Open/Clean/Grow/Show) matches the table's `primaryWaveStage` for it. A mismatch is reported, not forced.
 */
import { ALL_CANONICAL_MOVES, type CanonicalMove } from '@/lib/quest-grammar/move-engine'
import type { ElementKey } from '@/lib/quest-grammar/elements'
import type { LoopMove, OracleFace } from './faces'

const STAGE_TO_LOOP: Record<string, LoopMove> = {
  wakeUp: 'Wake Up',
  openUp: 'Open Up',
  cleanUp: 'Clean Up',
  growUp: 'Grow Up',
  showUp: 'Show Up',
}

export function moveBetween(from: ElementKey, to: ElementKey): CanonicalMove | undefined {
  if (from === to) return ALL_CANONICAL_MOVES.find((m) => m.category === 'Transcend' && m.element === from)
  return ALL_CANONICAL_MOVES.find((m) => m.fromElement === from && m.toElement === to)
}

export interface FaceCheck {
  face: number
  steps: { from: ElementKey; to: ElementKey; moveId: string | null; category: string | null; stageLoop: LoopMove | null }[]
  /** Every step is one of the fifteen moves. */
  allStepsAreMoves: boolean
  /** Every step is a generative (flow-cycle) move. */
  allGenerative: boolean
  /** Steps whose table stage equals the face's loop move. */
  stageAgreements: number
}

export function checkFace(face: OracleFace): FaceCheck {
  const steps = [0, 1].map((i) => {
    const from = face.grammar[i]
    const to = face.grammar[i + 1]
    const m = moveBetween(from, to)
    return {
      from,
      to,
      moveId: m?.id ?? null,
      category: m?.category ?? null,
      stageLoop: m?.primaryWaveStage ? STAGE_TO_LOOP[m.primaryWaveStage] ?? null : null,
    }
  })
  return {
    face: face.face,
    steps,
    allStepsAreMoves: steps.every((s) => s.moveId !== null),
    allGenerative: steps.every((s) => s.category === 'Generative'),
    stageAgreements: steps.filter((s) => s.stageLoop === face.loopMove).length,
  }
}
