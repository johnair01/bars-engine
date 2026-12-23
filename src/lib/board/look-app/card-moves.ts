import { LANES, type Lane } from '@/lib/work/lanes'

/**
 * The card moves: every button a Council Board card can show, as data (Wendell on card-logic-seals-q-1, 2026-12-23:
 * "Different buttons per kind. We need to be able to steer to specific lanes and campaigns of steering matters. Also as
 * our vocabulary of moves increases we should be able to serve those moves"; and "these moves need to just be
 * translations of the 5 basic moves with well types objects").
 *
 * The list and the front sets come from the council record card-moves-1_2026-12-23, counted over 1035 of his notes. It
 * is a position read from his notes, not his ruling. `notes` is how many of them asked for that move.
 *
 * To add a move, add one entry to CARD_MOVES. It shows behind "More moves" on every card at once. To put it on the
 * front of a kind, name its id in FRONT. No page code changes.
 */
export const BASIC_MOVES = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] as const
export type BasicMove = (typeof BASIC_MOVES)[number]

/** What a card asks of him. A board row's own `kind` names its collection, so a row names this one `cardKind`. */
export const CARD_KINDS = ['judge', 'decide', 'tell', 'do'] as const
export type CardKind = (typeof CARD_KINDS)[number]

export interface CardMove {
  id: string
  /** The basic move it translates. An exit has none. */
  move: BasicMove | null
  label: string
  /** The typed object the basic move acts on. */
  object: string
  /** The field of the move's record that the object fills (docs/move-protocol.md). */
  field: 'cites' | 'unpacking' | 'block' | 'builds' | 'shows' | null
  notes: number
  /** What the open button asks him. */
  ask: string
  /** True when the button says nothing to a worker until he writes something. */
  needsNote?: boolean
  /** True when the button answers with one of the card's own options. */
  takesWay?: boolean
}

export const CARD_MOVES: readonly CardMove[] = [
  { id: 'research', move: 'wakeUp', label: 'Research it first', object: 'outside practice or references', field: 'cites', notes: 58, ask: 'What should Claude look up?' },
  { id: 'check-ours', move: 'wakeUp', label: 'Check what we already have', object: 'our record, repos and approved work', field: 'cites', notes: 28, ask: 'What do you think we already have?' },
  { id: 'explain', move: 'wakeUp', label: 'Explain it plainly', object: 'a word or claim on this card', field: 'cites', notes: 50, ask: 'Which word or claim?' },
  { id: 'purpose', move: 'wakeUp', label: 'Say what it is for', object: 'the player, goal or loop it serves', field: 'cites', notes: 16, ask: 'What is unclear about its purpose?' },
  { id: 'why-failed', move: 'wakeUp', label: 'Find out why this failed', object: 'a miss, traced to its cause', field: 'cites', notes: 7, ask: 'What went wrong?' },
  { id: 'other-ways', move: 'openUp', label: 'Show me other ways', object: 'more directions for this work', field: 'unpacking', notes: 40, ask: 'What should the other ways feel like?' },
  { id: 'unpack', move: 'openUp', label: 'Unpack it with me', object: 'an intake, one question at a time', field: 'unpacking', notes: 14, ask: 'Where should the questions start?' },
  { id: 'faces', move: 'openUp', label: 'Ask the six faces', object: 'a council reading', field: 'unpacking', notes: 8, ask: 'What should the faces weigh?' },
  { id: 'person', move: 'openUp', label: 'Ask a person', object: 'a named person or role', field: 'unpacking', notes: 1, ask: 'Who, and what should they be asked?', needsNote: true },
  { id: 'fix', move: 'cleanUp', label: 'Fix this', object: 'a named defect, at a named spot', field: 'block', notes: 157, ask: 'What is wrong, and where?', needsNote: true },
  { id: 'cant-see', move: 'cleanUp', label: 'I can’t see it', object: 'the picture, link or preview on this card', field: 'block', notes: 70, ask: 'What did you get instead?' },
  { id: 'use-approved', move: 'cleanUp', label: 'Use the approved one', object: 'an old asset, replaced everywhere', field: 'block', notes: 42, ask: 'Which approved one?' },
  { id: 'wrong-place', move: 'cleanUp', label: 'Wrong place', object: 'this card, sent to the right pane', field: 'block', notes: 15, ask: 'Where should it be?' },
  { id: 'words', move: 'cleanUp', label: 'Fix the words', object: 'the voice of a named line', field: 'block', notes: 13, ask: 'Which line, and what is off?', needsNote: true },
  { id: 'blocked', move: 'cleanUp', label: 'I’m blocked', object: 'the step that stopped me', field: 'block', notes: 7, ask: 'Which step stopped you?', needsNote: true },
  { id: 'add-design', move: 'growUp', label: 'Add this to the design', object: 'a design truth, in your words', field: 'builds', notes: 308, ask: 'What is true about the design?', needsNote: true },
  { id: 'build-tool', move: 'growUp', label: 'Build the tool for this', object: 'a capability or pipeline', field: 'builds', notes: 38, ask: 'What should the tool do?', needsNote: true },
  { id: 'make-rule', move: 'growUp', label: 'Make it a rule', object: 'so the same miss stops coming back', field: 'builds', notes: 16, ask: 'What is the rule?', needsNote: true },
  { id: 'walk-me', move: 'growUp', label: 'Walk me through it', object: 'steps I can copy and paste', field: 'builds', notes: 6, ask: 'Where do you want the steps to start?' },
  { id: 'yes', move: 'showUp', label: 'Yes, ship it', object: 'as shown', field: 'shows', notes: 52, ask: 'Which way?', takesWay: true },
  { id: 'yes-change', move: 'showUp', label: 'Yes, with this change', object: 'as shown, plus one change', field: 'shows', notes: 47, ask: 'What is the change?', needsNote: true, takesWay: true },
  { id: 'done', move: 'showUp', label: 'Done, here is what happened', object: 'a fact or an act only you have', field: 'shows', notes: 44, ask: 'What happened?', needsNote: true, takesWay: true },
  { id: 'small-first', move: 'showUp', label: 'Build a small one I can play', object: 'a slice or demo before the whole', field: 'shows', notes: 14, ask: 'What is the smallest piece worth playing?' },
  { id: 'hand-off', move: 'showUp', label: 'Hand it to an agent', object: 'who does it', field: 'shows', notes: 9, ask: 'What should the agent bring back?' },
  { id: 'when', move: 'showUp', label: 'By this date or budget', object: 'a date, cadence or limit', field: 'shows', notes: 7, ask: 'What is the date or the limit?', needsNote: true },
]

