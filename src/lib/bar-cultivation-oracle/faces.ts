/**
 * The twenty faces of the BAR Cultivation Oracle, as qualified in prototype
 * bar-cultivation-oracle-003 (SHA 663179b0…; author qualification 2026-12-09, store record
 * bar-cultivation-oracle-003-author-qualification). Text is copied from that prototype unchanged;
 * the only change is that the grammar is stored as element keys (see ./terms.ts) so "Wonder" and
 * "Excitement" cannot drift apart.
 *
 * `loopMove` is the five-move game loop (Wake Up / Open Up / Clean Up / Grow Up / Show Up). It is
 * not one of the fifteen Emotional Alchemy moves in the move table (move-table ruling
 * mn-basic-moves-apart).
 */
import type { ElementKey } from '@/lib/quest-grammar/elements'

export type LoopMove = 'Wake Up' | 'Open Up' | 'Clean Up' | 'Grow Up' | 'Show Up'

export interface OracleFace {
  /** Stable id, never renumbered: stored in player BARs. */
  id: string
  /** 1-20, the d20 result. */
  face: number
  loopMove: LoopMove
  /** Three satisfied-state elements, in the order the prototype printed them. */
  grammar: [ElementKey, ElementKey, ElementKey]
  title: string
  invocation: string
  done: string
}

const P = 'earth' // Peace
const W = 'metal' // Wonder-Excitement
const Q = 'water' // Poignance
const B = 'wood' // Bliss
const T = 'fire' // Triumph

export const ORACLE_FACES: readonly OracleFace[] = [
  { id: 'aligned-action-001-01', face: 1, loopMove: 'Wake Up', grammar: [P, W, Q], title: 'Notice the quiet signal', invocation: 'Take a quiet moment. Notice what keeps drawing your attention and name why it matters.', done: 'One meaningful signal named.' },
  { id: 'aligned-action-001-02', face: 2, loopMove: 'Open Up', grammar: [Q, B, T], title: 'Admit the desire', invocation: 'Name something you care about achieving and allow yourself to want it without defending it.', done: 'One genuine desire stated.' },
  { id: 'aligned-action-001-03', face: 3, loopMove: 'Clean Up', grammar: [Q, B, T], title: 'Retire the proving contract', invocation: 'Identify one obligation driven by proving yourself rather than caring. Release or renegotiate it.', done: 'One obligation released or renegotiated.' },
  { id: 'aligned-action-001-04', face: 4, loopMove: 'Grow Up', grammar: [Q, B, T], title: 'Learn by making', invocation: 'Choose a missing skill that serves your desire. Practice it by making one useful piece.', done: 'A useful piece exists.' },
  { id: 'aligned-action-001-05', face: 5, loopMove: 'Show Up', grammar: [T, P, W], title: 'Make room for discovery', invocation: 'Use a capability you already have to remove one obstacle and create space for an experiment.', done: 'One obstacle removed.' },
  { id: 'aligned-action-001-06', face: 6, loopMove: 'Clean Up', grammar: [W, Q, B], title: 'Separate fear from care', invocation: 'Name a worry and the value it protects. Drop one unnecessary precaution while retaining reasonable safeguards.', done: 'One unnecessary precaution released.' },
  { id: 'aligned-action-001-07', face: 7, loopMove: 'Grow Up', grammar: [Q, B, T], title: 'Borrow a capability', invocation: 'Find a tool, example or willing collaborator that makes a meaningful task easier. Use it on one real step.', done: 'One real step completed.' },
  { id: 'aligned-action-001-08', face: 8, loopMove: 'Show Up', grammar: [P, W, Q], title: 'Witness what matters', invocation: 'Give someone or something meaningful your undivided attention, then express one specific appreciation.', done: 'Appreciation expressed.' },
  { id: 'aligned-action-001-09', face: 9, loopMove: 'Wake Up', grammar: [W, Q, B], title: 'Find the value beneath uncertainty', invocation: 'Name what feels uncertain and identify what you care about underneath it.', done: 'One value named.' },
  { id: 'aligned-action-001-10', face: 10, loopMove: 'Open Up', grammar: [W, Q, B], title: 'Let care become delight', invocation: 'Allow a concern to reveal something precious. Name one way you would enjoy tending it.', done: 'One desired way of tending it named.' },
  { id: 'aligned-action-001-11', face: 11, loopMove: 'Show Up', grammar: [B, T, P], title: 'Finish and settle', invocation: 'Complete a small enjoyable task that removes a recurring source of friction.', done: 'Task completed and friction reduced.' },
  { id: 'aligned-action-001-12', face: 12, loopMove: 'Wake Up', grammar: [W, Q, B], title: 'Notice the neglected delight', invocation: 'Look at what you have been avoiding. Identify one meaningful aspect that could be enjoyable.', done: 'One neglected possibility identified.' },
  { id: 'aligned-action-001-13', face: 13, loopMove: 'Open Up', grammar: [P, W, Q], title: 'Make room for longing', invocation: 'Set aside urgency briefly and notice what you miss or long for. Name it without immediately solving it.', done: 'One longing acknowledged.' },
  { id: 'aligned-action-001-14', face: 14, loopMove: 'Clean Up', grammar: [Q, B, T], title: 'Remove the unnecessary step', invocation: 'Identify a step that adds effort without serving your meaningful outcome. Simplify the route.', done: 'One step eliminated or simplified.' },
  { id: 'aligned-action-001-15', face: 15, loopMove: 'Grow Up', grammar: [Q, B, T], title: 'Make a reusable tool', invocation: 'Turn a repeated difficulty into a small reusable aid, and try it on the real task.', done: 'Aid made and used once.' },
  { id: 'aligned-action-001-16', face: 16, loopMove: 'Open Up', grammar: [P, W, Q], title: 'Listen before deciding', invocation: 'Give yourself or another person space to express what matters before choosing a response.', done: 'One previously unheard concern acknowledged.' },
  { id: 'aligned-action-001-17', face: 17, loopMove: 'Clean Up', grammar: [Q, B, T], title: 'Repair the meaningful commitment', invocation: 'Identify a commitment whose current form no longer serves its purpose. Make one concrete repair.', done: 'Commitment repaired or renegotiated.' },
  { id: 'aligned-action-001-18', face: 18, loopMove: 'Grow Up', grammar: [Q, B, T], title: 'Finish a learning cycle', invocation: 'Choose a meaningful experiment, perform its smallest useful test, and record what worked.', done: 'Test completed with a recorded result.' },
  { id: 'aligned-action-001-19', face: 19, loopMove: 'Show Up', grammar: [B, T, P], title: 'Share the fruits', invocation: "Use something you enjoy or have accomplished to make another person's day easier, with their consent where needed.", done: 'One concrete benefit delivered.' },
  { id: 'aligned-action-001-20', face: 20, loopMove: 'Wake Up', grammar: [T, P, W], title: 'Recognize available capacity', invocation: 'Notice a recent accomplishment and the capacity it freed. Identify one uncertainty you can now approach safely.', done: 'One newly approachable possibility named.' },
]

export const REFLECTION_QUESTIONS: Record<LoopMove, string> = {
  'Wake Up': "What do you now recognize about this BAR that you hadn't noticed before?",
  'Open Up': 'What genuine desire or feeling does this BAR invite you to acknowledge?',
  'Clean Up': 'What reservation, assumption or obstacle could you release or repair?',
  'Grow Up': 'What capability or resource would increase the value of this BAR?',
  'Show Up': 'What concrete action would bring this BAR into the world?',
}

export function getFace(id: string): OracleFace | undefined {
  return ORACLE_FACES.find((f) => f.id === id)
}