/** The two ways to leave a card, outside the five moves. Neither makes work. */
export const EXITS: readonly CardMove[] = [
  { id: 'compost', move: null, label: 'Compost it', object: 'dead work, keeping what is useful', field: null, notes: 20, ask: 'Why did it stall?' },
  { id: 'not-now', move: null, label: 'Not now', object: 'parked, not dead', field: null, notes: 10, ask: 'When should it come back?' },
]

/** The buttons on the front of each kind, in order. Every other move sits behind "More moves". */
export const FRONT: Record<CardKind, readonly string[]> = {
  judge: ['fix', 'yes-change', 'cant-see', 'use-approved', 'research'],
  decide: ['add-design', 'explain', 'research', 'yes', 'other-ways'],
  do: ['done', 'yes', 'fix', 'blocked'],
  tell: ['done', 'person'],
}

/** A note he sends without tapping a move. The record keeps these apart, so a move he keeps asking for can be found. */
export const UNMATCHED = 'unmatched'

const LANE_NAMES: Record<Lane, string> = {
  claude: 'Claude', freebuff: 'Freebuff', deepai: 'DeepAI', zo: 'Zo', calrunian: 'Calrunian box', chatgpt: 'ChatGPT',
  'claude-team': 'Claude Team', gemini: 'Gemini',
}
export const LANE_CHOICES = LANES.map((v) => ({ v, label: LANE_NAMES[v] }))

export const cardMove = (id: unknown): CardMove | undefined =>
  CARD_MOVES.find((m) => m.id === id) ?? EXITS.find((m) => m.id === id)

/** The kind a row names, else a look is judged and any other question is decided. Tell and do must be named. */
export function cardKindOf(named: unknown, isLook: boolean): CardKind {
  return (CARD_KINDS as readonly unknown[]).includes(named) ? named as CardKind : isLook ? 'judge' : 'decide'
}

export function movesFor(kind: CardKind): { front: CardMove[]; more: CardMove[] } {
  const front = FRONT[kind].map((id) => CARD_MOVES.find((m) => m.id === id)).filter((m): m is CardMove => !!m)
  return { front, more: CARD_MOVES.filter((m) => !front.includes(m)) }
}

/** A campaign name as a ticket keeps it: one line of plain words. */
export const cleanCampaign = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : '')
